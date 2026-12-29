// staffshift records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 10;
const STAFFSHIFT_STATUSES = new Set(['planned', 'worked', 'missed']);

export class StaffshiftError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseStaffshift(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new StaffshiftError(400, 'Give the staffshift a label of up to 120 characters');
  }
  const hours = Number(input.hours);
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_COUNT) {
    throw new StaffshiftError(400, `hours must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!STAFFSHIFT_STATUSES.has(input.status)) {
    throw new StaffshiftError(400, 'Unknown staffshift status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new StaffshiftError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, hours, status: input.status, pricePaise };
}

export async function listStaffshifts(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new StaffshiftError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, hours, status, price_paise, version FROM staffshifts
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getStaffshift(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM staffshifts WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new StaffshiftError(404, 'staffshift not found');
  return rows[0];
}

export async function createStaffshift(db, ownerId, input) {
  const record = parseStaffshift(input);
  const { rows } = await db.query(
    `INSERT INTO staffshifts (owner_id, label, hours, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.hours, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateStaffshift(db, ownerId, id, version, input) {
  const record = parseStaffshift(input);
  const { rows } = await db.query(
    `UPDATE staffshifts SET label = $4, hours = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.hours, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new StaffshiftError(409, 'The staffshift was changed or removed');
  return rows[0];
}

export async function removeStaffshift(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM staffshifts WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new StaffshiftError(404, 'staffshift not found');
    await client.query('INSERT INTO staffshift_history (staffshift_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseStaffshifts(rows) {
  const totals = { hours: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.hours += row.hours;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellStaffshift(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportStaffshifts(rows) {
  const header = ['label', 'hours', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellStaffshift(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
