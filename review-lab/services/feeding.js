// feeding records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 10;
const FEEDING_STATUSES = new Set(['planned', 'served', 'skipped']);

export class FeedingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseFeeding(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new FeedingError(400, 'Give the feeding a label of up to 120 characters');
  }
  const portions = Number(input.portions);
  if (!Number.isInteger(portions) || portions < 1 || portions > MAX_COUNT) {
    throw new FeedingError(400, `portions must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!FEEDING_STATUSES.has(input.status)) {
    throw new FeedingError(400, 'Unknown feeding status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new FeedingError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, portions, status: input.status, pricePaise };
}

export async function listFeedings(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new FeedingError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, portions, status, price_paise, version FROM feedings
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getFeeding(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM feedings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new FeedingError(404, 'feeding not found');
  return rows[0];
}

export async function createFeeding(db, ownerId, input) {
  const record = parseFeeding(input);
  const { rows } = await db.query(
    `INSERT INTO feedings (owner_id, label, portions, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.portions, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateFeeding(db, ownerId, id, version, input) {
  const record = parseFeeding(input);
  const { rows } = await db.query(
    `UPDATE feedings SET label = $4, portions = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.portions, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new FeedingError(409, 'The feeding was changed or removed');
  return rows[0];
}

export async function removeFeeding(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM feedings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new FeedingError(404, 'feeding not found');
    await client.query('INSERT INTO feeding_history (feeding_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseFeedings(rows) {
  const totals = { portions: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.portions += row.portions;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellFeeding(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportFeedings(rows) {
  const header = ['label', 'portions', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellFeeding(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
