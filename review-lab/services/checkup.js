// checkup records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 20;
const CHECKUP_STATUSES = new Set(['planned', 'passed', 'failed']);

export class CheckupError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseCheckup(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new CheckupError(400, 'Give the checkup a label of up to 120 characters');
  }
  const tests = Number(input.tests);
  if (!Number.isInteger(tests) || tests < 1 || tests > MAX_COUNT) {
    throw new CheckupError(400, `tests must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!CHECKUP_STATUSES.has(input.status)) {
    throw new CheckupError(400, 'Unknown checkup status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new CheckupError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, tests, status: input.status, pricePaise };
}

export async function listCheckups(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new CheckupError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, tests, status, price_paise, version FROM checkups
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getCheckup(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM checkups WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new CheckupError(404, 'checkup not found');
  return rows[0];
}

export async function createCheckup(db, ownerId, input) {
  const record = parseCheckup(input);
  const { rows } = await db.query(
    `INSERT INTO checkups (owner_id, label, tests, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.tests, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateCheckup(db, ownerId, id, version, input) {
  const record = parseCheckup(input);
  const { rows } = await db.query(
    `UPDATE checkups SET label = $4, tests = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.tests, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new CheckupError(409, 'The checkup was changed or removed');
  return rows[0];
}

export async function removeCheckup(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM checkups WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new CheckupError(404, 'checkup not found');
    await client.query('INSERT INTO checkup_history (checkup_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseCheckups(rows) {
  const totals = { tests: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.tests += row.tests;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellCheckup(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportCheckups(rows) {
  const header = ['label', 'tests', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellCheckup(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
