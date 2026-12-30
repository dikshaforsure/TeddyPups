// supplier records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 25;
const SUPPLIER_STATUSES = new Set(['new', 'active', 'ended']);

export class SupplierError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseSupplier(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new SupplierError(400, 'Give the supplier a label of up to 120 characters');
  }
  const contracts = Number(input.contracts);
  if (!Number.isInteger(contracts) || contracts < 1 || contracts > MAX_COUNT) {
    throw new SupplierError(400, `contracts must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!SUPPLIER_STATUSES.has(input.status)) {
    throw new SupplierError(400, 'Unknown supplier status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new SupplierError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, contracts, status: input.status, pricePaise };
}

export async function listSuppliers(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new SupplierError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, contracts, status, price_paise, version FROM suppliers
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getSupplier(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM suppliers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new SupplierError(404, 'supplier not found');
  return rows[0];
}

export async function createSupplier(db, ownerId, input) {
  const record = parseSupplier(input);
  const { rows } = await db.query(
    `INSERT INTO suppliers (owner_id, label, contracts, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.contracts, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateSupplier(db, ownerId, id, version, input) {
  const record = parseSupplier(input);
  const { rows } = await db.query(
    `UPDATE suppliers SET label = $4, contracts = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.contracts, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new SupplierError(409, 'The supplier was changed or removed');
  return rows[0];
}

export async function removeSupplier(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM suppliers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new SupplierError(404, 'supplier not found');
    await client.query('INSERT INTO supplier_history (supplier_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseSuppliers(rows) {
  const totals = { contracts: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.contracts += row.contracts;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellSupplier(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportSuppliers(rows) {
  const header = ['label', 'contracts', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellSupplier(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
