// review records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 7;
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
  if (!Number.isInteger(photos) || photos < 1 || photos > MAX_COUNT) {
    throw new ReviewError(400, `photos must be a whole number from 1 to ${MAX_COUNT}`);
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
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ` AND status = '${status}'`;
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
