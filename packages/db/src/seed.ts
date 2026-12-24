import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  DishSchema,
  RestaurantSchema,
  type Dish,
  type Restaurant,
} from "@twiggy/shared";
import type pg from "pg";
import { closePool, getPool, REPO_ROOT } from "./client.js";

const __filename = fileURLToPath(import.meta.url);

export const DATA_DIR = path.join(REPO_ROOT, "data");

export async function loadAndValidateDataset(dataDir: string = DATA_DIR): Promise<{
  restaurants: Restaurant[];
  dishes: Dish[];
}> {
  const [restaurantsRaw, dishesRaw] = await Promise.all([
    fs.readFile(path.join(dataDir, "restaurants.json"), "utf8"),
    fs.readFile(path.join(dataDir, "dishes.json"), "utf8"),
  ]);

  const restaurantsJson: unknown = JSON.parse(restaurantsRaw);
  const dishesJson: unknown = JSON.parse(dishesRaw);

  const restaurants = RestaurantSchema.array().parse(restaurantsJson);
  const dishes = DishSchema.array().parse(dishesJson);

  return { restaurants, dishes };
}

const DISH_BATCH_SIZE = 200;

export async function seedDatabase(
  pool: pg.Pool,
  dataDir: string = DATA_DIR,
): Promise<{ restaurants: number; dishes: number }> {
  const { restaurants, dishes } = await loadAndValidateDataset(dataDir);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    if (restaurants.length > 0) {
      const values: unknown[] = [];
      const placeholders: string[] = [];
      for (let i = 0; i < restaurants.length; i++) {
        const r = restaurants[i]!;
        const base = i * 11;
        placeholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11})`,
        );
        values.push(
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open,
          r.price_band,
        );
      }

      await client.query(
        `INSERT INTO restaurants (
          id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
        ) VALUES ${placeholders.join(", ")}
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          city = EXCLUDED.city,
          cuisine = EXCLUDED.cuisine,
          description = EXCLUDED.description,
          lat = EXCLUDED.lat,
          lng = EXCLUDED.lng,
          rating = EXCLUDED.rating,
          open_hours = EXCLUDED.open_hours,
          is_open = EXCLUDED.is_open,
          price_band = EXCLUDED.price_band`,
        values,
      );
    }

    for (let offset = 0; offset < dishes.length; offset += DISH_BATCH_SIZE) {
      const batch = dishes.slice(offset, offset + DISH_BATCH_SIZE);
      const values: unknown[] = [];
      const placeholders: string[] = [];
      for (let i = 0; i < batch.length; i++) {
        const d = batch[i]!;
        const base = i * 10;
        placeholders.push(
          `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10})`,
        );
        values.push(
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          d.jain_friendly,
          d.spice_level,
          d.allergens,
          d.price,
          d.prep_minutes,
          d.rating,
        );
      }

      await client.query(
        `INSERT INTO dishes (
          id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
        ) VALUES ${placeholders.join(", ")}
        ON CONFLICT (id) DO UPDATE SET
          restaurant_id = EXCLUDED.restaurant_id,
          name = EXCLUDED.name,
          veg_type = EXCLUDED.veg_type,
          jain_friendly = EXCLUDED.jain_friendly,
          spice_level = EXCLUDED.spice_level,
          allergens = EXCLUDED.allergens,
          price = EXCLUDED.price,
          prep_minutes = EXCLUDED.prep_minutes,
          rating = EXCLUDED.rating`,
        values,
      );
    }

    await client.query("COMMIT");
    return { restaurants: restaurants.length, dishes: dishes.length };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isMain) {
  seedDatabase(getPool())
    .then((counts) => {
      console.log(
        `Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`,
      );
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : "Seed failed";
      console.error("Seed error:", msg);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}
