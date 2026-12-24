import type { OrderStatus } from "@twiggy/shared";

export interface StageDurationsMs {
  placedMs: number;
  acceptedMs: number;
  preparingMs: number;
  outForDeliveryMs: number;
}

export const DEFAULT_STAGE_DURATIONS_MS: StageDurationsMs = {
  placedMs: 60_000, // 1 min
  acceptedMs: 2 * 60_000, // 2 min
  preparingMs: 8 * 60_000, // 8 min
  outForDeliveryMs: 12 * 60_000, // 12 min
};

export function computeOrderStatus(
  order: { placed_at: Date; cancelled_at: Date | null },
  now: Date,
  durations: StageDurationsMs = DEFAULT_STAGE_DURATIONS_MS,
): OrderStatus {
  if (order.cancelled_at !== null) {
    return "CANCELLED";
  }

  const elapsedMs = Math.max(0, now.getTime() - order.placed_at.getTime());

  const acceptedAt = durations.placedMs;
  const preparingAt = acceptedAt + durations.acceptedMs;
  const outAt = preparingAt + durations.preparingMs;
  const deliveredAt = outAt + durations.outForDeliveryMs;

  if (elapsedMs < acceptedAt) return "PLACED";
  if (elapsedMs < preparingAt) return "ACCEPTED";
  if (elapsedMs < outAt) return "PREPARING";
  if (elapsedMs < deliveredAt) return "OUT_FOR_DELIVERY";
  return "DELIVERED";
}

export function canCancelStatus(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}
