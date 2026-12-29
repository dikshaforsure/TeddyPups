// training records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 24;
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
  if (!Number.isInteger(lessons) || lessons < 1 || lessons > MAX_COUNT) {
    throw new TrainingError(400, `lessons must be a whole number from 1 to ${MAX_COUNT}`);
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
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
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
