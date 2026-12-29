// delivery records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 8;
const DELIVERY_STATUSES = new Set(['packed', 'moving', 'arrived']);

export class DeliveryError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseDelivery(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new DeliveryError(400, 'Give the delivery a label of up to 120 characters');
  }
  const crates = Number(input.crates);
  if (!Number.isInteger(crates) || crates < 1 || crates > MAX_COUNT) {
    throw new DeliveryError(400, `crates must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!DELIVERY_STATUSES.has(input.status)) {
    throw new DeliveryError(400, 'Unknown delivery status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new DeliveryError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, crates, status: input.status, pricePaise };
}

export async function listDeliverys(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new DeliveryError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, crates, status, price_paise, version FROM deliverys
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getDelivery(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM deliverys WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new DeliveryError(404, 'delivery not found');
  return rows[0];
}

export async function createDelivery(db, ownerId, input) {
  const record = parseDelivery(input);
  const { rows } = await db.query(
    `INSERT INTO deliverys (owner_id, label, crates, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.crates, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateDelivery(db, ownerId, id, version, input) {
  const record = parseDelivery(input);
  const { rows } = await db.query(
    `UPDATE deliverys SET label = $4, crates = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.crates, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new DeliveryError(409, 'The delivery was changed or removed');
  return rows[0];
}

export async function removeDelivery(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM deliverys WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new DeliveryError(404, 'delivery not found');
    await client.query('INSERT INTO delivery_history (delivery_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseDeliverys(rows) {
  const totals = { crates: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.crates += row.crates;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellDelivery(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportDeliverys(rows) {
  const header = ['label', 'crates', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellDelivery(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
