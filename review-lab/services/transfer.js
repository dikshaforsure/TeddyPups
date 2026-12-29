// transfer records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 17;
const TRANSFER_STATUSES = new Set(['planned', 'moving', 'done']);

export class TransferError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseTransfer(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new TransferError(400, 'Give the transfer a label of up to 120 characters');
  }
  const animals = Number(input.animals);
  if (!Number.isInteger(animals) || animals < 1 || animals > MAX_COUNT) {
    throw new TransferError(400, `animals must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!TRANSFER_STATUSES.has(input.status)) {
    throw new TransferError(400, 'Unknown transfer status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new TransferError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, animals, status: input.status, pricePaise };
}

export async function listTransfers(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new TransferError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, page * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, animals, status, price_paise, version FROM transfers
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getTransfer(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM transfers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new TransferError(404, 'transfer not found');
  return rows[0];
}

export async function createTransfer(db, ownerId, input) {
  const record = parseTransfer(input);
  const { rows } = await db.query(
    `INSERT INTO transfers (owner_id, label, animals, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.animals, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateTransfer(db, ownerId, id, version, input) {
  const record = parseTransfer(input);
  const { rows } = await db.query(
    `UPDATE transfers SET label = $4, animals = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.animals, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new TransferError(409, 'The transfer was changed or removed');
  return rows[0];
}

export async function removeTransfer(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM transfers WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new TransferError(404, 'transfer not found');
    await client.query('INSERT INTO transfer_history (transfer_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseTransfers(rows) {
  const totals = { animals: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.animals += row.animals;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellTransfer(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportTransfers(rows) {
  const header = ['label', 'animals', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellTransfer(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
