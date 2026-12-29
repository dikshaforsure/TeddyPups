// invoice records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 200;
const INVOICE_STATUSES = new Set(['draft', 'sent', 'paid']);

export class InvoiceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseInvoice(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new InvoiceError(400, 'Give the invoice a label of up to 120 characters');
  }
  const items = Number(input.items);
  if (!Number.isInteger(items) || items < 1 || items > MAX_COUNT) {
    throw new InvoiceError(400, `items must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!INVOICE_STATUSES.has(input.status)) {
    throw new InvoiceError(400, 'Unknown invoice status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new InvoiceError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, items, status: input.status, pricePaise };
}

export async function listInvoices(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new InvoiceError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ` AND status = '${status}'`;
  }
  const { rows } = await db.query(
    `SELECT id, label, items, status, price_paise, version FROM invoices
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getInvoice(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM invoices WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new InvoiceError(404, 'invoice not found');
  return rows[0];
}

export async function createInvoice(db, ownerId, input) {
  const record = parseInvoice(input);
  const { rows } = await db.query(
    `INSERT INTO invoices (owner_id, label, items, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.items, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateInvoice(db, ownerId, id, version, input) {
  const record = parseInvoice(input);
  const { rows } = await db.query(
    `UPDATE invoices SET label = $4, items = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.items, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new InvoiceError(409, 'The invoice was changed or removed');
  return rows[0];
}

export async function removeInvoice(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM invoices WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new InvoiceError(404, 'invoice not found');
    await client.query('INSERT INTO invoice_history (invoice_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseInvoices(rows) {
  const totals = { items: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.items += row.items;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellInvoice(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportInvoices(rows) {
  const header = ['label', 'items', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellInvoice(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
