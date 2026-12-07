-- Used seed tokens (single use). Rows are deleted once the token has expired anyway.
CREATE TABLE IF NOT EXISTS tokens (
  jti TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tokens_expires_at ON tokens (expires_at);

-- Verified results. No name, no IP, no device data. Deleted after 180 days.
CREATE TABLE IF NOT EXISTS results (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL CHECK (mode IN ('daily', 'free')),
  seed INTEGER NOT NULL,
  log TEXT NOT NULL,
  stats TEXT NOT NULL,
  score INTEGER NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS results_expires_at ON results (expires_at);
