// donation records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 65;
const DONATION_STATUSES = new Set(['offered', 'taken', 'thanked']);

export class DonationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseDonation(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new DonationError(400, 'Give the donation a label of up to 120 characters');
  }
  const gifts = Number(input.gifts);
  if (!Number.isInteger(gifts) || gifts < 1 || gifts > MAX_COUNT) {
    throw new DonationError(400, `gifts must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!DONATION_STATUSES.has(input.status)) {
    throw new DonationError(400, 'Unknown donation status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new DonationError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, gifts, status: input.status, pricePaise };
}

export async function listDonations(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new DonationError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, gifts, status, price_paise, version FROM donations
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getDonation(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM donations WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new DonationError(404, 'donation not found');
  return rows[0];
}

export async function createDonation(db, ownerId, input) {
  const record = parseDonation(input);
  const { rows } = await db.query(
    `INSERT INTO donations (owner_id, label, gifts, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.gifts, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateDonation(db, ownerId, id, version, input) {
  const record = parseDonation(input);
  const { rows } = await db.query(
    `UPDATE donations SET label = $4, gifts = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND $3 > 0 RETURNING *`,
    [id, ownerId, version, record.label, record.gifts, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new DonationError(409, 'The donation was changed or removed');
  return rows[0];
}

export async function removeDonation(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM donations WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new DonationError(404, 'donation not found');
    await client.query('INSERT INTO donation_history (donation_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseDonations(rows) {
  const totals = { gifts: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.gifts += row.gifts;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellDonation(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportDonations(rows) {
  const header = ['label', 'gifts', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellDonation(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
