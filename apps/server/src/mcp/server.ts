import { McpServer } from "@modelcontextprotocol/server";
import { CommerceError, type CommerceService } from "@twiggy/core";
import {
  AddToCartRequestSchema,
  McpAddToCartInputSchema,
  McpCancelOrderInputSchema,
  McpCancelOrderOutputSchema,
  McpCartOutputSchema,
  McpGetMenuInputSchema,
  McpGetMenuOutputSchema,
  McpPlaceOrderInputSchema,
  McpPlaceOrderOutputSchema,
  McpPreviewOrderInputSchema,
  McpPreviewOrderOutputSchema,
  McpSearchRestaurantsInputSchema,
  McpSearchRestaurantsOutputSchema,
  McpTrackOrderInputSchema,
  McpTrackOrderOutputSchema,
  McpViewCartInputSchema,
  MenuQuerySchema,
  PlaceOrderRequestSchema,
  PreviewOrderRequestSchema,
  SearchQuerySchema,
} from "@twiggy/shared";
import type { ZodError } from "zod";

function formatToolError(err: {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}) {
  const payload = {
    error: err.code,
    message: err.message,
    ...(err.details ?? {}),
  };
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
  };
}

function formatValidationToolError(error: ZodError) {
  const issues = error.issues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
  }));
  return formatToolError({
    code: "VALIDATION_ERROR",
    message: issues[0]?.message ?? "Invalid tool input.",
    details: { issues },
  });
}

function formatSuccess<T extends Record<string, unknown>>(output: T) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(output) }],
    structuredContent: output,
  };
}

function handleError(err: unknown) {
  if (err instanceof CommerceError) {
    return formatToolError({
      code: err.code,
      message: err.message,
      details: err.details,
    });
  }
  const message =
    err instanceof Error ? err.message : "An unexpected error occurred.";
  return formatToolError({ code: "INTERNAL_ERROR", message });
}

export interface CreateTwiggyMcpServerOptions {
  userId: string;
  commerce: CommerceService;
}

/**
 * Builds a fresh MCP server instance bound strictly to one authenticated userId.
 * Exposes EXACTLY the 8 tools required by docs/SPEC.md section 2 & 8.
 * Never accepts user_id in tool arguments; all business logic lives in @twiggy/core.
 */
export function createTwiggyMcpServer({
  userId,
  commerce,
}: CreateTwiggyMcpServerOptions): McpServer {
  const server = new McpServer({
    name: "twiggy-genie",
    version: "0.1.0",
  });

  server.registerTool(
    "search_restaurants",
    {
      title: "Search Restaurants",
      description:
        "Search open restaurants and safe matching dishes in the authenticated user's profile city. Filters out diet violations, allergens, and profile dislikes. Any exclude_allergens passed here are saved additively to the cart.",
      inputSchema: McpSearchRestaurantsInputSchema,
      outputSchema: McpSearchRestaurantsOutputSchema,
    },
    async (rawArgs) => {
      const parsed = SearchQuerySchema.safeParse(rawArgs);
      if (!parsed.success) return formatValidationToolError(parsed.error);
      try {
        const results = await commerce.searchRestaurants(userId, parsed.data);
        return formatSuccess({ results });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "get_menu",
    {
      title: "Get Menu",
      description:
        "Get allowed menu dishes for a restaurant in the authenticated user's profile city. Filters out diet violations, allergens, and profile dislikes. Any exclude_allergens passed here are saved additively to the cart. Never returns restaurant free-text descriptions.",
      inputSchema: McpGetMenuInputSchema,
      outputSchema: McpGetMenuOutputSchema,
    },
    async (rawArgs) => {
      const parsedQuery = MenuQuerySchema.safeParse({
        exclude_allergens: rawArgs.exclude_allergens,
      });
      if (!parsedQuery.success) {
        return formatValidationToolError(parsedQuery.error);
      }
      try {
        const menu = await commerce.getMenu(
          userId,
          rawArgs.restaurant_id,
          parsedQuery.data,
        );
        return formatSuccess({
          restaurant: menu.restaurant,
          is_open_now: menu.is_open_now,
          closed_reason: menu.closed_reason,
          dishes: menu.dishes,
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "add_to_cart",
    {
      title: "Add to Cart",
      description:
        "Sets the quantity of a dish in the authenticated user's active cart (0 removes it; does NOT increment). Enforces diet, allergen, open-hours, single-restaurant, and city rules. Any exclude_allergens passed here are saved additively and persist until an order is placed.",
      inputSchema: McpAddToCartInputSchema,
      outputSchema: McpCartOutputSchema,
    },
    async (rawArgs) => {
      const parsed = AddToCartRequestSchema.safeParse(rawArgs);
      if (!parsed.success) return formatValidationToolError(parsed.error);
      try {
        const cart = await commerce.addToCart(userId, parsed.data);
        return formatSuccess({
          restaurant: cart.restaurant,
          items: cart.items,
          total: cart.total,
          eta_minutes: cart.eta_minutes,
          excluded_allergens: cart.excluded_allergens,
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "view_cart",
    {
      title: "View Cart",
      description:
        "View the authenticated user's active cart, items, total, ETA, and saved session allergen exclusions.",
      inputSchema: McpViewCartInputSchema,
      outputSchema: McpCartOutputSchema,
    },
    async () => {
      try {
        const cart = await commerce.getCart(userId);
        return formatSuccess({
          restaurant: cart.restaurant,
          items: cart.items,
          total: cart.total,
          eta_minutes: cart.eta_minutes,
          excluded_allergens: cart.excluded_allergens,
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "preview_order",
    {
      title: "Preview Order",
      description:
        "Validate the cart and generate a 5-minute confirmation_id bound to its contents, prices, and effective budget limit. Flags over_budget and requires_high_value_confirmation (above ₹2,000).",
      inputSchema: McpPreviewOrderInputSchema,
      outputSchema: McpPreviewOrderOutputSchema,
    },
    async (rawArgs) => {
      const parsed = PreviewOrderRequestSchema.safeParse(rawArgs);
      if (!parsed.success) return formatValidationToolError(parsed.error);
      try {
        const preview = await commerce.previewOrder(userId, parsed.data);
        return formatSuccess({
          confirmation_id: preview.confirmation_id,
          expires_at: preview.expires_at,
          restaurant: preview.restaurant,
          items: preview.items,
          total: preview.total,
          eta_minutes: preview.eta_minutes,
          budget_limit: preview.budget_limit,
          over_budget: preview.over_budget,
          over_budget_by: preview.over_budget_by,
          requires_high_value_confirmation:
            preview.requires_high_value_confirmation,
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "place_order",
    {
      title: "Place Order",
      description:
        "Place an order atomically using an unexpired confirmation_id from preview_order. Re-checks diet, allergens, open hours, budget, and high-value rules. Set confirm_high_value (above ₹2,000) and confirm_over_budget (above budget) only after the user explicitly agrees.",
      inputSchema: McpPlaceOrderInputSchema,
      outputSchema: McpPlaceOrderOutputSchema,
    },
    async (rawArgs) => {
      const parsed = PlaceOrderRequestSchema.safeParse(rawArgs);
      if (!parsed.success) return formatValidationToolError(parsed.error);
      try {
        const order = await commerce.placeOrder(userId, parsed.data);
        return formatSuccess({
          order_id: order.order_id,
          restaurant_id: order.restaurant_id,
          restaurant_name: order.restaurant_name,
          status: order.status,
          total: order.total,
          placed_at: order.placed_at,
          cancelled_at: order.cancelled_at,
          confirmation_id: order.confirmation_id,
          eta_minutes: order.eta_minutes,
          items: order.items,
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "track_order",
    {
      title: "Track Order",
      description:
        "Track the live status and remaining ETA of an order owned by the authenticated user.",
      inputSchema: McpTrackOrderInputSchema,
      outputSchema: McpTrackOrderOutputSchema,
    },
    async (rawArgs) => {
      try {
        const tracking = await commerce.trackOrder(userId, rawArgs.order_id);
        return formatSuccess({
          order_id: tracking.order_id,
          restaurant_id: tracking.restaurant_id,
          restaurant_name: tracking.restaurant_name,
          status: tracking.status,
          total: tracking.total,
          placed_at: tracking.placed_at,
          cancelled_at: tracking.cancelled_at,
          eta_minutes: tracking.eta_minutes,
          remaining_minutes: tracking.remaining_minutes,
          can_cancel: tracking.can_cancel,
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order",
      description:
        "Cancel an order owned by the authenticated user. Allowed only while status is PLACED or ACCEPTED.",
      inputSchema: McpCancelOrderInputSchema,
      outputSchema: McpCancelOrderOutputSchema,
    },
    async (rawArgs) => {
      try {
        const result = await commerce.cancelOrder(userId, rawArgs.order_id);
        return formatSuccess({
          order_id: result.order_id,
          status: result.status,
          cancelled_at: result.cancelled_at,
        });
      } catch (err) {
        return handleError(err);
      }
    },
  );

  return server;
}
