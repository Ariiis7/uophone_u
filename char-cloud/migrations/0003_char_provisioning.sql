-- Persist the Railway resources owned by each verified Uouo account.
-- No passwords or collector tokens are stored in this table.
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
