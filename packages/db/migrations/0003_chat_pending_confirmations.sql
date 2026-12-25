CREATE TABLE IF NOT EXISTS chat_pending_confirmations (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  confirmation_id text NOT NULL REFERENCES confirmations(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('AWAITING_PREVIEW_CONFIRM', 'AWAITING_EXTRA_CONFIRM')),
  cart_hash text NOT NULL,
  total integer NOT NULL CHECK (total >= 0),
  budget_limit integer CHECK (budget_limit IS NULL OR budget_limit > 0),
  over_budget boolean NOT NULL DEFAULT false,
  over_budget_by integer CHECK (over_budget_by IS NULL OR over_budget_by > 0),
  requires_high_value boolean NOT NULL DEFAULT false,
  preview_json jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_chat_pending_confirmations_expires_at
  ON chat_pending_confirmations (expires_at);
