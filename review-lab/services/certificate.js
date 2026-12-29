// certificate records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 15;
const CERTIFICATE_STATUSES = new Set(['asked', 'issued', 'revoked']);

export class CertificateError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseCertificate(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new CertificateError(400, 'Give the certificate a label of up to 120 characters');
  }
  const pages = Number(input.pages);
  if (!Number.isInteger(pages) || pages < 1 || pages > MAX_COUNT) {
    throw new CertificateError(400, `pages must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!CERTIFICATE_STATUSES.has(input.status)) {
    throw new CertificateError(400, 'Unknown certificate status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new CertificateError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, pages, status: input.status, pricePaise };
}

export async function listCertificates(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new CertificateError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, pages, status, price_paise, version FROM certificates
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getCertificate(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM certificates WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new CertificateError(404, 'certificate not found');
  return rows[0];
}

export async function createCertificate(db, ownerId, input) {
  const record = parseCertificate(input);
  const { rows } = await db.query(
    `INSERT INTO certificates (owner_id, label, pages, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.pages, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateCertificate(db, ownerId, id, version, input) {
  const record = parseCertificate(input);
  const { rows } = await db.query(
    `UPDATE certificates SET label = $4, pages = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.pages, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new CertificateError(409, 'The certificate was changed or removed');
  return rows[0];
}

export async function removeCertificate(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM certificates WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new CertificateError(404, 'certificate not found');
    await client.query('INSERT INTO certificate_history (certificate_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseCertificates(rows) {
  const totals = { pages: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.pages += row.pages;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellCertificate(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportCertificates(rows) {
  const header = ['label', 'pages', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellCertificate(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
