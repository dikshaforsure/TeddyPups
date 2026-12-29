// message records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 11;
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
  if (!Number.isInteger(files) || files < 1 || files > MAX_COUNT) {
    throw new MessageError(400, `files must be a whole number from 1 to ${MAX_COUNT}`);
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
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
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
