// kennel records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 60;
const KENNEL_STATUSES = new Set(['open', 'full', 'closed']);

export class KennelError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseKennel(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new KennelError(400, 'Give the kennel a label of up to 120 characters');
  }
  const beds = Number(input.beds);
  if (!Number.isInteger(beds) || beds < 1 || beds > MAX_COUNT) {
    throw new KennelError(400, `beds must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!KENNEL_STATUSES.has(input.status)) {
    throw new KennelError(400, 'Unknown kennel status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new KennelError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, beds, status: input.status, pricePaise };
}

export async function listKennels(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new KennelError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, beds, status, price_paise, version FROM kennels
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getKennel(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM kennels WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new KennelError(404, 'kennel not found');
  return rows[0];
}

export async function createKennel(db, ownerId, input) {
  const record = parseKennel(input);
  const { rows } = await db.query(
    `INSERT INTO kennels (owner_id, label, beds, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.beds, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateKennel(db, ownerId, id, version, input) {
  const record = parseKennel(input);
  const { rows } = await db.query(
    `UPDATE kennels SET label = $4, beds = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.beds, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new KennelError(409, 'The kennel was changed or removed');
  return rows[0];
}

export async function removeKennel(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM kennels WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new KennelError(404, 'kennel not found');
    await client.query('INSERT INTO kennel_history (kennel_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
  } finally {
    client.release();
  }
}

export function summariseKennels(rows) {
  const totals = { beds: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.beds += row.beds;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellKennel(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportKennels(rows) {
  const header = ['label', 'beds', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellKennel(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
