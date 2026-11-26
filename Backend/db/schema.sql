-- Sahayata Production Schema (PostgreSQL + PostGIS)
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('citizen', 'ward_engineer', 'mla')),
  civic_karma INTEGER NOT NULL DEFAULT 50,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_username_lower ON users (LOWER(username));
CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'SAHAYATA_LIVE',
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  category_label TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  location GEOGRAPHY(POINT, 4326) NOT NULL,
  address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reported' CHECK (status IN ('reported', 'clustered', 'prioritized', 'assigned', 'resolved', 'verified')),
  status_step INTEGER NOT NULL DEFAULT 1 CHECK (status_step BETWEEN 1 AND 6),
  sla_hours INTEGER NOT NULL DEFAULT 24,
  elapsed_hours INTEGER NOT NULL DEFAULT 1,
  duplicate_count INTEGER NOT NULL DEFAULT 1,
  impact_radius_meters INTEGER NOT NULL DEFAULT 100,
  critical_zone TEXT,
  traffic_density TEXT,
  base_severity INTEGER NOT NULL DEFAULT 28,
  clarification_answer TEXT,
  reported_by TEXT,
  reported_at TEXT,
  before_image TEXT,
  after_image TEXT,
  phash TEXT,
  mla_escalated BOOLEAN NOT NULL DEFAULT FALSE,
  mla_escalated_at TIMESTAMPTZ,
  resolution JSONB NOT NULL DEFAULT '{}'::jsonb,
  verifications JSONB NOT NULL DEFAULT '{"verifiedCount":0,"reopenedCount":0}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- GIST spatial index for sub-millisecond ST_DWithin radius duplicate queries
CREATE INDEX IF NOT EXISTS idx_reports_location_gist ON reports USING GIST (location);
CREATE INDEX IF NOT EXISTS idx_reports_category_status ON reports (category, status);
