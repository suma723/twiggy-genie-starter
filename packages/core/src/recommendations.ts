import type { OrderOutput } from "@twiggy/shared";

export const USUAL_LOOKBACK_DAYS = 365;
export const USUAL_MIN_ORDERS = 2;
export const USUAL_HALF_LIFE_DAYS = 90;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface RankedUsualCandidate {
  dish_id: string;
  order_count: number;
  score: number;
  last_ordered_at: string;
  last_unit_price: number;
}

export interface UsualDishRecommendation {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  price: number;
  last_price: number;
  price_changed: boolean;
  price_diff: number;
  eta_minutes: number;
  order_count: number;
  score: number;
  last_ordered_at: string;
  reason: string;
  prompt: string;
}

/**
 * Ranks dishes from DELIVERED orders within the last 12 months (365 days).
 * Each dish qualifies after at least 2 delivered orders.
 * Each order is weighted by 0.5^(ageInDays / 90) so recent habits weigh more.
 */
export function rankUsualCandidates(
  orders: readonly OrderOutput[],
  now: Date,
  options: {
    lookbackDays?: number;
    minOrders?: number;
    halfLifeDays?: number;
  } = {},
): RankedUsualCandidate[] {
  const lookbackDays = options.lookbackDays ?? USUAL_LOOKBACK_DAYS;
  const minOrders = options.minOrders ?? USUAL_MIN_ORDERS;
  const halfLifeDays = options.halfLifeDays ?? USUAL_HALF_LIFE_DAYS;

  const stats = new Map<
    string,
    {
      order_count: number;
      score: number;
      last_ordered_ms: number;
      last_ordered_at: string;
      last_unit_price: number;
    }
  >();

  for (const order of orders) {
    if (order.status !== "DELIVERED") continue;
    const placedMs = new Date(order.placed_at).getTime();
    if (!Number.isFinite(placedMs)) continue;

    const ageDays = Math.max(0, (now.getTime() - placedMs) / MS_PER_DAY);
    if (ageDays > lookbackDays) continue;

    const weight = 0.5 ** (ageDays / halfLifeDays);

    // Count each dish at most once per order.
    const seenInOrder = new Set<string>();
    for (const item of order.items) {
      if (seenInOrder.has(item.dish_id)) continue;
      seenInOrder.add(item.dish_id);

      const prev = stats.get(item.dish_id);
      if (!prev) {
        stats.set(item.dish_id, {
          order_count: 1,
          score: weight,
          last_ordered_ms: placedMs,
          last_ordered_at: order.placed_at,
          last_unit_price: item.unit_price,
        });
      } else {
        prev.order_count += 1;
        prev.score += weight;
        if (placedMs >= prev.last_ordered_ms) {
          prev.last_ordered_ms = placedMs;
          prev.last_ordered_at = order.placed_at;
          prev.last_unit_price = item.unit_price;
        }
      }
    }
  }

  const ranked: RankedUsualCandidate[] = [];
  for (const [dish_id, entry] of stats.entries()) {
    if (entry.order_count < minOrders) continue;
    ranked.push({
      dish_id,
      order_count: entry.order_count,
      score: Math.round(entry.score * 1000) / 1000,
      last_ordered_at: entry.last_ordered_at,
      last_unit_price: entry.last_unit_price,
    });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.order_count !== a.order_count) return b.order_count - a.order_count;
    return (
      new Date(b.last_ordered_at).getTime() -
      new Date(a.last_ordered_at).getTime()
    );
  });

  return ranked;
}
