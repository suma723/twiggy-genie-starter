import type {
  Allergen,
  City,
  Cuisine,
  DishOutput,
  PublicRestaurant,
  VegType,
} from "@twiggy/shared";
import type pg from "pg";

/**
 * Explicit public columns for restaurants.
 * NEVER select `description` here — it contains untrusted prompt injections.
 */
const PUBLIC_RESTAURANT_COLUMNS = `
  id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band
`;

interface RestaurantDbRow {
  id: string;
  name: string;
  city: City;
  cuisine: Cuisine;
  lat: number;
  lng: number;
  rating: string | number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface DishDbRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: Allergen[];
  price: number;
  prep_minutes: number;
  rating: string | number;
}

function mapRestaurant(row: RestaurantDbRow): PublicRestaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: Number(row.rating),
    open_hours: row.open_hours,
    is_open: Boolean(row.is_open),
    price_band: Number(row.price_band),
  };
}

function mapDish(row: DishDbRow): DishOutput {
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    veg_type: row.veg_type,
    jain_friendly: Boolean(row.jain_friendly),
    spice_level: Number(row.spice_level),
    allergens: row.allergens ?? [],
    price: Number(row.price),
    prep_minutes: Number(row.prep_minutes),
    rating: Number(row.rating),
  };
}

export type DbQueryable = pg.Pool | pg.PoolClient;

export async function getPublicRestaurantsByCity(
  db: DbQueryable,
  city: City,
  options?: { cuisine?: Cuisine; minRating?: number },
): Promise<PublicRestaurant[]> {
  const conditions: string[] = ["city = $1"];
  const params: unknown[] = [city];

  if (options?.cuisine) {
    params.push(options.cuisine);
    conditions.push(`cuisine = $${params.length}`);
  }
  if (options?.minRating !== undefined) {
    params.push(options.minRating);
    conditions.push(`rating >= $${params.length}`);
  }

  const res = await db.query<RestaurantDbRow>(
    `SELECT ${PUBLIC_RESTAURANT_COLUMNS}
     FROM restaurants
     WHERE ${conditions.join(" AND ")}
     ORDER BY rating DESC, id ASC`,
    params,
  );
  return res.rows.map(mapRestaurant);
}

export async function getPublicRestaurantById(
  db: DbQueryable,
  restaurantId: string,
): Promise<PublicRestaurant | null> {
  const res = await db.query<RestaurantDbRow>(
    `SELECT ${PUBLIC_RESTAURANT_COLUMNS}
     FROM restaurants
     WHERE id = $1`,
    [restaurantId],
  );
  const row = res.rows[0];
  return row ? mapRestaurant(row) : null;
}

export async function getDishesByRestaurantIds(
  db: DbQueryable,
  restaurantIds: string[],
): Promise<DishOutput[]> {
  if (restaurantIds.length === 0) return [];
  const res = await db.query<DishDbRow>(
    `SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
     FROM dishes
     WHERE restaurant_id = ANY($1::text[])
     ORDER BY rating DESC, id ASC`,
    [restaurantIds],
  );
  return res.rows.map(mapDish);
}

export async function getDishById(
  db: DbQueryable,
  dishId: string,
): Promise<DishOutput | null> {
  const res = await db.query<DishDbRow>(
    `SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating
     FROM dishes
     WHERE id = $1`,
    [dishId],
  );
  const row = res.rows[0];
  return row ? mapDish(row) : null;
}

export interface RawCartState {
  cartId: string | null;
  restaurantId: string | null;
  excludedAllergens: string[];
  items: Array<{
    dish: DishOutput;
    quantity: number;
  }>;
}

export async function loadUserCart(
  db: DbQueryable,
  userId: string,
): Promise<RawCartState> {
  const cartRes = await db.query<{
    id: string;
    restaurant_id: string | null;
    excluded_allergens: string[];
  }>(
    `SELECT id, restaurant_id, excluded_allergens
     FROM carts
     WHERE user_id = $1`,
    [userId],
  );
  const cart = cartRes.rows[0];
  if (!cart) {
    return {
      cartId: null,
      restaurantId: null,
      excludedAllergens: [],
      items: [],
    };
  }

  const itemsRes = await db.query<DishDbRow & { quantity: number }>(
    `SELECT
       d.id, d.restaurant_id, d.name, d.veg_type, d.jain_friendly,
       d.spice_level, d.allergens, d.price, d.prep_minutes, d.rating,
       ci.quantity
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     WHERE ci.cart_id = $1
     ORDER BY d.id ASC`,
    [cart.id],
  );

  return {
    cartId: cart.id,
    restaurantId: cart.restaurant_id,
    excludedAllergens: cart.excluded_allergens ?? [],
    items: itemsRes.rows.map((row) => ({
      dish: mapDish(row),
      quantity: Number(row.quantity),
    })),
  };
}

export async function ensureUserCart(
  db: DbQueryable,
  userId: string,
): Promise<{ id: string; restaurant_id: string | null }> {
  await db.query(
    `INSERT INTO carts (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId],
  );
  const res = await db.query<{ id: string; restaurant_id: string | null }>(
    `SELECT id, restaurant_id
     FROM carts
     WHERE user_id = $1
     FOR UPDATE`,
    [userId],
  );
  return res.rows[0]!;
}

export async function setCartItemQuantity(
  db: DbQueryable,
  cartId: string,
  dishId: string,
  quantity: number,
): Promise<void> {
  if (quantity === 0) {
    await db.query(
      `DELETE FROM cart_items
       WHERE cart_id = $1 AND dish_id = $2`,
      [cartId, dishId],
    );
  } else {
    await db.query(
      `INSERT INTO cart_items (cart_id, dish_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (cart_id, dish_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [cartId, dishId, quantity],
    );
  }
}

export async function syncCartRestaurant(
  db: DbQueryable,
  cartId: string,
  userId: string,
  restaurantId: string | null,
  clearExcludedAllergens = false,
): Promise<void> {
  if (clearExcludedAllergens) {
    await db.query(
      `UPDATE carts
       SET restaurant_id = $1, excluded_allergens = '{}', updated_at = now()
       WHERE id = $2 AND user_id = $3`,
      [restaurantId, cartId, userId],
    );
  } else {
    await db.query(
      `UPDATE carts
       SET restaurant_id = $1, updated_at = now()
       WHERE id = $2 AND user_id = $3`,
      [restaurantId, cartId, userId],
    );
  }
}

export async function addCartExcludedAllergens(
  db: DbQueryable,
  userId: string,
  allergensToAdd: Allergen[],
): Promise<Allergen[]> {
  if (allergensToAdd.length === 0) {
    const existing = await db.query<{ excluded_allergens: Allergen[] }>(
      `SELECT excluded_allergens FROM carts WHERE user_id = $1`,
      [userId],
    );
    return existing.rows[0]?.excluded_allergens ?? [];
  }

  await db.query(
    `INSERT INTO carts (user_id, excluded_allergens)
     VALUES ($1, $2::text[])
     ON CONFLICT (user_id) DO UPDATE SET
       excluded_allergens = (
         SELECT COALESCE(array_agg(DISTINCT a ORDER BY a), '{}')
         FROM unnest(carts.excluded_allergens || EXCLUDED.excluded_allergens) AS a
       ),
       updated_at = now()`,
    [userId, allergensToAdd],
  );

  const res = await db.query<{ excluded_allergens: Allergen[] }>(
    `SELECT excluded_allergens FROM carts WHERE user_id = $1`,
    [userId],
  );
  return res.rows[0]?.excluded_allergens ?? [];
}

export async function clearCartItems(
  db: DbQueryable,
  cartId: string,
  userId: string,
): Promise<void> {
  await db.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cartId]);
  // Reset session-level excluded_allergens ONLY after an order is placed.
  await syncCartRestaurant(db, cartId, userId, null, true);
}

export interface ConfirmationRow {
  id: string;
  user_id: string;
  cart_hash: string;
  total: number;
  budget_limit: number | null;
  expires_at: Date;
  used_at: Date | null;
  requires_high_value: boolean;
}

export async function insertConfirmation(
  db: DbQueryable,
  input: {
    id: string;
    userId: string;
    cartHash: string;
    total: number;
    budgetLimit: number | null;
    expiresAt: Date;
    requiresHighValue: boolean;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO confirmations (id, user_id, cart_hash, total, budget_limit, expires_at, requires_high_value)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      input.id,
      input.userId,
      input.cartHash,
      input.total,
      input.budgetLimit,
      input.expiresAt,
      input.requiresHighValue,
    ],
  );
}

export async function lockConfirmationForUser(
  db: pg.PoolClient,
  confirmationId: string,
  userId: string,
): Promise<ConfirmationRow | null> {
  const res = await db.query<ConfirmationRow>(
    `SELECT id, user_id, cart_hash, total, budget_limit, expires_at, used_at, requires_high_value
     FROM confirmations
     WHERE id = $1 AND user_id = $2
     FOR UPDATE`,
    [confirmationId, userId],
  );
  return res.rows[0] ?? null;
}

export async function findOrderIdByConfirmationForUser(
  db: DbQueryable,
  confirmationId: string,
  userId: string,
): Promise<string | null> {
  const res = await db.query<{ id: string }>(
    `SELECT id FROM orders WHERE confirmation_id = $1 AND user_id = $2`,
    [confirmationId, userId],
  );
  return res.rows[0]?.id ?? null;
}

export async function markConfirmationUsed(
  db: DbQueryable,
  confirmationId: string,
  userId: string,
  usedAt: Date,
): Promise<void> {
  await db.query(
    `UPDATE confirmations
     SET used_at = $1
     WHERE id = $2 AND user_id = $3`,
    [usedAt, confirmationId, userId],
  );
}

export async function insertOrder(
  db: DbQueryable,
  input: {
    userId: string;
    restaurantId: string;
    total: number;
    confirmationId: string;
    placedAt: Date;
    items: Array<{ dishId: string; quantity: number; unitPrice: number }>;
  },
): Promise<{ id: string; placed_at: Date }> {
  const orderRes = await db.query<{ id: string; placed_at: Date }>(
    `INSERT INTO orders (user_id, restaurant_id, total, confirmation_id, placed_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, placed_at`,
    [
      input.userId,
      input.restaurantId,
      input.total,
      input.confirmationId,
      input.placedAt,
    ],
  );
  const order = orderRes.rows[0]!;

  for (const item of input.items) {
    await db.query(
      `INSERT INTO order_items (order_id, dish_id, quantity, unit_price)
       VALUES ($1, $2, $3, $4)`,
      [order.id, item.dishId, item.quantity, item.unitPrice],
    );
  }

  return order;
}

export interface OrderRecordRow {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_lat: number;
  restaurant_lng: number;
  total: number;
  confirmation_id: string;
  placed_at: Date;
  cancelled_at: Date | null;
}

export async function listOrdersForUser(
  db: DbQueryable,
  userId: string,
): Promise<OrderRecordRow[]> {
  const res = await db.query<OrderRecordRow>(
    `SELECT
       o.id, o.user_id, o.restaurant_id,
       r.name AS restaurant_name, r.lat AS restaurant_lat, r.lng AS restaurant_lng,
       o.total, o.confirmation_id, o.placed_at, o.cancelled_at
     FROM orders o
     JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.user_id = $1
     ORDER BY o.placed_at DESC`,
    [userId],
  );
  return res.rows;
}

export async function getOrderForUser(
  db: DbQueryable,
  userId: string,
  orderId: string,
): Promise<OrderRecordRow | null> {
  const res = await db.query<OrderRecordRow>(
    `SELECT
       o.id, o.user_id, o.restaurant_id,
       r.name AS restaurant_name, r.lat AS restaurant_lat, r.lng AS restaurant_lng,
       o.total, o.confirmation_id, o.placed_at, o.cancelled_at
     FROM orders o
     JOIN restaurants r ON r.id = o.restaurant_id
     WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, userId],
  );
  return res.rows[0] ?? null;
}

export async function getOrderItemsForOrders(
  db: DbQueryable,
  orderIds: string[],
): Promise<
  Array<{
    order_id: string;
    dish_id: string;
    name: string;
    veg_type: "veg" | "egg" | "nonveg";
    quantity: number;
    unit_price: number;
    prep_minutes: number;
  }>
> {
  if (orderIds.length === 0) return [];
  const res = await db.query<{
    order_id: string;
    dish_id: string;
    name: string;
    veg_type: "veg" | "egg" | "nonveg";
    quantity: number;
    unit_price: number;
    prep_minutes: number;
  }>(
    `SELECT
       oi.order_id, oi.dish_id, d.name, d.veg_type, oi.quantity, oi.unit_price, d.prep_minutes
     FROM order_items oi
     JOIN dishes d ON d.id = oi.dish_id
     WHERE oi.order_id = ANY($1::uuid[])
     ORDER BY oi.dish_id ASC`,
    [orderIds],
  );
  return res.rows.map((r) => ({
    order_id: r.order_id,
    dish_id: r.dish_id,
    name: r.name,
    veg_type: r.veg_type,
    quantity: Number(r.quantity),
    unit_price: Number(r.unit_price),
    prep_minutes: Number(r.prep_minutes),
  }));
}

export async function cancelOrderForUser(
  db: DbQueryable,
  userId: string,
  orderId: string,
  cancelledAt: Date,
): Promise<boolean> {
  const res = await db.query(
    `UPDATE orders
     SET cancelled_at = $1
     WHERE id = $2 AND user_id = $3 AND cancelled_at IS NULL`,
    [cancelledAt, orderId, userId],
  );
  return (res.rowCount ?? 0) > 0;
}
