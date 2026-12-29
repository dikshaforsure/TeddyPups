// transport records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 30;
const TRANSPORT_STATUSES = new Set(['free', 'busy', 'repair']);

export class TransportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseTransport(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new TransportError(400, 'Give the transport a label of up to 120 characters');
  }
  const seats = Number(input.seats);
  if (!Number.isInteger(seats) || seats < 1 || seats > MAX_COUNT) {
    throw new TransportError(400, `seats must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!TRANSPORT_STATUSES.has(input.status)) {
    throw new TransportError(400, 'Unknown transport status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new TransportError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, seats, status: input.status, pricePaise };
}

export async function listTransports(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new TransportError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, seats, status, price_paise, version FROM transports
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getTransport(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM transports WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new TransportError(404, 'transport not found');
  return rows[0];
}

export async function createTransport(db, ownerId, input) {
  const record = parseTransport(input);
  const { rows } = await db.query(
    `INSERT INTO transports (owner_id, label, seats, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.seats, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateTransport(db, ownerId, id, version, input) {
  const record = parseTransport(input);
  const { rows } = await db.query(
    `UPDATE transports SET label = $4, seats = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.seats, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new TransportError(409, 'The transport was changed or removed');
  return rows[0];
}

export async function removeTransport(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM transports WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new TransportError(404, 'transport not found');
    await client.query('INSERT INTO transport_history (transport_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseTransports(rows) {
  const totals = { seats: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.seats += row.seats;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellTransport(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportTransports(rows) {
  const header = ['label', 'seats', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellTransport(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
