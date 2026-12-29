// payment records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 12;
const PAYMENT_STATUSES = new Set(['started', 'taken', 'failed']);

export class PaymentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parsePayment(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new PaymentError(400, 'Give the payment a label of up to 120 characters');
  }
  const parts = Number(input.parts);
  if (!Number.isInteger(parts) || parts < 1 || parts > MAX_COUNT) {
    throw new PaymentError(400, `parts must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!PAYMENT_STATUSES.has(input.status)) {
    throw new PaymentError(400, 'Unknown payment status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new PaymentError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, parts, status: input.status, pricePaise };
}

export async function listPayments(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new PaymentError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, parts, status, price_paise, version FROM payments
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getPayment(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM payments WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new PaymentError(404, 'payment not found');
  return rows[0];
}

export async function createPayment(db, ownerId, input) {
  const record = parsePayment(input);
  const { rows } = await db.query(
    `INSERT INTO payments (owner_id, label, parts, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.parts, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updatePayment(db, ownerId, id, version, input) {
  const record = parsePayment(input);
  const { rows } = await db.query(
    `UPDATE payments SET label = $4, parts = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.parts, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new PaymentError(409, 'The payment was changed or removed');
  return rows[0];
}

export async function removePayment(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM payments WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new PaymentError(404, 'payment not found');
    await client.query('INSERT INTO payment_history (payment_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summarisePayments(rows) {
  const totals = { parts: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.parts += row.parts;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellPayment(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportPayments(rows) {
  const header = ['label', 'parts', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellPayment(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
