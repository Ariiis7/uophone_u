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

CREATE INDEX IF NOT EXISTS idx_char_items_qq_created
  ON char_items (qq, created_at DESC);

-- One active collector credential per Uouo account.
-- Only the SHA-256 hash is stored; plaintext tokens are returned once.
CREATE TABLE IF NOT EXISTS collector_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  qq TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_collector_credentials_qq
  ON collector_credentials (qq);

-- Per-account Railway resources and provisioning lifecycle. Never store plaintext secrets here.
CREATE TABLE IF NOT EXISTS char_provisioning (
  qq TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (state IN ('requested', 'provisioning', 'awaiting_social_login', 'ready', 'suspended', 'deprovisioning', 'failed')),
  service_id TEXT UNIQUE,
  volume_id TEXT UNIQUE,
  domain TEXT UNIQUE,
  deployment_id TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_char_provisioning_state_updated
  ON char_provisioning (state, updated_at);
