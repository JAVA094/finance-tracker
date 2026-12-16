-- 004: Goal contributions (deposits / withdrawals) + "Savings" system category.
-- Never edits older migrations; only adds.

-- ---------------------------------------------------------------------------
-- System categories now have a key, so "Debt / Loan" and "Savings" can be told apart.
-- ---------------------------------------------------------------------------
ALTER TABLE categories ADD COLUMN system_key VARCHAR(10) CHECK (system_key IN ('debt', 'savings'));
UPDATE categories SET system_key = 'debt' WHERE is_system; -- backfill BEFORE the consistency check
ALTER TABLE categories ADD CONSTRAINT categories_system_key_flag CHECK ((system_key IS NULL) = (NOT is_system));

CREATE UNIQUE INDEX uq_categories_system ON categories (user_id, system_key, type) WHERE system_key IS NOT NULL;

INSERT INTO categories (user_id, name, emoji, color, type, is_system, system_key)
SELECT u.id, 'Savings', '🐷', '#C6FF3D', t.type, TRUE, 'savings'
FROM users u CROSS JOIN (VALUES ('income'), ('expense')) AS t(type)
ON CONFLICT (user_id, name, type) DO UPDATE SET is_system = TRUE, system_key = 'savings';

-- ---------------------------------------------------------------------------
CREATE TABLE goal_contributions (
  id          BIGSERIAL PRIMARY KEY,
  goal_id     BIGINT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        VARCHAR(8) NOT NULL CHECK (type IN ('deposit', 'withdraw')),
  amount      NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  note        VARCHAR(200),
  occurred_on DATE NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_goal_contrib_goal ON goal_contributions (goal_id, occurred_on DESC, id DESC);

-- Existing goals: turn the current saved_amount into an opening deposit, so that
-- saved_amount = Σ deposits − Σ withdrawals holds for every goal from now on.
INSERT INTO goal_contributions (goal_id, user_id, type, amount, note, occurred_on, created_at)
SELECT id, user_id, 'deposit', saved_amount, 'Opening balance', created_at::date, created_at
FROM goals WHERE saved_amount > 0;

-- ---------------------------------------------------------------------------
-- Link transactions to a contribution ("Also record in my balance").
-- Deleting a contribution (or its goal) removes the transaction too.
-- ---------------------------------------------------------------------------
ALTER TABLE transactions
  ADD COLUMN goal_contribution_id BIGINT REFERENCES goal_contributions(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX uq_tx_goal_contribution ON transactions (goal_contribution_id) WHERE goal_contribution_id IS NOT NULL;

-- One flag for every money MOVE that is not real income/spending (debts, savings).
-- Analytics and budgets filter on NOT is_transfer; the balance still includes them.
ALTER TABLE transactions
  ADD COLUMN is_transfer BOOLEAN GENERATED ALWAYS AS (debt_id IS NOT NULL OR goal_contribution_id IS NOT NULL) STORED;
