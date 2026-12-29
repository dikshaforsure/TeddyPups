// litter records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 14;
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
  if (!Number.isInteger(puppies) || puppies < 1 || puppies > MAX_COUNT) {
    throw new LitterError(400, `puppies must be a whole number from 1 to ${MAX_COUNT}`);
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
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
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
  return `"${safe.replace('"', '""')}"`;
}

export function exportLitters(rows) {
  const header = ['label', 'puppies', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellLitter(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
