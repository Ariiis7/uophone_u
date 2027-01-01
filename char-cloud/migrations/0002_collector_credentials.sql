-- Add one active collector credential per Uouo account.
-- The Worker stores only SHA-256 hashes; plaintext tokens are returned once.
CREATE TABLE IF NOT EXISTS collector_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  qq TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_collector_credentials_qq
  ON collector_credentials (qq);
