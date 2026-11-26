import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pg from 'pg';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let pool = null;

export function isPostgresEnabled() {
  return Boolean(process.env.DATABASE_URL);
}

export function getPool() {
  if (!pool && process.env.DATABASE_URL) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000
    });
    pool.on('error', (err) => {
      console.error('[Postgres Pool Error]', err.message);
    });
  }
  return pool;
}

function rowToReport(row) {
  if (!row) return null;
  const obj = {
    id: row.id,
    source: row.source,
    title: row.title,
    category: row.category,
    categoryLabel: row.category_label,
    coords: [Number(row.lat), Number(row.lng)],
    address: row.address,
    status: row.status,
    statusStep: row.status_step,
    slaHours: row.sla_hours,
    elapsedHours: row.elapsed_hours,
    duplicateCount: row.duplicate_count,
    impactRadiusMeters: row.impact_radius_meters,
    criticalZone: row.critical_zone,
    trafficDensity: row.traffic_density,
    baseSeverity: row.base_severity,
    clarificationAnswer: row.clarification_answer,
    reportedBy: row.reported_by,
    reportedAt: row.reported_at,
    beforeImage: row.before_image,
    afterImage: row.after_image,
    phash: row.phash,
    mlaEscalated: row.mla_escalated,
    mlaEscalatedAt: row.mla_escalated_at ? new Date(row.mla_escalated_at).toISOString() : undefined,
    resolution: row.resolution || {}
  };
  if (row.distance_meters !== undefined && row.distance_meters !== null) {
    obj.distanceMeters = Number(row.distance_meters);
  }
  return obj;
}

function rowToUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    phone: row.phone,
    password: row.password_hash,
    role: row.role,
    civicKarma: row.civic_karma
  };
}

/**
 * Initialize schema (with PostGIS) and seed initial data if tables are empty.
 */
export async function initPostgresSchemaAndSeed(seedReports = [], seedUsers = [], hashPasswordFn) {
  const db = getPool();
  if (!db) return false;

  const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf-8');
  await db.query(schemaSql);

  const { rows: userCountRows } = await db.query('SELECT COUNT(*)::int AS cnt FROM users');
  if (userCountRows[0].cnt === 0) {
    for (const u of seedUsers) {
      const uname = (u.username || u.email.split('@')[0]).trim().toLowerCase();
      const pwHash = hashPasswordFn && !String(u.password).startsWith('scrypt$')
        ? hashPasswordFn(u.password)
        : u.password;
      await db.query(
        `INSERT INTO users (id, full_name, username, email, phone, password_hash, role, civic_karma)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [u.id, u.fullName, uname, u.email, u.phone || '', pwHash, u.role || 'citizen', u.civicKarma || 50]
      );
    }
  }

  const { rows: reportCountRows } = await db.query('SELECT COUNT(*)::int AS cnt FROM reports');
  if (reportCountRows[0].cnt === 0) {
    for (const r of seedReports) {
      await insertReportPg({ ...r, source: r.source || 'DEMO' });
    }
  }

  console.log('[Postgres + PostGIS] Schema initialized and verified.');
  return true;
}

export async function listReportsPg() {
  const db = getPool();
  const { rows } = await db.query('SELECT * FROM reports ORDER BY created_at DESC');
  return rows.map(rowToReport);
}

/**
 * PostGIS GIST-indexed spatial duplicate check within maxRadiusMeters (default 50m).
 */
export async function findDuplicateReportPg(lat, lng, category, maxRadiusMeters = 50) {
  const db = getPool();
  const { rows } = await db.query(
    `SELECT *,
            ROUND(ST_Distance(location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography))::int AS distance_meters
     FROM reports
     WHERE status <> 'verified'
       AND category = $3
       AND ST_DWithin(location, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $4)
     ORDER BY distance_meters ASC
     LIMIT 1`,
    [lat, lng, category, maxRadiusMeters]
  );
  return rows[0] ? rowToReport(rows[0]) : null;
}

export async function insertReportPg(r) {
  const db = getPool();
  const [lat, lng] = r.coords;
  const { rows } = await db.query(
    `INSERT INTO reports (
      id, source, title, category, category_label, lat, lng, location, address,
      status, status_step, sla_hours, elapsed_hours, duplicate_count, impact_radius_meters,
      critical_zone, traffic_density, base_severity, clarification_answer,
      reported_by, reported_at, before_image, after_image, phash, resolution
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_MakePoint($7, $6), 4326)::geography, $8,
      $9, $10, $11, $12, $13, $14,
      $15, $16, $17, $18,
      $19, $20, $21, $22, $23, $24::jsonb
    ) RETURNING *`,
    [
      r.id,
      r.source || 'SAHAYATA_LIVE',
      r.title,
      r.category,
      r.categoryLabel || r.category,
      lat,
      lng,
      r.address || 'Hill Road, Bandra West, Mumbai',
      r.status || 'reported',
      r.statusStep || 1,
      r.slaHours || 24,
      r.elapsedHours || 1,
      r.duplicateCount || 1,
      r.impactRadiusMeters || 100,
      r.criticalZone || 'Ward H/West Corridor',
      r.trafficDensity || 'Medium',
      r.baseSeverity || 28,
      r.clarificationAnswer || 'Standard reporting',
      r.reportedBy || 'You (Citizen)',
      r.reportedAt || 'Just now',
      r.beforeImage || null,
      r.afterImage || null,
      r.phash || null,
      JSON.stringify(r.resolution || {})
    ]
  );
  return rowToReport(rows[0]);
}

export async function getReportByIdPg(id) {
  const db = getPool();
  const { rows } = await db.query('SELECT * FROM reports WHERE id = $1', [id]);
  return rows[0] ? rowToReport(rows[0]) : null;
}

export async function endorseReportPg(id) {
  const db = getPool();
  const { rows } = await db.query(
    `UPDATE reports
     SET duplicate_count = duplicate_count + 1, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id]
  );
  return rows[0] ? rowToReport(rows[0]) : null;
}

export async function notifyWardPg(id) {
  const db = getPool();
  const { rows } = await db.query(
    `UPDATE reports
     SET mla_escalated = TRUE, mla_escalated_at = NOW(), updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id]
  );
  return rows[0] ? rowToReport(rows[0]) : null;
}

export async function updateReportProgressPg(id, { status, statusStep, afterImage, resolution }) {
  const db = getPool();
  const { rows } = await db.query(
    `UPDATE reports
     SET status = $2,
         status_step = $3,
         after_image = COALESCE($4, after_image),
         resolution = $5::jsonb,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, status, statusStep, afterImage || null, JSON.stringify(resolution || {})]
  );
  return rows[0] ? rowToReport(rows[0]) : null;
}

export async function verifyReportPg(id, { status, statusStep, elapsedHours, resolution }) {
  const db = getPool();
  const { rows } = await db.query(
    `UPDATE reports
     SET status = $2,
         status_step = $3,
         elapsed_hours = COALESCE($4, elapsed_hours),
         resolution = $5::jsonb,
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, status, statusStep, elapsedHours ?? null, JSON.stringify(resolution || {})]
  );
  return rows[0] ? rowToReport(rows[0]) : null;
}

export async function findUserByIdentifierPg(identifier) {
  const db = getPool();
  const clean = String(identifier || '').trim().toLowerCase();
  const { rows } = await db.query(
    `SELECT * FROM users WHERE LOWER(username) = $1 OR LOWER(email) = $1 LIMIT 1`,
    [clean]
  );
  return rows[0] ? rowToUser(rows[0]) : null;
}

export async function findUserConflictPg(username, email) {
  const db = getPool();
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const { rows } = await db.query(
    `SELECT username, email FROM users WHERE LOWER(username) = $1 OR ($2 <> '' AND LOWER(email) = $2) LIMIT 1`,
    [cleanUser, cleanEmail]
  );
  return rows[0] || null;
}

export async function createUserPg(u) {
  const db = getPool();
  const { rows } = await db.query(
    `INSERT INTO users (id, full_name, username, email, phone, password_hash, role, civic_karma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [u.id, u.fullName, u.username, u.email, u.phone, u.password, u.role, u.civicKarma]
  );
  return rowToUser(rows[0]);
}

export async function updateUserPasswordPg(id, passwordHash) {
  const db = getPool();
  await db.query('UPDATE users SET password_hash = $2 WHERE id = $1', [id, passwordHash]);
}
