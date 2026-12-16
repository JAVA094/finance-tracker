-- 001: core schema (Third Normal Form). Money is NUMERIC(12,2), never float.

CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  email         VARCHAR(255) NOT NULL UNIQUE,
  display_name  VARCHAR(60)  NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  currency      CHAR(3)      NOT NULL DEFAULT 'UZS' CHECK (currency IN ('UZS','USD','EUR')),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE categories (
  id       BIGSERIAL PRIMARY KEY,
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name     VARCHAR(40) NOT NULL,
  emoji    VARCHAR(8)  NOT NULL DEFAULT '💸',
  color    CHAR(7)     NOT NULL DEFAULT '#7C5CFF' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  type     VARCHAR(7)  NOT NULL CHECK (type IN ('income','expense')),
  UNIQUE (user_id, name, type)
);

CREATE TABLE transactions (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- NO ACTION = restrict, but checked at end of statement, so deleting a user
  -- (which cascades to both categories and transactions) still succeeds.
  -- Deleting a category that is in use fails with 23503 -> API returns 409.
  category_id BIGINT NOT NULL REFERENCES categories(id) ON DELETE NO ACTION,
  amount      NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  type        VARCHAR(7) NOT NULL CHECK (type IN ('income','expense')),
  method      VARCHAR(10) NOT NULL DEFAULT 'card' CHECK (method IN ('cash','card','wallet','transfer')),
  note        VARCHAR(200),
  occurred_on DATE NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_tx_user_date ON transactions (user_id, occurred_on DESC);
CREATE INDEX idx_tx_user_cat  ON transactions (user_id, category_id);

CREATE TABLE budgets (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id  BIGINT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  month        DATE NOT NULL CHECK (date_trunc('month', month) = month),
  limit_amount NUMERIC(12,2) NOT NULL CHECK (limit_amount > 0),
  UNIQUE (user_id, category_id, month)
);

CREATE TABLE goals (
  id            BIGSERIAL PRIMARY KEY,
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title         VARCHAR(80) NOT NULL,
  target_amount NUMERIC(12,2) NOT NULL CHECK (target_amount > 0),
  saved_amount  NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (saved_amount >= 0),
  deadline      DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_goals_user ON goals (user_id);

CREATE TABLE refresh_tokens (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) NOT NULL UNIQUE,   -- SHA-256 of the token, never the raw token
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_rt_user ON refresh_tokens (user_id);
