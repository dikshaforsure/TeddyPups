// passport records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 36;
const PASSPORT_STATUSES = new Set(['asked', 'issued', 'expired']);

export class PassportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parsePassport(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new PassportError(400, 'Give the passport a label of up to 120 characters');
  }
  const stamps = Number(input.stamps);
  if (!Number.isInteger(stamps) || stamps < 1 || stamps > MAX_COUNT) {
    throw new PassportError(400, `stamps must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!PASSPORT_STATUSES.has(input.status)) {
    throw new PassportError(400, 'Unknown passport status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new PassportError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, stamps, status: input.status, pricePaise };
}

export async function listPassports(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new PassportError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, stamps, status, price_paise, version FROM passports
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getPassport(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM passports WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new PassportError(404, 'passport not found');
  return rows[0];
}

export async function createPassport(db, ownerId, input) {
  const record = parsePassport(input);
  const { rows } = await db.query(
    `INSERT INTO passports (owner_id, label, stamps, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.stamps, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updatePassport(db, ownerId, id, version, input) {
  const record = parsePassport(input);
  const { rows } = await db.query(
    `UPDATE passports SET label = $4, stamps = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.stamps, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new PassportError(409, 'The passport was changed or removed');
  return rows[0];
}

export async function removePassport(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM passports WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new PassportError(404, 'passport not found');
    await client.query('INSERT INTO passport_history (passport_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summarisePassports(rows) {
  const totals = { stamps: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.stamps += row.stamps;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellPassport(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportPassports(rows) {
  const header = ['label', 'stamps', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellPassport(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
