# Flowly — Entity-Relationship diagram

```mermaid
erDiagram
    users ||--o{ categories : owns
    users ||--o{ transactions : records
    users ||--o{ budgets : sets
    users ||--o{ goals : saves_for
    users ||--o{ refresh_tokens : has_sessions
    users ||--o{ recurring_rules : schedules
    categories ||--o{ transactions : classifies
    categories ||--o{ budgets : limited_by
    categories ||--o{ recurring_rules : used_by
    recurring_rules |o--o{ transactions : generates
    transactions ||--o| receipts : has_photo

    users {
        BIGSERIAL id PK
        VARCHAR email UK
        VARCHAR display_name
        VARCHAR password_hash "bcrypt cost 12"
        CHAR currency "UZS | USD | EUR"
        TIMESTAMPTZ created_at
    }
    categories {
        BIGSERIAL id PK
        BIGINT user_id FK
        VARCHAR name "UNIQUE(user_id, name, type)"
        VARCHAR emoji
        CHAR color "#RRGGBB"
        VARCHAR type "income | expense"
    }
    transactions {
        BIGSERIAL id PK
        BIGINT user_id FK
        BIGINT category_id FK "NO ACTION (restrict)"
        NUMERIC amount "12,2  > 0"
        VARCHAR type
        VARCHAR method "cash | card | wallet | transfer"
        VARCHAR note "<= 200"
        DATE occurred_on
        BIGINT recurring_id FK "SET NULL"
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }
    budgets {
        BIGSERIAL id PK
        BIGINT user_id FK
        BIGINT category_id FK
        DATE month "first day of month"
        NUMERIC limit_amount "12,2"
    }
    goals {
        BIGSERIAL id PK
        BIGINT user_id FK
        VARCHAR title
        NUMERIC target_amount
        NUMERIC saved_amount ">= 0"
        DATE deadline
    }
    refresh_tokens {
        BIGSERIAL id PK
        BIGINT user_id FK
        CHAR token_hash UK "HMAC-SHA-256, never raw"
        TIMESTAMPTZ expires_at
        TIMESTAMPTZ revoked_at
    }
    recurring_rules {
        BIGSERIAL id PK
        BIGINT user_id FK
        BIGINT category_id FK
        NUMERIC amount
        VARCHAR frequency "weekly | monthly"
        DATE start_date
        INT runs_count
        DATE next_run
        BOOLEAN active
    }
    receipts {
        BIGINT transaction_id PK
        BIGINT user_id FK
        VARCHAR mime_type "jpeg | png | webp (magic bytes)"
        INT size_bytes "<= 2 MB"
        BYTEA data
    }
```

GitHub, VS Code (Markdown Preview Mermaid) and <https://mermaid.live> render this diagram. Export it from mermaid.live as `er-diagram.png` for the report.

## Normalisation (3NF)

* **1NF** – every column holds one atomic value (no lists in a cell); each table has a primary key.
* **2NF** – every table has a single-column surrogate key, so there are no partial dependencies.
* **3NF** – no transitive dependencies: a transaction stores `category_id`, never the category's name, emoji or colour, so renaming a category updates it everywhere. Spent amounts and balances are **computed** with `SUM()`, never stored, so they can't drift out of sync.
* `transactions.type` intentionally duplicates `categories.type`. The service layer enforces that they match (`CATEGORY_TYPE_MISMATCH`). Keeping it lets the hot aggregate queries skip a join.

## Key design decisions

| Decision | Why |
|---|---|
| `NUMERIC(12,2)` for money | Exact decimal arithmetic; FLOAT would give errors like 0.1 + 0.2 = 0.30000000000000004 |
| `ON DELETE CASCADE` from `users` | Deleting an account removes all personal data (GDPR-style "right to erasure") |
| `transactions.category_id … ON DELETE NO ACTION` | Same protection as RESTRICT (a category in use can't be deleted → API 409), but checked at the end of the statement, so the user → categories + transactions cascade still works. With RESTRICT, deleting a user would fail. |
| `UNIQUE (user_id, category_id, month)` on budgets | One budget per category per month; enables `INSERT … ON CONFLICT` upsert |
| Indexes `(user_id, occurred_on DESC)` and `(user_id, category_id)` | Match the two main access patterns: list by date, aggregate by category |
| `CHECK` constraints (amount > 0, month is the 1st, colour format…) | The database is the last line of defence even if validation is bypassed |
