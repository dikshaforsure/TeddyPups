// insurance records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 9;
const INSURANCE_STATUSES = new Set(['offered', 'active', 'ended']);

export class InsuranceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseInsurance(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new InsuranceError(400, 'Give the insurance a label of up to 120 characters');
  }
  const claims = Number(input.claims);
  if (!Number.isInteger(claims) || claims < 1 || claims > MAX_COUNT) {
    throw new InsuranceError(400, `claims must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!INSURANCE_STATUSES.has(input.status)) {
    throw new InsuranceError(400, 'Unknown insurance status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new InsuranceError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, claims, status: input.status, pricePaise };
}

export async function listInsurances(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new InsuranceError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, claims, status, price_paise, version FROM insurances
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getInsurance(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM insurances WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new InsuranceError(404, 'insurance not found');
  return rows[0];
}

export async function createInsurance(db, ownerId, input) {
  const record = parseInsurance(input);
  const { rows } = await db.query(
    `INSERT INTO insurances (owner_id, label, claims, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.claims, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateInsurance(db, ownerId, id, version, input) {
  const record = parseInsurance(input);
  const { rows } = await db.query(
    `UPDATE insurances SET label = $4, claims = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.claims, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new InsuranceError(409, 'The insurance was changed or removed');
  return rows[0];
}

export async function removeInsurance(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM insurances WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new InsuranceError(404, 'insurance not found');
    await client.query('INSERT INTO insurance_history (insurance_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseInsurances(rows) {
  const totals = { claims: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.claims += row.claims;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellInsurance(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportInsurances(rows) {
  const header = ['label', 'claims', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellInsurance(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
