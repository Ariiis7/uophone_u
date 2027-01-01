CREATE TABLE IF NOT EXISTS char_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  qq TEXT NOT NULL,
  platform TEXT NOT NULL,
  external_id TEXT NOT NULL,
  author TEXT,
  content TEXT NOT NULL,
  url TEXT NOT NULL,
  published_at TEXT,
  char_comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (qq, platform, external_id)
);
CREATE INDEX IF NOT EXISTS idx_char_items_qq_created ON char_items (qq, created_at DESC);

-- One active, randomly generated collector credential per Uouo account.
-- Only the SHA-256 hash is stored; the plaintext token is returned once at issuance.
CREATE TABLE IF NOT EXISTS collector_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  qq TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_collector_credentials_qq ON collector_credentials (qq);
