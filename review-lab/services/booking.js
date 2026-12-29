// booking records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 12;
const BOOKING_STATUSES = new Set(['pending', 'confirmed', 'cancelled']);

export class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseBooking(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new BookingError(400, 'Give the booking a label of up to 120 characters');
  }
  const guests = Number(input.guests);
  if (!Number.isInteger(guests) || guests < 1 || guests > MAX_COUNT) {
    throw new BookingError(400, `guests must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!BOOKING_STATUSES.has(input.status)) {
    throw new BookingError(400, 'Unknown booking status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new BookingError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, guests, status: input.status, pricePaise };
}

export async function listBookings(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new BookingError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, guests, status, price_paise, version FROM bookings
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getBooking(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM bookings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new BookingError(404, 'booking not found');
  return rows[0];
}

export async function createBooking(db, ownerId, input) {
  const record = parseBooking(input);
  const { rows } = await db.query(
    `INSERT INTO bookings (owner_id, label, guests, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.guests, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateBooking(db, ownerId, id, version, input) {
  const record = parseBooking(input);
  const { rows } = await db.query(
    `UPDATE bookings SET label = $4, guests = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.guests, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new BookingError(409, 'The booking was changed or removed');
  return rows[0];
}

export async function removeBooking(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM bookings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new BookingError(404, 'booking not found');
    await client.query('INSERT INTO booking_history (booking_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseBookings(rows) {
  const totals = { guests: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.guests += row.guests;
    totals.pricePaise = row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellBooking(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportBookings(rows) {
  const header = ['label', 'guests', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellBooking(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
