-- 003: Debts (money lent and borrowed) + repayments, linked to transactions.
-- Old migrations are never edited; this file only adds.

-- ---------------------------------------------------------------------------
-- System categories: "Debt / Loan" exists once per type (income + expense) for
-- every user, because a transaction's type must match its category's type.
-- System categories cannot be edited, deleted, budgeted or picked manually.
-- ---------------------------------------------------------------------------
ALTER TABLE categories ADD COLUMN is_system BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO categories (user_id, name, emoji, color, type, is_system)
SELECT u.id, 'Debt / Loan', '🤝', '#9A9AB0', t.type, TRUE
FROM users u CROSS JOIN (VALUES ('income'), ('expense')) AS t(type)
ON CONFLICT (user_id, name, type) DO UPDATE SET is_system = TRUE;

-- ---------------------------------------------------------------------------
CREATE TABLE debts (
  id                BIGSERIAL PRIMARY KEY,
  user_id           BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  person_name       VARCHAR(60) NOT NULL,
  direction         VARCHAR(8) NOT NULL CHECK (direction IN ('lent', 'borrowed')),
  amount            NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  paid_amount       NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  note              VARCHAR(200),
  given_on          DATE NOT NULL,
  due_date          DATE,
  status            VARCHAR(7) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  record_in_balance BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT debts_paid_le_amount CHECK (paid_amount <= amount),          -- no overpayment, even if the API is bypassed
  CONSTRAINT debts_due_after_given CHECK (due_date IS NULL OR due_date >= given_on),
  CONSTRAINT debts_status_matches CHECK ((status = 'settled') = (paid_amount = amount))
);
CREATE INDEX idx_debts_user_status ON debts (user_id, status);

CREATE TABLE debt_payments (
  id         BIGSERIAL PRIMARY KEY,
  debt_id    BIGINT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount     NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  paid_on    DATE NOT NULL,
  note       VARCHAR(200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_debt_payments_debt ON debt_payments (debt_id);

-- ---------------------------------------------------------------------------
-- Link transactions to the debt (principal) and to individual payments.
-- ON DELETE CASCADE: deleting a debt or a payment removes its balance entry.
-- ---------------------------------------------------------------------------
ALTER TABLE transactions
  ADD COLUMN debt_id         BIGINT REFERENCES debts(id) ON DELETE CASCADE,
  ADD COLUMN debt_payment_id BIGINT REFERENCES debt_payments(id) ON DELETE CASCADE,
  ADD CONSTRAINT tx_payment_needs_debt CHECK (debt_payment_id IS NULL OR debt_id IS NOT NULL);

CREATE INDEX idx_tx_debt ON transactions (debt_id) WHERE debt_id IS NOT NULL;
-- At most one principal transaction per debt and one transaction per payment
CREATE UNIQUE INDEX uq_tx_debt_principal ON transactions (debt_id) WHERE debt_id IS NOT NULL AND debt_payment_id IS NULL;
CREATE UNIQUE INDEX uq_tx_debt_payment ON transactions (debt_payment_id) WHERE debt_payment_id IS NOT NULL;
