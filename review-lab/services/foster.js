// foster records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 26;
const FOSTER_STATUSES = new Set(['asked', 'active', 'ended']);

export class FosterError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseFoster(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new FosterError(400, 'Give the foster a label of up to 120 characters');
  }
  const weeks = Number(input.weeks);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_COUNT) {
    throw new FosterError(400, `weeks must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!FOSTER_STATUSES.has(input.status)) {
    throw new FosterError(400, 'Unknown foster status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new FosterError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, weeks, status: input.status, pricePaise };
}

export async function listFosters(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new FosterError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, weeks, status, price_paise, version FROM fosters
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getFoster(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM fosters WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new FosterError(404, 'foster not found');
  return rows[0];
}

export async function createFoster(db, ownerId, input) {
  const record = parseFoster(input);
  const { rows } = await db.query(
    `INSERT INTO fosters (owner_id, label, weeks, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.weeks, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateFoster(db, ownerId, id, version, input) {
  const record = parseFoster(input);
  const { rows } = await db.query(
    `UPDATE fosters SET label = $4, weeks = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.weeks, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new FosterError(409, 'The foster was changed or removed');
  return rows[0];
}

export async function removeFoster(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM fosters WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new FosterError(404, 'foster not found');
    await client.query('INSERT INTO foster_history (foster_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseFosters(rows) {
  const totals = { weeks: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.weeks += row.weeks;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellFoster(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportFosters(rows) {
  const header = ['label', 'weeks', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellFoster(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
