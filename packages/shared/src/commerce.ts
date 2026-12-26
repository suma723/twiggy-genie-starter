import { z } from "zod";
import {
  NormalizedAllergenListSchema,
  PositiveBudgetSchema,
} from "./auth.js";
import { CitySchema, CuisineSchema, VegTypeSchema } from "./dataset.js";

export const OrderStatusSchema = z.enum([
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const CommerceErrorCodeSchema = z.enum([
  "NOT_FOUND",
  "WRONG_CITY",
  "RESTAURANT_CLOSED",
  "ALLERGEN_BLOCKED",
  "DIET_BLOCKED",
  "OVER_BUDGET",
  "CART_EMPTY",
  "CART_DIFFERENT_RESTAURANT",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_EXPIRED",
  "CONFIRMATION_ALREADY_USED",
  "CART_CHANGED",
  "HIGH_VALUE_CONFIRMATION_REQUIRED",
  "ORDER_CANNOT_CANCEL",
]);
export type CommerceErrorCode = z.infer<typeof CommerceErrorCodeSchema>;

/**
 * Public restaurant fields exposed to REST, MCP, and LLM callers.
 * Intentionally excludes untrusted free-text `description`.
 */
export const PublicRestaurantSchema = z.object({
  id: z.string(),
  name: z.string(),
  city: CitySchema,
  cuisine: CuisineSchema,
  lat: z.number(),
  lng: z.number(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});
export type PublicRestaurant = z.infer<typeof PublicRestaurantSchema>;

export const DishOutputSchema = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number(),
});
export type DishOutput = z.infer<typeof DishOutputSchema>;

export const DishWithEtaSchema = DishOutputSchema.extend({
  eta_minutes: z.number().int().positive(),
});
export type DishWithEta = z.infer<typeof DishWithEtaSchema>;

export const SearchQuerySchema = z.object({
  query: z.string().trim().max(120).optional(),
  cuisine: CuisineSchema.optional(),
  veg: z.boolean().optional(),
  max_price: z.number().finite().positive().int().optional(),
  min_rating: z.number().finite().min(0).max(5).optional(),
  max_eta: z.number().finite().positive().int().optional(),
  spice_level: z.number().finite().int().min(0).max(5).optional(),
  min_spice: z.number().finite().int().min(0).max(5).optional(),
  max_spice: z.number().finite().int().min(0).max(5).optional(),
  /**
   * Additional allergen restrictions stated in chat.
   * Saved additively to the user's cart; unknown allergens are rejected with 400.
   */
  exclude_allergens: NormalizedAllergenListSchema.optional(),
});
export type SearchQuery = z.infer<typeof SearchQuerySchema>;

export const MenuQuerySchema = z.object({
  exclude_allergens: NormalizedAllergenListSchema.optional(),
});
export type MenuQuery = z.infer<typeof MenuQuerySchema>;

/**
 * Sets the dish quantity in the user's active cart (does NOT increment).
 * Quantity 0 removes the dish from the cart.
 */
export const QuantitySchema = z
  .number({
    error: "Quantity must be a whole number between 0 and 50.",
  })
  .int("Quantity must be a whole number between 0 and 50.")
  .min(0, "Quantity must be between 0 and 50.")
  .max(50, "Quantity cannot exceed 50.");

export const AddToCartRequestSchema = z.object({
  dish_id: z.string().trim().min(1, "dish_id is required."),
  /**
   * Sets the dish quantity (0 removes it). Does NOT add to the existing count.
   */
  quantity: QuantitySchema,
  /**
   * Additional allergen restrictions stated in chat.
   * Saved additively to the user's cart; cannot remove existing restrictions.
   */
  exclude_allergens: NormalizedAllergenListSchema.optional(),
});
export type AddToCartRequest = z.infer<typeof AddToCartRequestSchema>;

export const PreviewOrderRequestSchema = z.object({
  /**
   * Optional request-level budget override (whole rupees > 0).
   * Stored on the confirmation record and enforced at place_order.
   */
  budget: PositiveBudgetSchema.optional(),
});
export type PreviewOrderRequest = z.infer<typeof PreviewOrderRequestSchema>;

export const PlaceOrderRequestSchema = z.object({
  confirmation_id: z.string().trim().min(1, "confirmation_id is required."),
  confirm_high_value: z.boolean().optional().default(false),
  confirm_over_budget: z.boolean().optional().default(false),
});
export type PlaceOrderRequest = z.infer<typeof PlaceOrderRequestSchema>;

export interface CartItemOutput {
  dish_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
}

export interface CartOutput {
  restaurant: PublicRestaurant | null;
  items: CartItemOutput[];
  total: number;
  eta_minutes: number | null;
  excluded_allergens: string[];
}

export interface OrderPreviewOutput {
  confirmation_id: string;
  expires_at: string;
  restaurant: PublicRestaurant;
  items: CartItemOutput[];
  total: number;
  eta_minutes: number;
  budget_limit: number | null;
  over_budget: boolean;
  over_budget_by: number | null;
  requires_high_value_confirmation: boolean;
}

export interface OrderItemOutput {
  dish_id: string;
  name: string;
  veg_type?: "veg" | "egg" | "nonveg";
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface OrderOutput {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total: number;
  placed_at: string;
  cancelled_at: string | null;
  confirmation_id: string;
  eta_minutes: number;
  items: OrderItemOutput[];
}

export interface TrackOrderOutput {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total: number;
  placed_at: string;
  cancelled_at: string | null;
  eta_minutes: number;
  remaining_minutes: number;
  can_cancel: boolean;
}
