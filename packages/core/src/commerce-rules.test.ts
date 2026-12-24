import { describe, expect, it } from "vitest";
import { computeCartHash } from "./cart-hash.js";
import { calculateEtaMinutes, haversineDistanceKm } from "./eta.js";
import { matchesDishQuery, stripDishSuffix } from "./query-match.js";
import {
  canCancelStatus,
  computeOrderStatus,
  type StageDurationsMs,
} from "./status.js";
import { getIstMinutesOfDay, isRestaurantOpen } from "./time.js";

function istDate(hh: number, mm: number): Date {
  // Construct 2026-12-24 HH:MM IST = HH:MM - 05:30 UTC
  const utcMs =
    Date.UTC(2026, 11, 24, 0, 0, 0) + (hh * 60 + mm - 330) * 60_000;
  return new Date(utcMs);
}

describe("open hours and injectable clock (IST)", () => {
  it("converts UTC dates to IST minutes accurately", () => {
    expect(getIstMinutesOfDay(istDate(0, 30))).toBe(30);
    expect(getIstMinutesOfDay(istDate(18, 0))).toBe(18 * 60);
    expect(getIstMinutesOfDay(istDate(23, 59))).toBe(23 * 60 + 59);
  });

  it("handles overnight hours 18:00-02:00 across midnight", () => {
    const lateNight = { is_open: true, open_hours: "18:00-02:00" };

    expect(isRestaurantOpen(lateNight, { now: istDate(17, 59) })).toEqual({
      open: false,
      reason: "OUTSIDE_HOURS",
    });
    expect(isRestaurantOpen(lateNight, { now: istDate(18, 0) })).toEqual({
      open: true,
    });
    expect(isRestaurantOpen(lateNight, { now: istDate(23, 59) })).toEqual({
      open: true,
    });
    expect(isRestaurantOpen(lateNight, { now: istDate(0, 0) })).toEqual({
      open: true,
    });
    expect(isRestaurantOpen(lateNight, { now: istDate(1, 59) })).toEqual({
      open: true,
    });
    expect(isRestaurantOpen(lateNight, { now: istDate(2, 0) })).toEqual({
      open: false,
      reason: "OUTSIDE_HOURS",
    });
    expect(isRestaurantOpen(lateNight, { now: istDate(5, 0) })).toEqual({
      open: false,
      reason: "OUTSIDE_HOURS",
    });
  });

  it("handles standard hours 10:00-23:00", () => {
    const standard = { is_open: true, open_hours: "10:00-23:00" };
    expect(isRestaurantOpen(standard, { now: istDate(9, 59) }).open).toBe(false);
    expect(isRestaurantOpen(standard, { now: istDate(10, 0) }).open).toBe(true);
    expect(isRestaurantOpen(standard, { now: istDate(22, 59) }).open).toBe(true);
    expect(isRestaurantOpen(standard, { now: istDate(23, 0) }).open).toBe(false);
  });

  it("always blocks is_open=false even when enforceOpenHours is false", () => {
    const closed = { is_open: false, open_hours: "10:00-23:00" };
    expect(
      isRestaurantOpen(closed, {
        now: istDate(12, 0),
        enforceOpenHours: false,
      }),
    ).toEqual({ open: false, reason: "PERMANENTLY_CLOSED" });

    const openOutside = { is_open: true, open_hours: "10:00-23:00" };
    expect(
      isRestaurantOpen(openOutside, {
        now: istDate(4, 0),
        enforceOpenHours: false,
      }),
    ).toEqual({ open: true });
  });
});

describe("ETA calculation", () => {
  it("computes haversine distance and ETA at 20 km/h", () => {
    const a = { lat: 12.9716, lng: 77.5946 };
    expect(haversineDistanceKm(a.lat, a.lng, a.lat, a.lng)).toBeCloseTo(0, 5);
    expect(calculateEtaMinutes(15, a, a, 20)).toBe(15);

    const b = { lat: 13.0616, lng: 77.5946 }; // ~10 km north
    const km = haversineDistanceKm(a.lat, a.lng, b.lat, b.lng);
    expect(km).toBeGreaterThan(9.9);
    expect(km).toBeLessThan(10.1);
    expect(calculateEtaMinutes(15, a, b, 20)).toBe(46); // 15 + ceil(10.01/20*60)
  });
});

describe("order status lifecycle and cancellation", () => {
  const durations: StageDurationsMs = {
    placedMs: 1000,
    acceptedMs: 2000,
    preparingMs: 3000,
    outForDeliveryMs: 4000,
  };
  const placedAt = new Date("2026-12-24T07:00:00.000Z");

  it("progresses deterministically through all stages", () => {
    const at = (ms: number) =>
      computeOrderStatus(
        { placed_at: placedAt, cancelled_at: null },
        new Date(placedAt.getTime() + ms),
        durations,
      );

    expect(at(0)).toBe("PLACED");
    expect(at(999)).toBe("PLACED");
    expect(at(1000)).toBe("ACCEPTED");
    expect(at(2999)).toBe("ACCEPTED");
    expect(at(3000)).toBe("PREPARING");
    expect(at(5999)).toBe("PREPARING");
    expect(at(6000)).toBe("OUT_FOR_DELIVERY");
    expect(at(9999)).toBe("OUT_FOR_DELIVERY");
    expect(at(10000)).toBe("DELIVERED");
    expect(
      computeOrderStatus(
        { placed_at: placedAt, cancelled_at: new Date() },
        placedAt,
        durations,
      ),
    ).toBe("CANCELLED");
  });

  it("allows cancel only in PLACED or ACCEPTED", () => {
    expect(canCancelStatus("PLACED")).toBe(true);
    expect(canCancelStatus("ACCEPTED")).toBe(true);
    expect(canCancelStatus("PREPARING")).toBe(false);
    expect(canCancelStatus("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancelStatus("DELIVERED")).toBe(false);
    expect(canCancelStatus("CANCELLED")).toBe(false);
  });
});

describe("cart hash and base-name dish matching", () => {
  it("hashes deterministically regardless of item order and detects price/qty changes", () => {
    const h1 = computeCartHash("R001", [
      { dish_id: "D0002", quantity: 1, unit_price: 200 },
      { dish_id: "D0001", quantity: 2, unit_price: 150 },
    ]);
    const h2 = computeCartHash("R001", [
      { dish_id: "D0001", quantity: 2, unit_price: 150 },
      { dish_id: "D0002", quantity: 1, unit_price: 200 },
    ]);
    const hPrice = computeCartHash("R001", [
      { dish_id: "D0001", quantity: 2, unit_price: 151 },
      { dish_id: "D0002", quantity: 1, unit_price: 200 },
    ]);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(hPrice);
  });

  it("matches dish base names ignoring (Regular)/(Large)/(Special)/(Combo) suffixes", () => {
    expect(stripDishSuffix("Paneer Biryani (Special)")).toBe("Paneer Biryani");
    expect(matchesDishQuery("Masala Dosa (Large)", "masala dosa")).toBe(true);
    expect(matchesDishQuery("Egg Fried Rice (Combo)", "fried rice")).toBe(true);
    expect(matchesDishQuery("Egg Fried Rice (Combo)", "biryani")).toBe(false);
  });
});
