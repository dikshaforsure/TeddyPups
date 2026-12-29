// location records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 22;
const LOCATION_STATUSES = new Set(['open', 'full', 'closed']);

export class LocationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseLocation(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new LocationError(400, 'Give the location a label of up to 120 characters');
  }
  const rooms = Number(input.rooms);
  if (!Number.isInteger(rooms) || rooms < 1 || rooms > MAX_COUNT) {
    throw new LocationError(400, `rooms must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!LOCATION_STATUSES.has(input.status)) {
    throw new LocationError(400, 'Unknown location status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new LocationError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, rooms, status: input.status, pricePaise };
}

export async function listLocations(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new LocationError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, rooms, status, price_paise, version FROM locations
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getLocation(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM locations WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new LocationError(404, 'location not found');
  return rows[0];
}

export async function createLocation(db, ownerId, input) {
  const record = parseLocation(input);
  const { rows } = await db.query(
    `INSERT INTO locations (owner_id, label, rooms, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.rooms, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateLocation(db, ownerId, id, version, input) {
  const record = parseLocation(input);
  const { rows } = await db.query(
    `UPDATE locations SET label = $4, rooms = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.rooms, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new LocationError(409, 'The location was changed or removed');
  return rows[0];
}

export async function removeLocation(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM locations WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new LocationError(404, 'location not found');
    await client.query('INSERT INTO location_history (location_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseLocations(rows) {
  const totals = { rooms: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.rooms += row.rooms;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellLocation(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportLocations(rows) {
  const header = ['label', 'rooms', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellLocation(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
