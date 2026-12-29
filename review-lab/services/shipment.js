// shipment records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 90;
const SHIPMENT_STATUSES = new Set(['packed', 'sent', 'arrived']);

export class ShipmentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseShipment(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new ShipmentError(400, 'Give the shipment a label of up to 120 characters');
  }
  const parcels = Number(input.parcels);
  if (!Number.isInteger(parcels) || parcels < 1 || parcels > MAX_COUNT) {
    throw new ShipmentError(400, `parcels must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!SHIPMENT_STATUSES.has(input.status)) {
    throw new ShipmentError(400, 'Unknown shipment status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new ShipmentError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, parcels, status: input.status, pricePaise };
}

export async function listShipments(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new ShipmentError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, parcels, status, price_paise, version FROM shipments
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getShipment(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM shipments WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new ShipmentError(404, 'shipment not found');
  return rows[0];
}

export async function createShipment(db, ownerId, input) {
  const record = parseShipment(input);
  const { rows } = await db.query(
    `INSERT INTO shipments (owner_id, label, parcels, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.parcels, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateShipment(db, ownerId, id, version, input) {
  const record = parseShipment(input);
  const { rows } = await db.query(
    `UPDATE shipments SET label = $4, parcels = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.parcels, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new ShipmentError(409, 'The shipment was changed or removed');
  return rows[0];
}

export async function removeShipment(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM shipments WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new ShipmentError(404, 'shipment not found');
    await client.query('INSERT INTO shipment_history (shipment_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseShipments(rows) {
  const totals = { parcels: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.parcels += row.parcels;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellShipment(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportShipments(rows) {
  const header = ['label', 'parcels', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellShipment(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
