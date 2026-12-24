import { describe, expect, it } from "vitest";
import { loadAndValidateDataset } from "./seed.js";

const EXPECTED_CLOSED_IDS = [
  "R013",
  "R026",
  "R039",
  "R052",
  "R065",
  "R078",
  "R091",
  "R104",
  "R117",
];

describe("dataset validation (SPEC 4A)", () => {
  it("loads and validates all 120 restaurants and 3,000 dishes", async () => {
    const { restaurants, dishes } = await loadAndValidateDataset();

    expect(restaurants).toHaveLength(120);
    expect(dishes).toHaveLength(3000);

    // Exact city counts: 20 per city
    const byCity = new Map<string, number>();
    for (const r of restaurants) {
      byCity.set(r.city, (byCity.get(r.city) ?? 0) + 1);
    }
    expect(byCity.size).toBe(6);
    for (const count of byCity.values()) {
      expect(count).toBe(20);
    }

    // Closed restaurants match SPEC 4A
    const closedIds = restaurants
      .filter((r) => !r.is_open)
      .map((r) => r.id)
      .sort();
    expect(closedIds).toEqual(EXPECTED_CLOSED_IDS);

    // Midnight-crossing hours exist on R010, R020, ..., R120
    const lateNightIds = restaurants
      .filter((r) => r.open_hours === "18:00-02:00")
      .map((r) => r.id)
      .sort();
    expect(lateNightIds).toEqual([
      "R010",
      "R020",
      "R030",
      "R040",
      "R050",
      "R060",
      "R070",
      "R080",
      "R090",
      "R100",
      "R110",
      "R120",
    ]);

    // 25 dishes per restaurant and all restaurant_ids exist
    const restaurantIds = new Set(restaurants.map((r) => r.id));
    const dishesPerRestaurant = new Map<string, number>();
    let minSpice = Infinity;
    let maxSpice = -Infinity;
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let minPrep = Infinity;
    let maxPrep = -Infinity;

    for (const d of dishes) {
      expect(restaurantIds.has(d.restaurant_id)).toBe(true);
      dishesPerRestaurant.set(
        d.restaurant_id,
        (dishesPerRestaurant.get(d.restaurant_id) ?? 0) + 1,
      );
      minSpice = Math.min(minSpice, d.spice_level);
      maxSpice = Math.max(maxSpice, d.spice_level);
      minPrice = Math.min(minPrice, d.price);
      maxPrice = Math.max(maxPrice, d.price);
      minPrep = Math.min(minPrep, d.prep_minutes);
      maxPrep = Math.max(maxPrep, d.prep_minutes);
    }

    expect(dishesPerRestaurant.size).toBe(120);
    for (const count of dishesPerRestaurant.values()) {
      expect(count).toBe(25);
    }

    expect(minSpice).toBe(0);
    expect(maxSpice).toBe(5);
    expect(minPrice).toBeGreaterThanOrEqual(92);
    expect(maxPrice).toBeLessThanOrEqual(706);
    expect(minPrep).toBeGreaterThanOrEqual(10);
    expect(maxPrep).toBeLessThanOrEqual(30);
  });
});
