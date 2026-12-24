import crypto from "node:crypto";
import {
  cancelOrderForUser,
  clearCartItems,
  ensureUserCart,
  findOrderIdByConfirmationForUser,
  getDishById,
  getDishesByRestaurantIds,
  getOrderForUser,
  getOrderItemsForOrders,
  getProfile,
  getPublicRestaurantById,
  getPublicRestaurantsByCity,
  insertConfirmation,
  insertOrder,
  listOrdersForUser,
  loadUserCart,
  lockConfirmationForUser,
  markConfirmationUsed,
  setCartItemQuantity,
  syncCartRestaurant,
} from "@twiggy/db";
import type {
  AddToCartRequest,
  CartItemOutput,
  CartOutput,
  DishWithEta,
  OrderOutput,
  OrderPreviewOutput,
  PlaceOrderRequest,
  Profile,
  PublicRestaurant,
  SearchQuery,
  TrackOrderOutput,
} from "@twiggy/shared";
import type pg from "pg";
import { computeCartHash } from "./cart-hash.js";
import { CommerceError } from "./errors.js";
import { calculateEtaMinutes, resolveTravelSpeedKmh } from "./eta.js";
import { matchesDishQuery, normalizeSearchText } from "./query-match.js";
import {
  canCancelStatus,
  computeOrderStatus,
  DEFAULT_STAGE_DURATIONS_MS,
  type StageDurationsMs,
} from "./status.js";
import { isRestaurantOpen, resolveEnforceOpenHours } from "./time.js";

export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
export const HIGH_VALUE_THRESHOLD = 2000;

export interface CommerceServiceOptions {
  now?: () => Date;
  enforceOpenHours?: boolean;
  travelSpeedKmh?: number;
  stageDurationsMs?: StageDurationsMs;
  confirmationTtlMs?: number;
}

export interface SearchRestaurantResult {
  restaurant: PublicRestaurant;
  eta_minutes: number;
  matching_dishes: DishWithEta[];
}

export interface MenuResult {
  restaurant: PublicRestaurant;
  is_open_now: boolean;
  closed_reason: "PERMANENTLY_CLOSED" | "OUTSIDE_HOURS" | null;
  dishes: DishWithEta[];
}

function buildCartOutput(
  restaurant: PublicRestaurant | null,
  rawItems: Array<{ dish: { id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number }; quantity: number }>,
  excludedAllergens: string[],
  profile: Profile,
  travelSpeedKmh: number,
): CartOutput {
  const items: CartItemOutput[] = rawItems.map(({ dish, quantity }) => ({
    dish_id: dish.id,
    name: dish.name,
    veg_type: dish.veg_type,
    jain_friendly: dish.jain_friendly,
    spice_level: dish.spice_level,
    allergens: dish.allergens,
    unit_price: dish.price,
    quantity,
    line_total: dish.price * quantity,
    prep_minutes: dish.prep_minutes,
  }));

  const total = items.reduce((sum, item) => sum + item.line_total, 0);
  let etaMinutes: number | null = null;
  if (restaurant && items.length > 0) {
    const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
    etaMinutes = calculateEtaMinutes(
      maxPrep,
      { lat: restaurant.lat, lng: restaurant.lng },
      { lat: profile.lat, lng: profile.lng },
      travelSpeedKmh,
    );
  }

  return {
    restaurant,
    items,
    total,
    eta_minutes: etaMinutes,
    excluded_allergens: excludedAllergens,
  };
}

export function createCommerceService(
  pool: pg.Pool,
  options: CommerceServiceOptions = {},
) {
  const getNow = () => (options.now ? options.now() : new Date());
  const getEnforceOpenHours = () =>
    resolveEnforceOpenHours(options.enforceOpenHours);
  const getTravelSpeedKmh = () =>
    resolveTravelSpeedKmh(options.travelSpeedKmh);
  const stageDurations = options.stageDurationsMs ?? DEFAULT_STAGE_DURATIONS_MS;
  const confirmationTtlMs = options.confirmationTtlMs ?? CONFIRMATION_TTL_MS;

  async function requireProfile(
    db: pg.Pool | pg.PoolClient,
    userId: string,
  ): Promise<Profile> {
    const profile = await getProfile(db as pg.Pool, userId);
    if (!profile) {
      throw new CommerceError("NOT_FOUND", "User profile not found.", 404);
    }
    return profile;
  }

  function assertOpen(
    restaurant: PublicRestaurant,
    now: Date,
  ): void {
    const check = isRestaurantOpen(restaurant, {
      now,
      enforceOpenHours: getEnforceOpenHours(),
    });
    if (!check.open) {
      const msg =
        check.reason === "PERMANENTLY_CLOSED"
          ? `Restaurant ${restaurant.id} (${restaurant.name}) is closed and not accepting orders.`
          : `Restaurant ${restaurant.id} (${restaurant.name}) is outside its opening hours (${restaurant.open_hours} IST).`;
      throw new CommerceError("RESTAURANT_CLOSED", msg, 409, {
        restaurant_id: restaurant.id,
        reason: check.reason,
        open_hours: restaurant.open_hours,
      });
    }
  }

  function assertProfileCity(
    restaurant: PublicRestaurant,
    profile: Profile,
  ): void {
    if (restaurant.city !== profile.city) {
      throw new CommerceError(
        "WRONG_CITY",
        `Restaurant ${restaurant.id} is in ${restaurant.city}, outside your profile city (${profile.city}).`,
        403,
        { restaurant_city: restaurant.city, profile_city: profile.city },
      );
    }
  }

  return {
    /**
     * Searches open restaurants strictly within the authenticated user's profile city.
     * Restaurant free-text `description` is never queried or returned.
     */
    async searchRestaurants(
      userId: string,
      filters: SearchQuery = {},
    ): Promise<SearchRestaurantResult[]> {
      const profile = await requireProfile(pool, userId);
      const now = getNow();
      const speed = getTravelSpeedKmh();
      const enforceHours = getEnforceOpenHours();

      const cityRestaurants = await getPublicRestaurantsByCity(
        pool,
        profile.city,
        {
          cuisine: filters.cuisine,
          minRating: filters.min_rating,
        },
      );

      const openRestaurants = cityRestaurants.filter(
        (r) =>
          isRestaurantOpen(r, { now, enforceOpenHours: enforceHours }).open,
      );

      if (openRestaurants.length === 0) return [];

      const dishes = await getDishesByRestaurantIds(
        pool,
        openRestaurants.map((r) => r.id),
      );
      const dishesByRestaurant = new Map<string, DishWithEta[]>();
      const restaurantById = new Map(openRestaurants.map((r) => [r.id, r]));

      for (const dish of dishes) {
        const restaurant = restaurantById.get(dish.restaurant_id);
        if (!restaurant) continue;

        const etaMinutes = calculateEtaMinutes(
          dish.prep_minutes,
          { lat: restaurant.lat, lng: restaurant.lng },
          { lat: profile.lat, lng: profile.lng },
          speed,
        );

        if (filters.veg === true && dish.veg_type !== "veg") continue;
        if (filters.max_price !== undefined && dish.price > filters.max_price) {
          continue;
        }
        if (filters.max_eta !== undefined && etaMinutes > filters.max_eta) {
          continue;
        }
        if (
          filters.spice_level !== undefined &&
          dish.spice_level !== filters.spice_level
        ) {
          continue;
        }
        if (
          filters.min_spice !== undefined &&
          dish.spice_level < filters.min_spice
        ) {
          continue;
        }
        if (
          filters.max_spice !== undefined &&
          dish.spice_level > filters.max_spice
        ) {
          continue;
        }

        const list = dishesByRestaurant.get(dish.restaurant_id) ?? [];
        list.push({ ...dish, eta_minutes: etaMinutes });
        dishesByRestaurant.set(dish.restaurant_id, list);
      }

      const q = filters.query ? normalizeSearchText(filters.query) : "";
      const hasDishLevelFilter =
        q.length > 0 ||
        filters.veg === true ||
        filters.max_price !== undefined ||
        filters.max_eta !== undefined ||
        filters.spice_level !== undefined ||
        filters.min_spice !== undefined ||
        filters.max_spice !== undefined;

      const results: SearchRestaurantResult[] = [];
      for (const restaurant of openRestaurants) {
        const restaurantNameMatch =
          q.length > 0 &&
          normalizeSearchText(restaurant.name).includes(q);
        const availableDishes = dishesByRestaurant.get(restaurant.id) ?? [];

        const matchedDishes =
          q.length === 0 || restaurantNameMatch
            ? availableDishes
            : availableDishes.filter((d) => matchesDishQuery(d.name, q));

        if (hasDishLevelFilter && matchedDishes.length === 0) {
          continue;
        }

        const bestEta =
          matchedDishes.length > 0
            ? Math.min(...matchedDishes.map((d) => d.eta_minutes))
            : calculateEtaMinutes(
                15,
                { lat: restaurant.lat, lng: restaurant.lng },
                { lat: profile.lat, lng: profile.lng },
                speed,
              );

        results.push({
          restaurant,
          eta_minutes: bestEta,
          matching_dishes: matchedDishes,
        });
      }

      return results;
    },

    /**
     * Returns menu dishes for a restaurant in the user's profile city.
     * Never returns restaurant `description`.
     */
    async getMenu(userId: string, restaurantId: string): Promise<MenuResult> {
      const profile = await requireProfile(pool, userId);
      const restaurant = await getPublicRestaurantById(pool, restaurantId);
      if (!restaurant) {
        throw new CommerceError(
          "NOT_FOUND",
          `Restaurant "${restaurantId}" was not found.`,
          404,
        );
      }

      assertProfileCity(restaurant, profile);

      const now = getNow();
      const openCheck = isRestaurantOpen(restaurant, {
        now,
        enforceOpenHours: getEnforceOpenHours(),
      });
      const speed = getTravelSpeedKmh();
      const dishes = await getDishesByRestaurantIds(pool, [restaurant.id]);

      return {
        restaurant,
        is_open_now: openCheck.open,
        closed_reason: openCheck.reason ?? null,
        dishes: dishes.map((dish) => ({
          ...dish,
          eta_minutes: calculateEtaMinutes(
            dish.prep_minutes,
            { lat: restaurant.lat, lng: restaurant.lng },
            { lat: profile.lat, lng: profile.lng },
            speed,
          ),
        })),
      };
    },

    async getCart(userId: string): Promise<CartOutput> {
      const profile = await requireProfile(pool, userId);
      const raw = await loadUserCart(pool, userId);
      const restaurant = raw.restaurantId
        ? await getPublicRestaurantById(pool, raw.restaurantId)
        : null;
      return buildCartOutput(
        restaurant,
        raw.items,
        raw.excludedAllergens,
        profile,
        getTravelSpeedKmh(),
      );
    },

    /**
     * Sets the dish quantity in the user's cart (does NOT increment).
     * Quantity must be an integer 0..50; 0 removes the dish.
     */
    async addToCart(
      userId: string,
      input: AddToCartRequest,
    ): Promise<CartOutput> {
      const profile = await requireProfile(pool, userId);
      const now = getNow();
      const speed = getTravelSpeedKmh();

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const dish = await getDishById(client, input.dish_id);
        if (!dish) {
          throw new CommerceError(
            "NOT_FOUND",
            `Dish "${input.dish_id}" was not found.`,
            404,
          );
        }

        const restaurant = await getPublicRestaurantById(
          client,
          dish.restaurant_id,
        );
        if (!restaurant) {
          throw new CommerceError(
            "NOT_FOUND",
            `Restaurant "${dish.restaurant_id}" was not found.`,
            404,
          );
        }

        assertProfileCity(restaurant, profile);

        const cart = await ensureUserCart(client, userId);

        if (input.quantity > 0) {
          assertOpen(restaurant, now);

          if (
            cart.restaurant_id !== null &&
            cart.restaurant_id !== restaurant.id
          ) {
            throw new CommerceError(
              "CART_DIFFERENT_RESTAURANT",
              `Your cart already has items from ${cart.restaurant_id}. Clear it before adding from ${restaurant.id}.`,
              409,
              {
                current_restaurant_id: cart.restaurant_id,
                requested_restaurant_id: restaurant.id,
              },
            );
          }

          await setCartItemQuantity(client, cart.id, dish.id, input.quantity);
          if (cart.restaurant_id !== restaurant.id) {
            await syncCartRestaurant(client, cart.id, userId, restaurant.id);
          }
        } else {
          await setCartItemQuantity(client, cart.id, dish.id, 0);
        }

        const updatedRaw = await loadUserCart(client, userId);
        let activeRestaurant: PublicRestaurant | null = null;
        if (updatedRaw.items.length === 0) {
          await syncCartRestaurant(client, cart.id, userId, null, true);
        } else {
          activeRestaurant = restaurant;
        }

        await client.query("COMMIT");

        return buildCartOutput(
          activeRestaurant,
          updatedRaw.items,
          updatedRaw.items.length === 0 ? [] : updatedRaw.excludedAllergens,
          profile,
          speed,
        );
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },

    /**
     * Generates a 5-minute confirmation ID bound to user, cart contents, and total.
     */
    async previewOrder(userId: string): Promise<OrderPreviewOutput> {
      const profile = await requireProfile(pool, userId);
      const now = getNow();
      const raw = await loadUserCart(pool, userId);

      if (!raw.restaurantId || raw.items.length === 0) {
        throw new CommerceError(
          "CART_EMPTY",
          "Your cart is empty. Add items before previewing an order.",
          400,
        );
      }

      const restaurant = await getPublicRestaurantById(pool, raw.restaurantId);
      if (!restaurant) {
        throw new CommerceError("NOT_FOUND", "Restaurant not found.", 404);
      }

      assertProfileCity(restaurant, profile);
      assertOpen(restaurant, now);

      const cartOutput = buildCartOutput(
        restaurant,
        raw.items,
        raw.excludedAllergens,
        profile,
        getTravelSpeedKmh(),
      );

      const cartHash = computeCartHash(
        restaurant.id,
        cartOutput.items.map((item) => ({
          dish_id: item.dish_id,
          quantity: item.quantity,
          unit_price: item.unit_price,
        })),
      );

      const confirmationId = `cnf_${crypto.randomBytes(18).toString("base64url")}`;
      const expiresAt = new Date(now.getTime() + confirmationTtlMs);
      const requiresHighValue = cartOutput.total > HIGH_VALUE_THRESHOLD;

      await insertConfirmation(pool, {
        id: confirmationId,
        userId,
        cartHash,
        total: cartOutput.total,
        expiresAt,
        requiresHighValue,
      });

      return {
        confirmation_id: confirmationId,
        expires_at: expiresAt.toISOString(),
        restaurant,
        items: cartOutput.items,
        total: cartOutput.total,
        eta_minutes: cartOutput.eta_minutes ?? 0,
        requires_high_value_confirmation: requiresHighValue,
      };
    },

    /**
     * Atomically consumes a confirmation ID and creates an order.
     * Shared by REST POST /api/orders and MCP place_order (Module 5).
     */
    async placeOrder(
      userId: string,
      input: PlaceOrderRequest,
    ): Promise<OrderOutput> {
      const profile = await requireProfile(pool, userId);
      const now = getNow();
      const speed = getTravelSpeedKmh();

      const client = await pool.connect();
      try {
        await client.query("BEGIN");

        const confirmation = await lockConfirmationForUser(
          client,
          input.confirmation_id,
          userId,
        );
        if (!confirmation) {
          throw new CommerceError(
            "CONFIRMATION_INVALID",
            "Confirmation ID is invalid or does not belong to this user.",
            404,
          );
        }

        if (confirmation.used_at !== null) {
          const existingOrderId = await findOrderIdByConfirmationForUser(
            client,
            confirmation.id,
            userId,
          );
          throw new CommerceError(
            "CONFIRMATION_ALREADY_USED",
            "This confirmation ID has already been used.",
            409,
            existingOrderId ? { existing_order_id: existingOrderId } : undefined,
          );
        }

        if (confirmation.expires_at.getTime() <= now.getTime()) {
          throw new CommerceError(
            "CONFIRMATION_EXPIRED",
            "Confirmation ID has expired. Call preview_order again.",
            409,
          );
        }

        const rawCart = await loadUserCart(client, userId);
        if (!rawCart.cartId || !rawCart.restaurantId || rawCart.items.length === 0) {
          throw new CommerceError(
            "CART_CHANGED",
            "Your cart changed since preview. Call preview_order again.",
            409,
          );
        }

        const restaurant = await getPublicRestaurantById(
          client,
          rawCart.restaurantId,
        );
        if (!restaurant) {
          throw new CommerceError("NOT_FOUND", "Restaurant not found.", 404);
        }

        assertProfileCity(restaurant, profile);
        assertOpen(restaurant, now);

        const items = rawCart.items.map(({ dish, quantity }) => ({
          dish_id: dish.id,
          name: dish.name,
          quantity,
          unit_price: dish.price,
          line_total: dish.price * quantity,
          prep_minutes: dish.prep_minutes,
        }));
        const total = items.reduce((sum, i) => sum + i.line_total, 0);
        const currentHash = computeCartHash(
          restaurant.id,
          items.map((i) => ({
            dish_id: i.dish_id,
            quantity: i.quantity,
            unit_price: i.unit_price,
          })),
        );

        if (
          currentHash !== confirmation.cart_hash ||
          total !== Number(confirmation.total)
        ) {
          throw new CommerceError(
            "CART_CHANGED",
            "Your cart or dish prices changed since preview. Call preview_order again.",
            409,
          );
        }

        if (
          (total > HIGH_VALUE_THRESHOLD || confirmation.requires_high_value) &&
          input.confirm_high_value !== true
        ) {
          throw new CommerceError(
            "HIGH_VALUE_CONFIRMATION_REQUIRED",
            `Orders above ₹${HIGH_VALUE_THRESHOLD} require confirm_high_value: true.`,
            409,
            { total, threshold: HIGH_VALUE_THRESHOLD },
          );
        }

        await markConfirmationUsed(client, confirmation.id, userId, now);
        const orderRow = await insertOrder(client, {
          userId,
          restaurantId: restaurant.id,
          total,
          confirmationId: confirmation.id,
          placedAt: now,
          items: items.map((i) => ({
            dishId: i.dish_id,
            quantity: i.quantity,
            unitPrice: i.unit_price,
          })),
        });
        await clearCartItems(client, rawCart.cartId, userId);

        await client.query("COMMIT");

        const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
        const etaMinutes = calculateEtaMinutes(
          maxPrep,
          { lat: restaurant.lat, lng: restaurant.lng },
          { lat: profile.lat, lng: profile.lng },
          speed,
        );

        return {
          order_id: orderRow.id,
          restaurant_id: restaurant.id,
          restaurant_name: restaurant.name,
          status: computeOrderStatus(
            { placed_at: orderRow.placed_at, cancelled_at: null },
            now,
            stageDurations,
          ),
          total,
          placed_at: orderRow.placed_at.toISOString(),
          cancelled_at: null,
          confirmation_id: confirmation.id,
          eta_minutes: etaMinutes,
          items: items.map((i) => ({
            dish_id: i.dish_id,
            name: i.name,
            quantity: i.quantity,
            unit_price: i.unit_price,
            line_total: i.line_total,
          })),
        };
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },

    async listOrders(userId: string): Promise<OrderOutput[]> {
      const profile = await requireProfile(pool, userId);
      const now = getNow();
      const speed = getTravelSpeedKmh();
      const orders = await listOrdersForUser(pool, userId);
      if (orders.length === 0) return [];

      const items = await getOrderItemsForOrders(
        pool,
        orders.map((o) => o.id),
      );
      const itemsByOrder = new Map<string, typeof items>();
      for (const item of items) {
        const list = itemsByOrder.get(item.order_id) ?? [];
        list.push(item);
        itemsByOrder.set(item.order_id, list);
      }

      return orders.map((order) => {
        const orderItems = itemsByOrder.get(order.id) ?? [];
        const maxPrep =
          orderItems.length > 0
            ? Math.max(...orderItems.map((i) => i.prep_minutes))
            : 15;
        return {
          order_id: order.id,
          restaurant_id: order.restaurant_id,
          restaurant_name: order.restaurant_name,
          status: computeOrderStatus(
            { placed_at: order.placed_at, cancelled_at: order.cancelled_at },
            now,
            stageDurations,
          ),
          total: Number(order.total),
          placed_at: order.placed_at.toISOString(),
          cancelled_at: order.cancelled_at
            ? order.cancelled_at.toISOString()
            : null,
          confirmation_id: order.confirmation_id,
          eta_minutes: calculateEtaMinutes(
            maxPrep,
            { lat: Number(order.restaurant_lat), lng: Number(order.restaurant_lng) },
            { lat: profile.lat, lng: profile.lng },
            speed,
          ),
          items: orderItems.map((i) => ({
            dish_id: i.dish_id,
            name: i.name,
            quantity: i.quantity,
            unit_price: i.unit_price,
            line_total: i.unit_price * i.quantity,
          })),
        };
      });
    },

    async trackOrder(
      userId: string,
      orderId: string,
    ): Promise<TrackOrderOutput> {
      const profile = await requireProfile(pool, userId);
      const order = await getOrderForUser(pool, userId, orderId);
      if (!order) {
        throw new CommerceError("NOT_FOUND", "Order not found.", 404);
      }

      const items = await getOrderItemsForOrders(pool, [order.id]);
      const maxPrep =
        items.length > 0
          ? Math.max(...items.map((i) => i.prep_minutes))
          : 15;
      const etaMinutes = calculateEtaMinutes(
        maxPrep,
        { lat: Number(order.restaurant_lat), lng: Number(order.restaurant_lng) },
        { lat: profile.lat, lng: profile.lng },
        getTravelSpeedKmh(),
      );

      const now = getNow();
      const status = computeOrderStatus(
        { placed_at: order.placed_at, cancelled_at: order.cancelled_at },
        now,
        stageDurations,
      );
      const elapsedMinutes = Math.max(
        0,
        Math.floor((now.getTime() - order.placed_at.getTime()) / 60_000),
      );
      const remainingMinutes =
        status === "DELIVERED" || status === "CANCELLED"
          ? 0
          : Math.max(0, etaMinutes - elapsedMinutes);

      return {
        order_id: order.id,
        restaurant_id: order.restaurant_id,
        restaurant_name: order.restaurant_name,
        status,
        total: Number(order.total),
        placed_at: order.placed_at.toISOString(),
        cancelled_at: order.cancelled_at
          ? order.cancelled_at.toISOString()
          : null,
        eta_minutes: etaMinutes,
        remaining_minutes: remainingMinutes,
        can_cancel: canCancelStatus(status),
      };
    },

    async cancelOrder(
      userId: string,
      orderId: string,
    ): Promise<{ order_id: string; status: "CANCELLED"; cancelled_at: string }> {
      const order = await getOrderForUser(pool, userId, orderId);
      if (!order) {
        throw new CommerceError("NOT_FOUND", "Order not found.", 404);
      }

      const now = getNow();
      const currentStatus = computeOrderStatus(
        { placed_at: order.placed_at, cancelled_at: order.cancelled_at },
        now,
        stageDurations,
      );

      if (!canCancelStatus(currentStatus)) {
        throw new CommerceError(
          "ORDER_CANNOT_CANCEL",
          `Order cannot be cancelled while in status ${currentStatus}.`,
          409,
          { status: currentStatus },
        );
      }

      const updated = await cancelOrderForUser(pool, userId, orderId, now);
      if (!updated) {
        throw new CommerceError(
          "ORDER_CANNOT_CANCEL",
          "Order has already been cancelled.",
          409,
          { status: "CANCELLED" },
        );
      }

      return {
        order_id: order.id,
        status: "CANCELLED",
        cancelled_at: now.toISOString(),
      };
    },
  };
}

export type CommerceService = ReturnType<typeof createCommerceService>;
