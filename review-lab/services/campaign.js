// campaign records: validation, storage and reporting.
const PAGE_SIZE = 25;
const MAX_COUNT = 13;
const CAMPAIGN_STATUSES = new Set(['draft', 'live', 'ended']);

export class CampaignError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function parseCampaign(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : '';
  if (!label || label.length > 120) {
    throw new CampaignError(400, 'Give the campaign a label of up to 120 characters');
  }
  const offers = Number(input.offers);
  if (!Number.isInteger(offers) || offers < 1 || offers > MAX_COUNT) {
    throw new CampaignError(400, `offers must be a whole number from 1 to ${MAX_COUNT}`);
  }
  if (!CAMPAIGN_STATUSES.has(input.status)) {
    throw new CampaignError(400, 'Unknown campaign status');
  }
  const pricePaise = Number(input.pricePaise);
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new CampaignError(400, 'pricePaise must be a whole number of paise');
  }
  return { label, offers, status: input.status, pricePaise };
}

export async function listCampaigns(db, ownerId, { page = 1, status = null } = {}) {
  if (!Number.isInteger(page) || page < 1) {
    throw new CampaignError(400, 'page must be a positive whole number');
  }
  const values = [ownerId, PAGE_SIZE, (page - 1) * PAGE_SIZE];
  let filter = '';
  if (status !== null) {
    values.push(status);
    filter = ' AND status = $4';
  }
  const { rows } = await db.query(
    `SELECT id, label, offers, status, price_paise, version FROM campaigns
     WHERE owner_id = $1${filter} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3`,
    values,
  );
  return rows;
}

export async function getCampaign(db, ownerId, id) {
  const { rows } = await db.query('SELECT * FROM campaigns WHERE id = $1 AND owner_id = $2', [id, ownerId]);
  if (rows.length === 0) throw new CampaignError(404, 'campaign not found');
  return rows[0];
}

export async function createCampaign(db, ownerId, input) {
  const record = parseCampaign(input);
  const { rows } = await db.query(
    `INSERT INTO campaigns (owner_id, label, offers, status, price_paise)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [ownerId, record.label, record.offers, record.status, record.pricePaise],
  );
  return rows[0];
}

export async function updateCampaign(db, ownerId, id, version, input) {
  const record = parseCampaign(input);
  const { rows } = await db.query(
    `UPDATE campaigns SET label = $4, offers = $5, status = $6, price_paise = $7, version = version + 1
     WHERE id = $1 AND owner_id = $2 AND version = $3 RETURNING *`,
    [id, ownerId, version, record.label, record.offers, record.status, record.pricePaise],
  );
  if (rows.length === 0) throw new CampaignError(409, 'The campaign was changed or removed');
  return rows[0];
}

export async function removeCampaign(pool, ownerId, id) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query('DELETE FROM campaigns WHERE id = $1 AND owner_id = $2', [id, ownerId]);
    if (rowCount === 0) throw new CampaignError(404, 'campaign not found');
    await client.query('INSERT INTO campaign_history (campaign_id, owner_id, action) VALUES ($1, $2, $3)', [id, ownerId, 'removed']);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export function summariseCampaigns(rows) {
  const totals = { offers: 0, pricePaise: 0, averagePaise: 0, byStatus: {} };
  for (const row of rows) {
    totals.offers += row.offers;
    totals.pricePaise += row.price_paise;
    totals.byStatus[row.status] = (totals.byStatus[row.status] ?? 0) + 1;
  }
  totals.averagePaise = rows.length === 0 ? 0 : Math.round(totals.pricePaise / rows.length);
  return totals;
}

function csvCellCampaign(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function exportCampaigns(rows) {
  const header = ['label', 'offers', 'status', 'price_paise'];
  const lines = rows.map((row) => header.map((name) => csvCellCampaign(row[name])).join(','));
  return [header.join(','), ...lines].join('\r\n');
}
