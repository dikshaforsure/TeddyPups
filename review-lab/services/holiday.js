// holiday records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 31;
const HOLIDAY_STATUSES = new Set(['asked', 'approved', 'refused']);

export class HolidayError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseHoliday(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new HolidayError(400, 'Give the holiday a label of up to 120 characters');
  }
  const days = Number(input.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_COUNT) {
    throw new HolidayError(400, `days must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!HOLIDAY_STATUSES.has(input.status)) {
    throw new HolidayError(400, 'Unknown holiday status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new HolidayError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, days, status: input.status, pricePaise };
}

export async function listHolidays(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new HolidayError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, days, status, price_paise, version FROM holidays
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getHoliday(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM holidays WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new HolidayError(404, 'holiday not found');
  return rows[0];
}

export async function createHoliday(db, ownerId, input) {
  const record = parseHoliday(input);
  const { rows } = await db.query(
    `INSERT INTO holidays (owner_id, label, days, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.days, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateHoliday(db, ownerId, id, version, input) {
  const record = parseHoliday(input);
  const { rows } = await db.query(
    `UPDATE holidays SET label = $4, days = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.days, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new HolidayError(409, 'The holiday was changed or removed');
  return rows[0];
}

export async function removeHoliday(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM holidays WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new HolidayError(404, 'holiday not found');
    await client.query('INSERT INTO holiday_history (holiday_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseHolidays(rows) {
  const totals = { days: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.days += row.days;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellHoliday(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportHolidays(rows) {
  const header = ['label', 'days', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellHoliday(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
