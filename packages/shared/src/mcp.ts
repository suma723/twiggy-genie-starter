import { z } from "zod";
import {
  DishWithEtaSchema,
  OrderStatusSchema,
  PublicRestaurantSchema,
} from "./commerce.js";
import { CuisineSchema, VegTypeSchema } from "./dataset.js";

/**
 * Exact 8 MCP tool names mandated by docs/SPEC.md section 2 & 8.
 */
export const MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;
export type McpToolName = (typeof MCP_TOOL_NAMES)[number];

/**
 * JSON-Schema-safe Zod v4 input schemas (no `.transform()` so `z.toJSONSchema`
 * works cleanly in MCP `tools/list`). Handlers validate inputs with the full
 * normalizing schemas (e.g. `SearchQuerySchema`, `AddToCartRequestSchema`).
 */
export const McpSearchRestaurantsInputSchema = z.object({
  query: z
    .string()
    .max(120)
    .optional()
    .describe("Dish name or restaurant name to search for."),
  cuisine: CuisineSchema.optional().describe(
    "Filter by cuisine (South Indian, Chinese, Street Food, Healthy, North Indian, Seafood, Biryani, Desserts).",
  ),
  veg: z.boolean().optional().describe("If true, return only vegetarian dishes."),
  max_price: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Maximum dish price in rupees."),
  min_rating: z
    .number()
    .min(0)
    .max(5)
    .optional()
    .describe("Minimum restaurant rating (0 to 5)."),
  max_eta: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("Maximum delivery ETA in minutes."),
  spice_level: z
    .number()
    .int()
    .min(0)
    .max(5)
    .optional()
    .describe("Exact spice level (0 to 5)."),
  min_spice: z
    .number()
    .int()
    .min(0)
    .max(5)
    .optional()
    .describe("Minimum spice level (0 to 5)."),
  max_spice: z
    .number()
    .int()
    .min(0)
    .max(5)
    .optional()
    .describe("Maximum spice level (0 to 5)."),
  exclude_allergens: z
    .array(z.string())
    .optional()
    .describe(
      "Additional allergens to avoid (e.g. peanut, dairy, soy, egg, gluten, tree_nut, shellfish). Saved additively to your cart; unknown allergens are rejected.",
    ),
});

export const McpGetMenuInputSchema = z.object({
  restaurant_id: z
    .string()
    .min(1)
    .describe("Restaurant ID (e.g. R001). Must be in the user's profile city."),
  exclude_allergens: z
    .array(z.string())
    .optional()
    .describe(
      "Additional allergens to avoid. Saved additively to your cart; unknown allergens are rejected.",
    ),
});

export const McpAddToCartInputSchema = z.object({
  dish_id: z.string().min(1).describe("Dish ID to add, update, or remove (e.g. D0001)."),
  quantity: z
    .number()
    .int()
    .min(0)
    .max(50)
    .describe(
      "Sets the dish quantity in the cart (whole number 0 to 50; 0 removes the dish). Does NOT increment.",
    ),
  exclude_allergens: z
    .array(z.string())
    .optional()
    .describe(
      "Additional allergens to avoid. Saved additively to your cart; cannot remove existing restrictions.",
    ),
});

export const McpViewCartInputSchema = z.object({});

export const McpPreviewOrderInputSchema = z.object({
  budget: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Optional request-level budget limit in rupees. Stored on the confirmation and checked again at place_order.",
    ),
});

export const McpPlaceOrderInputSchema = z.object({
  confirmation_id: z
    .string()
    .min(1)
    .describe("Unexpired confirmation ID returned by preview_order."),
  confirm_high_value: z
    .boolean()
    .optional()
    .describe(
      "Required as true for orders above ₹2,000. Set only after the user explicitly agrees.",
    ),
  confirm_over_budget: z
    .boolean()
    .optional()
    .describe(
      "Required as true when the order total exceeds the budget limit. Set only after the user explicitly agrees.",
    ),
});

export const McpTrackOrderInputSchema = z.object({
  order_id: z.string().uuid().describe("Order ID (UUID) returned by place_order."),
});

export const McpCancelOrderInputSchema = z.object({
  order_id: z
    .string()
    .uuid()
    .describe("Order ID (UUID) to cancel (allowed only in PLACED or ACCEPTED)."),
});

// --- Output Schemas ---

export const McpCartItemOutputSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  veg_type: VegTypeSchema,
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()),
  unit_price: z.number().int().positive(),
  quantity: z.number().int().positive(),
  line_total: z.number().int().nonnegative(),
  prep_minutes: z.number().int().positive(),
});

export const McpCartOutputSchema = z.object({
  restaurant: PublicRestaurantSchema.nullable(),
  items: z.array(McpCartItemOutputSchema),
  total: z.number().int().nonnegative(),
  eta_minutes: z.number().int().positive().nullable(),
  excluded_allergens: z.array(z.string()),
});

export const McpSearchRestaurantsOutputSchema = z.object({
  results: z.array(
    z.object({
      restaurant: PublicRestaurantSchema,
      eta_minutes: z.number().int().positive(),
      matching_dishes: z.array(DishWithEtaSchema),
    }),
  ),
});

export const McpGetMenuOutputSchema = z.object({
  restaurant: PublicRestaurantSchema,
  is_open_now: z.boolean(),
  closed_reason: z.enum(["PERMANENTLY_CLOSED", "OUTSIDE_HOURS"]).nullable(),
  dishes: z.array(DishWithEtaSchema),
});

export const McpPreviewOrderOutputSchema = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  restaurant: PublicRestaurantSchema,
  items: z.array(McpCartItemOutputSchema),
  total: z.number().int().nonnegative(),
  eta_minutes: z.number().int().nonnegative(),
  budget_limit: z.number().int().positive().nullable(),
  over_budget: z.boolean(),
  over_budget_by: z.number().int().positive().nullable(),
  requires_high_value_confirmation: z.boolean(),
});

export const McpOrderItemOutputSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  quantity: z.number().int().positive(),
  unit_price: z.number().int().nonnegative(),
  line_total: z.number().int().nonnegative(),
});

export const McpPlaceOrderOutputSchema = z.object({
  order_id: z.string().uuid(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: OrderStatusSchema,
  total: z.number().int().nonnegative(),
  placed_at: z.string(),
  cancelled_at: z.string().nullable(),
  confirmation_id: z.string(),
  eta_minutes: z.number().int().nonnegative(),
  items: z.array(McpOrderItemOutputSchema),
});

export const McpTrackOrderOutputSchema = z.object({
  order_id: z.string().uuid(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: OrderStatusSchema,
  total: z.number().int().nonnegative(),
  placed_at: z.string(),
  cancelled_at: z.string().nullable(),
  eta_minutes: z.number().int().nonnegative(),
  remaining_minutes: z.number().int().nonnegative(),
  can_cancel: z.boolean(),
});

export const McpCancelOrderOutputSchema = z.object({
  order_id: z.string().uuid(),
  status: z.literal("CANCELLED"),
  cancelled_at: z.string(),
});
