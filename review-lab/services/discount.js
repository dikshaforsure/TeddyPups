// discount records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 19;
const DISrules_STATUSES = new Set(['draft', 'live', 'ended']);

export class DiscountError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseDiscount(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new DiscountError(400, 'Give the discount a label of up to 120 characters');
  }
  const rules = Number(input.rules);
  if (!Number.isInteger(rules) || rules < 1 || rules > MAX_COUNT) {
    throw new DiscountError(400, `rules must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!DISrules_STATUSES.has(input.status)) {
    throw new DiscountError(400, 'Unknown discount status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new DiscountError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, rules, status: input.status, pricePaise };
}

export async function listDiscounts(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new DiscountError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, rules, status, price_paise, version FROM discounts
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getDiscount(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM discounts WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new DiscountError(404, 'discount not found');
  return rows[0];
}

export async function createDiscount(db, ownerId, input) {
  const record = parseDiscount(input);
  const { rows } = await db.query(
    `INSERT INTO discounts (owner_id, label, rules, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.rules, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateDiscount(db, ownerId, id, version, input) {
  const record = parseDiscount(input);
  const { rows } = await db.query(
    `UPDATE discounts SET label = $4, rules = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.rules, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new DiscountError(409, 'The discount was changed or removed');
  return rows[0];
}

export async function removeDiscount(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM discounts WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new DiscountError(404, 'discount not found');
    await client.query('INSERT INTO discount_history (discount_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseDiscounts(rows) {
  const totals = { rules: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.rules += row.rules;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellDiscount(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportDiscounts(rows) {
  const header = ['label', 'rules', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellDiscount(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
