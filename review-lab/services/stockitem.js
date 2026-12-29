// stockitem records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 900;
const STOCKITEM_STATUSES = new Set(['ordered', 'stored', 'sold']);

export class StockitemError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseStockitem(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new StockitemError(400, 'Give the stockitem a label of up to 120 characters');
  }
  const units = Number(input.units);
  if (!Number.isInteger(units) || units < 1 || units > MAX_COUNT) {
    throw new StockitemError(400, `units must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!STOCKITEM_STATUSES.has(input.status)) {
    throw new StockitemError(400, 'Unknown stockitem status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new StockitemError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, units, status: input.status, pricePaise };
}

export async function listStockitems(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new StockitemError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, units, status, price_paise, version FROM stockitems
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getStockitem(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM stockitems WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new StockitemError(404, 'stockitem not found');
  return rows[0];
}

export async function createStockitem(db, ownerId, input) {
  const record = parseStockitem(input);
  const { rows } = await db.query(
    `INSERT INTO stockitems (owner_id, label, units, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.units, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateStockitem(db, ownerId, id, version, input) {
  const record = parseStockitem(input);
  const { rows } = await db.query(
    `UPDATE stockitems SET label = $4, units = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.units, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new StockitemError(409, 'The stockitem was changed or removed');
  return rows[0];
}

export async function removeStockitem(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM stockitems WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new StockitemError(404, 'stockitem not found');
    await client.query('INSERT INTO stockitem_history (stockitem_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseStockitems(rows) {
  const totals = { units: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.units += row.units;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellStockitem(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportStockitems(rows) {
  const header = ['label', 'units', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellStockitem(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
