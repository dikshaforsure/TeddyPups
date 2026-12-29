// booking records: validation, storage and reporting.
const BOOKING_PAGE_SIZE = 25;
const BOOKING_MAX_COUNT = 12;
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
  if (!Number.isInteger(guests) || guests < 1 || guests > BOOKING_MAX_COUNT) {
    throw new BookingError(400, `guests must be a whole number from 1 to ${BOOKING_MAX_COUNT}`);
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
  const values = [ownerId, BOOKING_PAGE_SIZE, (page - 1) * BOOKING_PAGE_SIZE];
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
    totals.pricePaise += row.price_paise;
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

// vaccine records: validation, storage and reporting.
const VACCINE_PAGE_SIZE = 25;
const VACCINE_MAX_COUNT = 6;
const VACCINE_STATUSES = new Set(['planned', 'given', 'missed']);

export class VaccineError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseVaccine(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new VaccineError(400, 'Give the vaccine a label of up to 120 characters');
  }
  const doses = Number(input.doses);
  if (!Number.isInteger(doses) || doses < 1 || doses > VACCINE_MAX_COUNT) {
    throw new VaccineError(400, `doses must be a whole number from 1 to ${VACCINE_MAX_COUNT}`);
  }
  if (!VACCINE_STATUSES.has(input.status)) {
    throw new VaccineError(400, 'Unknown vaccine status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new VaccineError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, doses, status: input.status, pricePaise };
}

export async function listVaccines(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new VaccineError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, VACCINE_PAGE_SIZE, (page - 1) * VACCINE_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, doses, status, price_paise, version FROM vaccines
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getVaccine(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM vaccines WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new VaccineError(404, 'vaccine not found');
  return rows[0];
}

export async function createVaccine(db, ownerId, input) {
  const record = parseVaccine(input);
  const { rows } = await db.query(
    `INSERT INTO vaccines (owner_id, label, doses, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.doses, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateVaccine(db, ownerId, id, version, input) {
  const record = parseVaccine(input);
  const { rows } = await db.query(
    `UPDATE vaccines SET label = $4, doses = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND version = $3 AND $2 IS NOT NULL RETURNING *`,
    [id, ownerId, version, record.label, record.doses, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new VaccineError(409, 'The vaccine was changed or removed');
  return rows[0];
}

export async function removeVaccine(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM vaccines WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new VaccineError(404, 'vaccine not found');
    await client.query('INSERT INTO vaccine_history (vaccine_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseVaccines(rows) {
  const totals = { doses: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.doses += row.doses;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellVaccine(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportVaccines(rows) {
  const header = ['label', 'doses', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellVaccine(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// delivery records: validation, storage and reporting.
const DELIVERY_PAGE_SIZE = 25;
const DELIVERY_MAX_COUNT = 8;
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
  if (!Number.isInteger(crates) || crates < 1 || crates > DELIVERY_MAX_COUNT) {
    throw new DeliveryError(400, `crates must be a whole number from 1 to ${DELIVERY_MAX_COUNT}`);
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
  const values = [ownerId, DELIVERY_PAGE_SIZE, (page - 1) * DELIVERY_PAGE_SIZE];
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

// invoice records: validation, storage and reporting.
const INVOICE_PAGE_SIZE = 25;
const INVOICE_MAX_COUNT = 200;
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
  if (!Number.isInteger(items) || items < 1 || items > INVOICE_MAX_COUNT) {
    throw new InvoiceError(400, `items must be a whole number from 1 to ${INVOICE_MAX_COUNT}`);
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
  const values = [ownerId, INVOICE_PAGE_SIZE, (page - 1) * INVOICE_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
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

// refund records: validation, storage and reporting.
const REFUND_PAGE_SIZE = 25;
const REFUND_MAX_COUNT = 50;
const REFUND_STATUSES = new Set(['asked', 'approved', 'refused']);

export class RefundError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseRefund(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new RefundError(400, 'Give the refund a label of up to 120 characters');
  }
  const items = Number(input.items);
  if (!Number.isInteger(items) || items < 1 || items > REFUND_MAX_COUNT) {
    throw new RefundError(400, `items must be a whole number from 1 to ${REFUND_MAX_COUNT}`);
  }
  if (!REFUND_STATUSES.has(input.status)) {
    throw new RefundError(400, 'Unknown refund status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new RefundError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, items, status: input.status, pricePaise };
}

export async function listRefunds(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new RefundError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, REFUND_PAGE_SIZE, (page - 1) * REFUND_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, items, status, price_paise, version FROM refunds
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getRefund(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM refunds WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new RefundError(404, 'refund not found');
  return rows[0];
}

export async function createRefund(db, ownerId, input) {
  const record = parseRefund(input);
  const { rows } = await db.query(
    `INSERT INTO refunds (owner_id, label, items, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.items, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateRefund(db, ownerId, id, version, input) {
  const record = parseRefund(input);
  const { rows } = await db.query(
    `UPDATE refunds SET label = $4, items = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.items, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new RefundError(409, 'The refund was changed or removed');
  return rows[0];
}

export async function removeRefund(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM refunds WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new RefundError(404, 'refund not found');
    await client.query('INSERT INTO refund_history (refund_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseRefunds(rows) {
  const totals = { items: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.items += row.items;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellRefund(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportRefunds(rows) {
  const header = ['label', 'items', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellRefund(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// breeder records: validation, storage and reporting.
const BREEDER_PAGE_SIZE = 25;
const BREEDER_MAX_COUNT = 40;
const BREEDER_STATUSES = new Set(['applied', 'active', 'paused']);

export class BreederError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseBreeder(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new BreederError(400, 'Give the breeder a label of up to 120 characters');
  }
  const kennels = Number(input.kennels);
  if (!Number.isInteger(kennels) || kennels < 1 || kennels > BREEDER_MAX_COUNT) {
    throw new BreederError(400, `kennels must be a whole number from 1 to ${BREEDER_MAX_COUNT}`);
  }
  if (!BREEDER_STATUSES.has(input.status)) {
    throw new BreederError(400, 'Unknown breeder status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new BreederError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, kennels, status: input.status, pricePaise };
}

export async function listBreeders(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new BreederError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, BREEDER_PAGE_SIZE, (page - 1) * BREEDER_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, kennels, status, price_paise, version FROM breeders
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getBreeder(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM breeders WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new BreederError(404, 'breeder not found');
  return rows[0];
}

export async function createBreeder(db, ownerId, input) {
  const record = parseBreeder(input);
  const { rows } = await db.query(
    `INSERT INTO breeders (owner_id, label, kennels, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.kennels, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateBreeder(db, ownerId, id, version, input) {
  const record = parseBreeder(input);
  const { rows } = await db.query(
    `UPDATE breeders SET label = $4, kennels = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.kennels, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new BreederError(409, 'The breeder was changed or removed');
  return rows[0];
}

export async function removeBreeder(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM breeders WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new BreederError(404, 'breeder not found');
    await client.query('INSERT INTO breeder_history (breeder_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseBreeders(rows) {
  const totals = { kennels: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.kennels += row.kennels;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellBreeder(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportBreeders(rows) {
  const header = ['label', 'kennels', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellBreeder(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// visit records: validation, storage and reporting.
const VISIT_PAGE_SIZE = 25;
const VISIT_MAX_COUNT = 5;
const VISIT_STATUSES = new Set(['booked', 'done', 'missed']);

export class VisitError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseVisit(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new VisitError(400, 'Give the visit a label of up to 120 characters');
  }
  const visitors = Number(input.visitors);
  if (!Number.isInteger(visitors) || visitors < 1 || visitors > VISIT_MAX_COUNT + 1) {
    throw new VisitError(400, `visitors must be a whole number from 1 to ${VISIT_MAX_COUNT}`);
  }
  if (!VISIT_STATUSES.has(input.status)) {
    throw new VisitError(400, 'Unknown visit status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new VisitError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, visitors, status: input.status, pricePaise };
}

export async function listVisits(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new VisitError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, VISIT_PAGE_SIZE, (page - 1) * VISIT_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, visitors, status, price_paise, version FROM visits
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getVisit(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM visits WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new VisitError(404, 'visit not found');
  return rows[0];
}

export async function createVisit(db, ownerId, input) {
  const record = parseVisit(input);
  const { rows } = await db.query(
    `INSERT INTO visits (owner_id, label, visitors, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.visitors, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateVisit(db, ownerId, id, version, input) {
  const record = parseVisit(input);
  const { rows } = await db.query(
    `UPDATE visits SET label = $4, visitors = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.visitors, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new VisitError(409, 'The visit was changed or removed');
  return rows[0];
}

export async function removeVisit(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM visits WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new VisitError(404, 'visit not found');
    await client.query('INSERT INTO visit_history (visit_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseVisits(rows) {
  const totals = { visitors: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.visitors += row.visitors;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellVisit(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportVisits(rows) {
  const header = ['label', 'visitors', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellVisit(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// groomer records: validation, storage and reporting.
const GROOMER_PAGE_SIZE = 25;
const GROOMER_MAX_COUNT = 16;
const GROOMER_STATUSES = new Set(['open', 'full', 'closed']);

export class GroomerError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseGroomer(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new GroomerError(400, 'Give the groomer a label of up to 120 characters');
  }
  const slots = Number(input.slots);
  if (!Number.isInteger(slots) || slots < 1 || slots > GROOMER_MAX_COUNT) {
    throw new GroomerError(400, `slots must be a whole number from 1 to ${GROOMER_MAX_COUNT}`);
  }
  if (!GROOMER_STATUSES.has(input.status)) {
    throw new GroomerError(400, 'Unknown groomer status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new GroomerError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, slots, status: input.status, pricePaise };
}

export async function listGroomers(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new GroomerError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, GROOMER_PAGE_SIZE, (page - 1) * GROOMER_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, slots, status, price_paise, version FROM groomers
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getGroomer(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM groomers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new GroomerError(404, 'groomer not found');
  return rows[0];
}

export async function createGroomer(db, ownerId, input) {
  const record = parseGroomer(input);
  const { rows } = await db.query(
    `INSERT INTO groomers (owner_id, label, slots, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.slots, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateGroomer(db, ownerId, id, version, input) {
  const record = parseGroomer(input);
  const { rows } = await db.query(
    `UPDATE groomers SET label = $4, slots = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.slots, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new GroomerError(409, 'The groomer was changed or removed');
  return rows[0];
}

export async function removeGroomer(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM groomers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new GroomerError(404, 'groomer not found');
    await client.query('INSERT INTO groomer_history (groomer_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseGroomers(rows) {
  const totals = { slots: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.slots += row.slots;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellGroomer(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportGroomers(rows) {
  const header = ['label', 'slots', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellGroomer(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// transport records: validation, storage and reporting.
const TRANSPORT_PAGE_SIZE = 25;
const TRANSPORT_MAX_COUNT = 30;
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
  if (!Number.isInteger(seats) || seats < 1 || seats > TRANSPORT_MAX_COUNT) {
    throw new TransportError(400, `seats must be a whole number from 1 to ${TRANSPORT_MAX_COUNT}`);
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
  const values = [ownerId, TRANSPORT_PAGE_SIZE, (page - 1) * TRANSPORT_PAGE_SIZE];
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

// supplier records: validation, storage and reporting.
const SUPPLIER_PAGE_SIZE = 25;
const SUPPLIER_MAX_COUNT = 25;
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
  if (!Number.isInteger(contracts) || contracts < 1 || contracts > SUPPLIER_MAX_COUNT) {
    throw new SupplierError(400, `contracts must be a whole number from 1 to ${SUPPLIER_MAX_COUNT}`);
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
  const values = [ownerId, SUPPLIER_PAGE_SIZE, (page - 1) * SUPPLIER_PAGE_SIZE];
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

// feeding records: validation, storage and reporting.
const FEEDING_PAGE_SIZE = 25;
const FEEDING_MAX_COUNT = 10;
const FEEDING_STATUSES = new Set(['planned', 'served', 'skipped']);

export class FeedingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseFeeding(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new FeedingError(400, 'Give the feeding a label of up to 120 characters');
  }
  const portions = Number(input.portions);
  if (!Number.isInteger(portions) || portions < 1 || portions > FEEDING_MAX_COUNT) {
    throw new FeedingError(400, `portions must be a whole number from 1 to ${FEEDING_MAX_COUNT}`);
  }
  if (!FEEDING_STATUSES.has(input.status)) {
    throw new FeedingError(400, 'Unknown feeding status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new FeedingError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, portions, status: input.status, pricePaise };
}

export async function listFeedings(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new FeedingError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, FEEDING_PAGE_SIZE, (page - 1) * FEEDING_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, portions, status, price_paise, version FROM feedings
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getFeeding(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM feedings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new FeedingError(404, 'feeding not found');
  return rows[0];
}

export async function createFeeding(db, ownerId, input) {
  const record = parseFeeding(input);
  const { rows } = await db.query(
    `INSERT INTO feedings (owner_id, label, portions, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.portions, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateFeeding(db, ownerId, id, version, input) {
  const record = parseFeeding(input);
  const { rows } = await db.query(
    `UPDATE feedings SET label = $4, portions = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.portions, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new FeedingError(409, 'The feeding was changed or removed');
  return rows[0];
}

export async function removeFeeding(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM feedings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new FeedingError(404, 'feeding not found');
    await client.query('INSERT INTO feeding_history (feeding_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseFeedings(rows) {
  const totals = { portions: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.portions += row.portions;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellFeeding(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportFeedings(rows) {
  const header = ['label', 'portions', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellFeeding(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// litter records: validation, storage and reporting.
const LITTER_PAGE_SIZE = 25;
const LITTER_MAX_COUNT = 14;
const LITTER_STATUSES = new Set(['expected', 'born', 'homed']);

export class LitterError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseLitter(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new LitterError(400, 'Give the litter a label of up to 120 characters');
  }
  const puppies = Number(input.puppies);
  if (!Number.isInteger(puppies) || puppies < 1 || puppies > LITTER_MAX_COUNT) {
    throw new LitterError(400, `puppies must be a whole number from 1 to ${LITTER_MAX_COUNT}`);
  }
  if (!LITTER_STATUSES.has(input.status)) {
    throw new LitterError(400, 'Unknown litter status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new LitterError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, puppies, status: input.status, pricePaise };
}

export async function listLitters(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new LitterError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, LITTER_PAGE_SIZE, (page - 1) * LITTER_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, puppies, status, price_paise, version FROM litters
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getLitter(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM litters WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new LitterError(404, 'litter not found');
  return rows[0];
}

export async function createLitter(db, ownerId, input) {
  const record = parseLitter(input);
  const { rows } = await db.query(
    `INSERT INTO litters (owner_id, label, puppies, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.puppies, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateLitter(db, ownerId, id, version, input) {
  const record = parseLitter(input);
  const { rows } = await db.query(
    `UPDATE litters SET label = $4, puppies = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.puppies, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new LitterError(409, 'The litter was changed or removed');
  return rows[0];
}

export async function removeLitter(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM litters WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new LitterError(404, 'litter not found');
    await client.query('INSERT INTO litter_history (litter_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseLitters(rows) {
  const totals = { puppies: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.puppies += row.puppies;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellLitter(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportLitters(rows) {
  const header = ['label', 'puppies', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellLitter(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// checkup records: validation, storage and reporting.
const CHECKUP_PAGE_SIZE = 25;
const CHECKUP_MAX_COUNT = 20;
const CHECKUP_STATUSES = new Set(['planned', 'passed', 'failed']);

export class CheckupError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseCheckup(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new CheckupError(400, 'Give the checkup a label of up to 120 characters');
  }
  const tests = Number(input.tests);
  if (!Number.isInteger(tests) || tests < 1 || tests > CHECKUP_MAX_COUNT) {
    throw new CheckupError(400, `tests must be a whole number from 1 to ${CHECKUP_MAX_COUNT}`);
  }
  if (!CHECKUP_STATUSES.has(input.status)) {
    throw new CheckupError(400, 'Unknown checkup status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new CheckupError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, tests, status: input.status, pricePaise };
}

export async function listCheckups(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new CheckupError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, CHECKUP_PAGE_SIZE, (page - 1) * CHECKUP_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, tests, status, price_paise, version FROM checkups
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getCheckup(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM checkups WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new CheckupError(404, 'checkup not found');
  return rows[0];
}

export async function createCheckup(db, ownerId, input) {
  const record = parseCheckup(input);
  const { rows } = await db.query(
    `INSERT INTO checkups (owner_id, label, tests, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.tests, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateCheckup(db, ownerId, id, version, input) {
  const record = parseCheckup(input);
  const { rows } = await db.query(
    `UPDATE checkups SET label = $4, tests = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.tests, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new CheckupError(409, 'The checkup was changed or removed');
  return rows[0];
}

export async function removeCheckup(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM checkups WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new CheckupError(404, 'checkup not found');
    await client.query('INSERT INTO checkup_history (checkup_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseCheckups(rows) {
  const totals = { tests: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.tests += row.tests;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellCheckup(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportCheckups(rows) {
  const header = ['label', 'tests', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellCheckup(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// voucher records: validation, storage and reporting.
const VOUCHER_PAGE_SIZE = 25;
const VOUCHER_MAX_COUNT = 100;
const VOUCHER_STATUSES = new Set(['new', 'used', 'expired']);

export class VoucherError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseVoucher(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new VoucherError(400, 'Give the voucher a label of up to 120 characters');
  }
  const uses = Number(input.uses);
  if (!Number.isInteger(uses) || uses < 1 || uses > VOUCHER_MAX_COUNT) {
    throw new VoucherError(400, `uses must be a whole number from 1 to ${VOUCHER_MAX_COUNT}`);
  }
  if (!VOUCHER_STATUSES.has(input.status)) {
    throw new VoucherError(400, 'Unknown voucher status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new VoucherError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, uses, status: input.status, pricePaise };
}

export async function listVouchers(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new VoucherError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, VOUCHER_PAGE_SIZE, (page - 1) * VOUCHER_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, uses, status, price_paise, version FROM vouchers
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getVoucher(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM vouchers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new VoucherError(404, 'voucher not found');
  return rows[0];
}

export async function createVoucher(db, ownerId, input) {
  const record = parseVoucher(input);
  const { rows } = await db.query(
    `INSERT INTO vouchers (owner_id, label, uses, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.uses, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateVoucher(db, ownerId, id, version, input) {
  const record = parseVoucher(input);
  const { rows } = await db.query(
    `UPDATE vouchers SET label = $4, uses = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.uses, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new VoucherError(409, 'The voucher was changed or removed');
  return rows[0];
}

export async function removeVoucher(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM vouchers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new VoucherError(404, 'voucher not found');
    await client.query('INSERT INTO voucher_history (voucher_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseVouchers(rows) {
  const totals = { uses: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.uses += row.uses;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellVoucher(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportVouchers(rows) {
  const header = ['label', 'uses', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellVoucher(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// payment records: validation, storage and reporting.
const PAYMENT_PAGE_SIZE = 25;
const PAYMENT_MAX_COUNT = 12;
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
  if (!Number.isInteger(parts) || parts < 1 || parts > PAYMENT_MAX_COUNT) {
    throw new PaymentError(400, `parts must be a whole number from 1 to ${PAYMENT_MAX_COUNT}`);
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
  const values = [ownerId, PAYMENT_PAGE_SIZE, (page - 1) * PAYMENT_PAGE_SIZE];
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
    client.query('COMMIT');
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

// kennel records: validation, storage and reporting.
const KENNEL_PAGE_SIZE = 25;
const KENNEL_MAX_COUNT = 60;
const KENNEL_STATUSES = new Set(['open', 'full', 'closed']);

export class KennelError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseKennel(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new KennelError(400, 'Give the kennel a label of up to 120 characters');
  }
  const beds = Number(input.beds);
  if (!Number.isInteger(beds) || beds < 1 || beds > KENNEL_MAX_COUNT) {
    throw new KennelError(400, `beds must be a whole number from 1 to ${KENNEL_MAX_COUNT}`);
  }
  if (!KENNEL_STATUSES.has(input.status)) {
    throw new KennelError(400, 'Unknown kennel status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new KennelError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, beds, status: input.status, pricePaise };
}

export async function listKennels(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new KennelError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, KENNEL_PAGE_SIZE, (page - 1) * KENNEL_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, beds, status, price_paise, version FROM kennels
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getKennel(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM kennels WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new KennelError(404, 'kennel not found');
  return rows[0];
}

export async function createKennel(db, ownerId, input) {
  const record = parseKennel(input);
  const { rows } = await db.query(
    `INSERT INTO kennels (owner_id, label, beds, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.beds, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateKennel(db, ownerId, id, version, input) {
  const record = parseKennel(input);
  const { rows } = await db.query(
    `UPDATE kennels SET label = $4, beds = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.beds, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new KennelError(409, 'The kennel was changed or removed');
  return rows[0];
}

export async function removeKennel(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM kennels WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new KennelError(404, 'kennel not found');
    await client.query('INSERT INTO kennel_history (kennel_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseKennels(rows) {
  const totals = { beds: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.beds += row.beds;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellKennel(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportKennels(rows) {
  const header = ['label', 'beds', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellKennel(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// adoption records: validation, storage and reporting.
const ADOPTION_PAGE_SIZE = 25;
const ADOPTION_MAX_COUNT = 4;
const ADOPTION_STATUSES = new Set(['asked', 'matched', 'homed']);

export class AdoptionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseAdoption(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new AdoptionError(400, 'Give the adoption a label of up to 120 characters');
  }
  const puppies = Number(input.puppies);
  if (!Number.isInteger(puppies) || puppies < 1 || puppies > ADOPTION_MAX_COUNT) {
    throw new AdoptionError(400, `puppies must be a whole number from 1 to ${ADOPTION_MAX_COUNT}`);
  }
  if (!ADOPTION_STATUSES.has(input.status)) {
    throw new AdoptionError(400, 'Unknown adoption status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new AdoptionError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, puppies, status: input.status, pricePaise };
}

export async function listAdoptions(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new AdoptionError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, ADOPTION_PAGE_SIZE, (page - 1) * ADOPTION_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, puppies, status, price_paise, version FROM adoptions
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getAdoption(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM adoptions WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new AdoptionError(404, 'adoption not found');
  return rows[0];
}

export async function createAdoption(db, ownerId, input) {
  const record = parseAdoption(input);
  const { rows } = await db.query(
    `INSERT INTO adoptions (owner_id, label, puppies, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.puppies, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateAdoption(db, ownerId, id, version, input) {
  const record = parseAdoption(input);
  const { rows } = await db.query(
    `UPDATE adoptions SET label = $4, puppies = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.puppies, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new AdoptionError(409, 'The adoption was changed or removed');
  return rows[0];
}

export async function removeAdoption(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM adoptions WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new AdoptionError(404, 'adoption not found');
    await client.query('INSERT INTO adoption_history (adoption_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseAdoptions(rows) {
  const totals = { puppies: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.puppies += row.puppies;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellAdoption(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportAdoptions(rows) {
  const header = ['label', 'puppies', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellAdoption(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// shipment records: validation, storage and reporting.
const SHIPMENT_PAGE_SIZE = 25;
const SHIPMENT_MAX_COUNT = 90;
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
  if (!Number.isInteger(parcels) || parcels < 1 || parcels > SHIPMENT_MAX_COUNT) {
    throw new ShipmentError(400, `parcels must be a whole number from 1 to ${SHIPMENT_MAX_COUNT}`);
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
  const values = [ownerId, SHIPMENT_PAGE_SIZE, (page - 1) * SHIPMENT_PAGE_SIZE];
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

// training records: validation, storage and reporting.
const TRAINING_PAGE_SIZE = 25;
const TRAINING_MAX_COUNT = 24;
const TRAINING_STATUSES = new Set(['booked', 'running', 'done']);

export class TrainingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseTraining(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new TrainingError(400, 'Give the training a label of up to 120 characters');
  }
  const lessons = Number(input.lessons);
  if (!Number.isInteger(lessons) || lessons < 1 || lessons > TRAINING_MAX_COUNT) {
    throw new TrainingError(400, `lessons must be a whole number from 1 to ${TRAINING_MAX_COUNT}`);
  }
  if (!TRAINING_STATUSES.has(input.status)) {
    throw new TrainingError(400, 'Unknown training status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new TrainingError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, lessons, status: input.status, pricePaise };
}

export async function listTrainings(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new TrainingError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, TRAINING_PAGE_SIZE, (page - 1) * TRAINING_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, lessons, status, price_paise, version FROM trainings
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getTraining(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM trainings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new TrainingError(404, 'training not found');
  return rows[0];
}

export async function createTraining(db, ownerId, input) {
  const record = parseTraining(input);
  const { rows } = await db.query(
    `INSERT INTO trainings (owner_id, label, lessons, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.lessons, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateTraining(db, ownerId, id, version, input) {
  const record = parseTraining(input);
  const { rows } = await db.query(
    `UPDATE trainings SET label = $4, lessons = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.lessons, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new TrainingError(409, 'The training was changed or removed');
  return rows[0];
}

export async function removeTraining(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM trainings WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new TrainingError(404, 'training not found');
    await client.query('INSERT INTO training_history (training_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseTrainings(rows) {
  const totals = { lessons: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.lessons += row.lessons;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellTraining(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportTrainings(rows) {
  const header = ['label', 'lessons', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellTraining(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// insurance records: validation, storage and reporting.
const INSURANCE_PAGE_SIZE = 25;
const INSURANCE_MAX_COUNT = 9;
const INSURANCE_STATUSES = new Set(['offered', 'active', 'ended']);

export class InsuranceError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseInsurance(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new InsuranceError(400, 'Give the insurance a label of up to 120 characters');
  }
  const claims = Number(input.claims);
  if (!Number.isInteger(claims) || claims < 1 || claims > INSURANCE_MAX_COUNT) {
    throw new InsuranceError(400, `claims must be a whole number from 1 to ${INSURANCE_MAX_COUNT}`);
  }
  if (!INSURANCE_STATUSES.has(input.status)) {
    throw new InsuranceError(400, 'Unknown insurance status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new InsuranceError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, claims, status: input.status, pricePaise };
}

export async function listInsurances(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new InsuranceError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, INSURANCE_PAGE_SIZE, (page - 1) * INSURANCE_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, claims, status, price_paise, version FROM insurances
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getInsurance(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM insurances WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new InsuranceError(404, 'insurance not found');
  return rows[0];
}

export async function createInsurance(db, ownerId, input) {
  const record = parseInsurance(input);
  const { rows } = await db.query(
    `INSERT INTO insurances (owner_id, label, claims, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.claims, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateInsurance(db, ownerId, id, version, input) {
  const record = parseInsurance(input);
  const { rows } = await db.query(
    `UPDATE insurances SET label = $4, claims = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.claims, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new InsuranceError(409, 'The insurance was changed or removed');
  return rows[0];
}

export async function removeInsurance(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM insurances WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new InsuranceError(404, 'insurance not found');
    await client.query('INSERT INTO insurance_history (insurance_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseInsurances(rows) {
  const totals = { claims: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.claims += row.claims;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellInsurance(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportInsurances(rows) {
  const header = ['label', 'claims', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellInsurance(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// review records: validation, storage and reporting.
const REVIEW_PAGE_SIZE = 25;
const REVIEW_MAX_COUNT = 7;
const REVIEW_STATUSES = new Set(['waiting', 'shown', 'hidden']);

export class ReviewError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseReview(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new ReviewError(400, 'Give the review a label of up to 120 characters');
  }
  const photos = Number(input.photos);
  if (!Number.isInteger(photos) || photos < 1 || photos > REVIEW_MAX_COUNT) {
    throw new ReviewError(400, `photos must be a whole number from 1 to ${REVIEW_MAX_COUNT}`);
  }
  if (!REVIEW_STATUSES.has(input.status)) {
    throw new ReviewError(400, 'Unknown review status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new ReviewError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, photos, status: input.status, pricePaise };
}

export async function listReviews(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new ReviewError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, REVIEW_PAGE_SIZE, (page - 1) * REVIEW_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, photos, status, price_paise, version FROM reviews
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getReview(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM reviews WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new ReviewError(404, 'review not found');
  return rows[0];
}

export async function createReview(db, ownerId, input) {
  const record = parseReview(input);
  const { rows } = await db.query(
    `INSERT INTO reviews (owner_id, label, photos, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.photos, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateReview(db, ownerId, id, version, input) {
  const record = parseReview(input);
  const { rows } = await db.query(
    `UPDATE reviews SET label = $4, photos = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.photos, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new ReviewError(409, 'The review was changed or removed');
  return rows[0];
}

export async function removeReview(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM reviews WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new ReviewError(404, 'review not found');
    await client.query('INSERT INTO review_history (review_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseReviews(rows) {
  const totals = { photos: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.photos += row.photos;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellReview(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportReviews(rows) {
  const header = ['label', 'photos', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellReview(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// message records: validation, storage and reporting.
const MESSAGE_PAGE_SIZE = 25;
const MESSAGE_MAX_COUNT = 11;
const MESSAGE_STATUSES = new Set(['draft', 'sent', 'read']);

export class MessageError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseMessage(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new MessageError(400, 'Give the message a label of up to 120 characters');
  }
  const files = Number(input.files);
  if (!Number.isInteger(files) || files < 1 || files > MESSAGE_MAX_COUNT) {
    throw new MessageError(400, `files must be a whole number from 1 to ${MESSAGE_MAX_COUNT}`);
  }
  if (!MESSAGE_STATUSES.has(input.status)) {
    throw new MessageError(400, 'Unknown message status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new MessageError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, files, status: input.status, pricePaise };
}

export async function listMessages(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new MessageError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, MESSAGE_PAGE_SIZE, (page - 1) * MESSAGE_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, files, status, price_paise, version FROM messages
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getMessage(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM messages WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new MessageError(404, 'message not found');
  return rows[0];
}

export async function createMessage(db, ownerId, input) {
  const record = parseMessage(input);
  const { rows } = await db.query(
    `INSERT INTO messages (owner_id, label, files, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.files, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateMessage(db, ownerId, id, version, input) {
  const record = parseMessage(input);
  const { rows } = await db.query(
    `UPDATE messages SET label = $4, files = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.files, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new MessageError(409, 'The message was changed or removed');
  return rows[0];
}

export async function removeMessage(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM messages WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new MessageError(404, 'message not found');
    await client.query('INSERT INTO message_history (message_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseMessages(rows) {
  const totals = { files: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.files += row.files;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellMessage(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportMessages(rows) {
  const header = ['label', 'files', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellMessage(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}

// campaign records: validation, storage and reporting.
const CAMPAIGN_PAGE_SIZE = 25;
const CAMPAIGN_MAX_COUNT = 13;
const CAMPAIGN_STATUSES = new Set(['draft', 'live', 'ended']);

export class CampaignError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseCampaign(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new CampaignError(400, 'Give the campaign a label of up to 120 characters');
  }
  const offers = Number(input.offers);
  if (!Number.isInteger(offers) || offers < 1 || offers > CAMPAIGN_MAX_COUNT) {
    throw new CampaignError(400, `offers must be a whole number from 1 to ${CAMPAIGN_MAX_COUNT}`);
  }
  if (!CAMPAIGN_STATUSES.has(input.status)) {
    throw new CampaignError(400, 'Unknown campaign status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new CampaignError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, offers, status: input.status, pricePaise };
}

export async function listCampaigns(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new CampaignError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, CAMPAIGN_PAGE_SIZE, (page - 1) * CAMPAIGN_PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, offers, status, price_paise, version FROM campaigns
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getCampaign(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM campaigns WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new CampaignError(404, 'campaign not found');
  return rows[0];
}

export async function createCampaign(db, ownerId, input) {
  const record = parseCampaign(input);
  const { rows } = await db.query(
    `INSERT INTO campaigns (owner_id, label, offers, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.offers, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateCampaign(db, ownerId, id, version, input) {
  const record = parseCampaign(input);
  const { rows } = await db.query(
    `UPDATE campaigns SET label = $4, offers = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.offers, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new CampaignError(409, 'The campaign was changed or removed');
  return rows[0];
}

export async function removeCampaign(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM campaigns WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new CampaignError(404, 'campaign not found');
    await client.query('INSERT INTO campaign_history (campaign_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseCampaigns(rows) {
  const totals = { offers: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.offers += row.offers;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellCampaign(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace('"', '""')}"`;
}

export function exportCampaigns(rows) {
  const header = ['label', 'offers', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellCampaign(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
