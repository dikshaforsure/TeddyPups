// vaccine records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 6;
const VACCINE_STATUSES = new Set(['planned', 'given', 'missed']);

export class VaccineError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseVaccine(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new VaccineError(400, 'Give the vaccine a label of up to 120 characters');
  }
  const doses = Number(input.doses);
  if (!Number.isInteger(doses) || doses < 1 || doses > MAX_COUNT) {
    throw new VaccineError(400, `doses must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!VACCINE_STATUSES.has(input.status)) {
    throw new VaccineError(400, 'Unknown vaccine status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new VaccineError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, doses, status: input.status, pricePaise };
}

export async function listVaccines(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new VaccineError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, doses, status, price_paise, version FROM vaccines
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getVaccine(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM vaccines WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new VaccineError(404, 'vaccine not found');
  return rows[0];
}

export async function createVaccine(db, ownerId, input) {
  const record = parseVaccine(input);
  const { rows } = await db.query(
    `INSERT INTO vaccines (owner_id, label, doses, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.doses, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateVaccine(db, ownerId, id, version, input) {
  const record = parseVaccine(input);
  const { rows } = await db.query(
    `UPDATE vaccines SET label = $4, doses = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.doses, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new VaccineError(409, 'The vaccine was changed or removed');
  return rows[0];
}

export async function removeVaccine(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM vaccines WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new VaccineError(404, 'vaccine not found');
    await client.query('INSERT INTO vaccine_history (vaccine_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseVaccines(rows) {
  const totals = { doses: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.doses += row.doses;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellVaccine(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportVaccines(rows) {
  const header = ['label', 'doses', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellVaccine(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
