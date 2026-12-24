ALTER TABLE confirmations
  ADD COLUMN IF NOT EXISTS budget_limit integer CHECK (budget_limit IS NULL OR budget_limit > 0);
