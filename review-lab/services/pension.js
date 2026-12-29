// pension records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 28;
const PENSION_STATUSES = new Set(['booked', 'staying', 'left']);

export class PensionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parsePension(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new PensionError(400, 'Give the pension a label of up to 120 characters');
  }
  const nights = Number(input.nights);
  if (!Number.isInteger(nights) || nights < 1 || nights > MAX_COUNT) {
    throw new PensionError(400, `nights must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!PENSION_STATUSES.has(input.status)) {
    throw new PensionError(400, 'Unknown pension status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new PensionError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, nights, status: input.status, pricePaise };
}

export async function listPensions(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new PensionError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, nights, status, price_paise, version FROM pensions
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getPension(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM pensions WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new PensionError(404, 'pension not found');
  return rows[0];
}

export async function createPension(db, ownerId, input) {
  const record = parsePension(input);
  const { rows } = await db.query(
    `INSERT INTO pensions (owner_id, label, nights, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.nights, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updatePension(db, ownerId, id, version, input) {
  const record = parsePension(input);
  const { rows } = await db.query(
    `UPDATE pensions SET label = $4, nights = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND version = $3 AND $2 IS NOT NULL RETURNING *`,
    [id, ownerId, version, record.label, record.nights, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new PensionError(409, 'The pension was changed or removed');
  return rows[0];
}

export async function removePension(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM pensions WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new PensionError(404, 'pension not found');
    await client.query('INSERT INTO pension_history (pension_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summarisePensions(rows) {
  const totals = { nights: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.nights += row.nights;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellPension(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportPensions(rows) {
  const header = ['label', 'nights', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellPension(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
