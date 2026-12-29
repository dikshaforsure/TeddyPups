// visit records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 5;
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
  if (!Number.isInteger(visitors) || visitors < 1 || visitors > MAX_COUNT) {
    throw new VisitError(400, `visitors must be a whole number from 1 to ${MAX_COUNT}`);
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
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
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
