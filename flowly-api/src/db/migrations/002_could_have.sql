-- 002: "Could have" features — recurring transactions and receipt photos.

CREATE TABLE recurring_rules (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id BIGINT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  type        VARCHAR(7) NOT NULL CHECK (type IN ('income','expense')),
  amount      NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method      VARCHAR(10) NOT NULL DEFAULT 'card' CHECK (method IN ('cash','card','wallet','transfer')),
  note        VARCHAR(200),
  frequency   VARCHAR(7) NOT NULL CHECK (frequency IN ('weekly','monthly')),
  start_date  DATE NOT NULL,
  runs_count  INTEGER NOT NULL DEFAULT 0 CHECK (runs_count >= 0),
  -- next_run is always start_date + runs_count * interval (keeps month-end anchoring correct)
  next_run    DATE NOT NULL,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_rr_due ON recurring_rules (user_id, active, next_run);

ALTER TABLE transactions ADD COLUMN recurring_id BIGINT REFERENCES recurring_rules(id) ON DELETE SET NULL;

-- Receipts are stored in PostgreSQL (BYTEA) so they survive redeploys on
-- platforms with ephemeral disks (Render free tier). Max 2 MB enforced by the API.
CREATE TABLE receipts (
  transaction_id BIGINT PRIMARY KEY REFERENCES transactions(id) ON DELETE CASCADE,
  user_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mime_type      VARCHAR(20) NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  size_bytes     INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 2097152),
  data           BYTEA NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
