import type {
  OrderPreviewOutput,
  PendingConfirmationStage,
  PendingConfirmationState,
} from "@twiggy/shared";
import type pg from "pg";
import type { DbQueryable } from "./commerce.js";

export interface StoredPendingConfirmation extends PendingConfirmationState {
  user_id: string;
  cart_hash: string;
}

interface PendingRow {
  user_id: string;
  confirmation_id: string;
  stage: PendingConfirmationStage;
  cart_hash: string;
  total: number;
  budget_limit: number | null;
  over_budget: boolean;
  over_budget_by: number | null;
  requires_high_value: boolean;
  preview_json: OrderPreviewOutput;
  expires_at: Date;
}

function mapPendingRow(row: PendingRow): StoredPendingConfirmation {
  return {
    user_id: row.user_id,
    confirmation_id: row.confirmation_id,
    stage: row.stage,
    cart_hash: row.cart_hash,
    total: Number(row.total),
    budget_limit:
      row.budget_limit === null ? null : Number(row.budget_limit),
    over_budget: Boolean(row.over_budget),
    over_budget_by:
      row.over_budget_by === null ? null : Number(row.over_budget_by),
    requires_high_value: Boolean(row.requires_high_value),
    preview: row.preview_json,
    expires_at: row.expires_at.toISOString(),
  };
}

export async function upsertPendingConfirmation(
  db: DbQueryable,
  input: {
    userId: string;
    confirmationId: string;
    stage: PendingConfirmationStage;
    cartHash: string;
    total: number;
    budgetLimit: number | null;
    overBudget: boolean;
    overBudgetBy: number | null;
    requiresHighValue: boolean;
    preview: OrderPreviewOutput;
    expiresAt: Date;
  },
): Promise<StoredPendingConfirmation> {
  const res = await db.query<PendingRow>(
    `INSERT INTO chat_pending_confirmations (
       user_id, confirmation_id, stage, cart_hash, total, budget_limit,
       over_budget, over_budget_by, requires_high_value, preview_json, expires_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, now())
     ON CONFLICT (user_id) DO UPDATE SET
       confirmation_id = EXCLUDED.confirmation_id,
       stage = EXCLUDED.stage,
       cart_hash = EXCLUDED.cart_hash,
       total = EXCLUDED.total,
       budget_limit = EXCLUDED.budget_limit,
       over_budget = EXCLUDED.over_budget,
       over_budget_by = EXCLUDED.over_budget_by,
       requires_high_value = EXCLUDED.requires_high_value,
       preview_json = EXCLUDED.preview_json,
       expires_at = EXCLUDED.expires_at,
       updated_at = now()
     RETURNING user_id, confirmation_id, stage, cart_hash, total, budget_limit,
               over_budget, over_budget_by, requires_high_value, preview_json, expires_at`,
    [
      input.userId,
      input.confirmationId,
      input.stage,
      input.cartHash,
      input.total,
      input.budgetLimit,
      input.overBudget,
      input.overBudgetBy,
      input.requiresHighValue,
      JSON.stringify(input.preview),
      input.expiresAt,
    ],
  );
  return mapPendingRow(res.rows[0]!);
}

/**
 * Reads an active (unexpired, unused) pending confirmation scoped to userId.
 */
export async function getActivePendingConfirmation(
  db: pg.Pool | pg.PoolClient,
  userId: string,
  now: Date = new Date(),
): Promise<StoredPendingConfirmation | null> {
  const res = await db.query<PendingRow>(
    `SELECT p.user_id, p.confirmation_id, p.stage, p.cart_hash, p.total, p.budget_limit,
            p.over_budget, p.over_budget_by, p.requires_high_value, p.preview_json, p.expires_at
     FROM chat_pending_confirmations p
     JOIN confirmations c ON c.id = p.confirmation_id AND c.user_id = p.user_id
     WHERE p.user_id = $1
       AND p.expires_at > $2
       AND c.expires_at > $2
       AND c.used_at IS NULL`,
    [userId, now],
  );
  const row = res.rows[0];
  return row ? mapPendingRow(row) : null;
}

export async function updatePendingConfirmationStage(
  db: DbQueryable,
  userId: string,
  confirmationId: string,
  stage: PendingConfirmationStage,
): Promise<StoredPendingConfirmation | null> {
  const res = await db.query<PendingRow>(
    `UPDATE chat_pending_confirmations
     SET stage = $3, updated_at = now()
     WHERE user_id = $1 AND confirmation_id = $2
     RETURNING user_id, confirmation_id, stage, cart_hash, total, budget_limit,
               over_budget, over_budget_by, requires_high_value, preview_json, expires_at`,
    [userId, confirmationId, stage],
  );
  const row = res.rows[0];
  return row ? mapPendingRow(row) : null;
}

export async function clearPendingConfirmation(
  db: DbQueryable,
  userId: string,
): Promise<void> {
  await db.query(
    `DELETE FROM chat_pending_confirmations WHERE user_id = $1`,
    [userId],
  );
}
