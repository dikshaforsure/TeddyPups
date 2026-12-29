// microchip records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 75;
const MICROCHIP_STATUSES = new Set(['ordered', 'fitted', 'lost']);

export class MicrochipError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseMicrochip(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new MicrochipError(400, 'Give the microchip a label of up to 120 characters');
  }
  const scans = Number(input.scans);
  if (!Number.isInteger(scans) || scans < 1 || scans > MAX_COUNT) {
    throw new MicrochipError(400, `scans must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!MICROCHIP_STATUSES.has(input.status)) {
    throw new MicrochipError(400, 'Unknown microchip status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new MicrochipError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, scans, status: input.status, pricePaise };
}

export async function listMicrochips(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new MicrochipError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, scans, status, price_paise, version FROM microchips
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getMicrochip(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM microchips WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new MicrochipError(404, 'microchip not found');
  return rows[0];
}

export async function createMicrochip(db, ownerId, input) {
  const record = parseMicrochip(input);
  const { rows } = await db.query(
    `INSERT INTO microchips (owner_id, label, scans, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.scans, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateMicrochip(db, ownerId, id, version, input) {
  const record = parseMicrochip(input);
  const { rows } = await db.query(
    `UPDATE microchips SET label = $4, scans = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.scans, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new MicrochipError(409, 'The microchip was changed or removed');
  return rows[0];
}

export async function removeMicrochip(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM microchips WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new MicrochipError(404, 'microchip not found');
    await client.query('INSERT INTO microchip_history (microchip_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseMicrochips(rows) {
  const totals = { scans: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.scans += row.scans;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellMicrochip(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportMicrochips(rows) {
  const header = ['label', 'scans', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellMicrochip(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
