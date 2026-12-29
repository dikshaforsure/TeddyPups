// waitlist records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 45;
const WAITLIST_STATUSES = new Set(['waiting', 'called', 'closed']);

export class WaitlistError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseWaitlist(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new WaitlistError(400, 'Give the waitlist a label of up to 120 characters');
  }
  const places = Number(input.places);
  if (!Number.isInteger(places) || places < 1 || places > MAX_COUNT) {
    throw new WaitlistError(400, `places must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!WAITLIST_STATUSES.has(input.status)) {
    throw new WaitlistError(400, 'Unknown waitlist status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new WaitlistError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, places, status: input.status, pricePaise };
}

export async function listWaitlists(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new WaitlistError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, places, status, price_paise, version FROM waitlists
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getWaitlist(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM waitlists WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new WaitlistError(404, 'waitlist not found');
  return rows[0];
}

export async function createWaitlist(db, ownerId, input) {
  const record = parseWaitlist(input);
  const { rows } = await db.query(
    `INSERT INTO waitlists (owner_id, label, places, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.places, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateWaitlist(db, ownerId, id, version, input) {
  const record = parseWaitlist(input);
  const { rows } = await db.query(
    `UPDATE waitlists SET label = $4, places = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.places, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new WaitlistError(409, 'The waitlist was changed or removed');
  return rows[0];
}

export async function removeWaitlist(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM waitlists WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new WaitlistError(404, 'waitlist not found');
    await client.query('INSERT INTO waitlist_history (waitlist_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseWaitlists(rows) {
  const totals = { places: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.places += row.places;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellWaitlist(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportWaitlists(rows) {
  const header = ['label', 'places', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellWaitlist(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
