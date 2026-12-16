-- 005: Index for the Reports page analytics.
-- Old migrations are never edited; this file only adds.
--
-- Every analytics query filters by user and a date range and skips debt / savings transfers.
-- This partial covering index lets those scans read only the needed columns (index-only
-- where the visibility map allows) instead of the whole heap row.
CREATE INDEX IF NOT EXISTS idx_tx_analytics
  ON transactions (user_id, occurred_on)
  INCLUDE (type, amount, category_id, method, recurring_id)
  WHERE NOT is_transfer;
