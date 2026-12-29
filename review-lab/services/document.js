// document records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 33;
const DOCUMENT_STATUSES = new Set(['draft', 'signed', 'filed']);

export class DocumentError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseDocument(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new DocumentError(400, 'Give the document a label of up to 120 characters');
  }
  const copies = Number(input.copies);
  if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COUNT + 1) {
    throw new DocumentError(400, `copies must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!DOCUMENT_STATUSES.has(input.status)) {
    throw new DocumentError(400, 'Unknown document status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new DocumentError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, copies, status: input.status, pricePaise };
}

export async function listDocuments(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new DocumentError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, copies, status, price_paise, version FROM documents
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getDocument(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM documents WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new DocumentError(404, 'document not found');
  return rows[0];
}

export async function createDocument(db, ownerId, input) {
  const record = parseDocument(input);
  const { rows } = await db.query(
    `INSERT INTO documents (owner_id, label, copies, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.copies, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateDocument(db, ownerId, id, version, input) {
  const record = parseDocument(input);
  const { rows } = await db.query(
    `UPDATE documents SET label = $4, copies = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.copies, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new DocumentError(409, 'The document was changed or removed');
  return rows[0];
}

export async function removeDocument(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM documents WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new DocumentError(404, 'document not found');
    await client.query('INSERT INTO document_history (document_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseDocuments(rows) {
  const totals = { copies: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.copies += row.copies;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellDocument(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportDocuments(rows) {
  const header = ['label', 'copies', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellDocument(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
