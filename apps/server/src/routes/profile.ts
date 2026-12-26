import { getProfile, updateProfile } from "@twiggy/db";
import {
  dietFromFoodTypes,
  isPointWithinCity,
  UpdateProfileRequestSchema,
} from "@twiggy/shared";
import { Hono, type Context } from "hono";
import type pg from "pg";
import { requireAuth } from "../auth/middleware.js";
import { formatZodError, parseJsonBody } from "../http.js";
import type { AppEnv } from "../types.js";

export function createProfileRoutes(getDb: () => pg.Pool): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const auth = requireAuth(getDb);

  app.use("*", auth);

  app.get("/", async (c) => {
    const profile = await getProfile(getDb(), c.get("userId"));
    if (!profile) {
      return c.json(
        { error: "NOT_FOUND", message: "Profile not found." },
        404,
      );
    }
    return c.json({ profile });
  });

  const handleUpdate = async (c: Context<AppEnv>) => {
    const parsedBody = await parseJsonBody(c);
    if (!parsedBody.ok) return parsedBody.response;

    const parsed = UpdateProfileRequestSchema.safeParse(parsedBody.data);
    if (!parsed.success) return formatZodError(c, parsed.error);

    if (parsed.data.lat !== undefined && parsed.data.lng !== undefined) {
      const targetCity =
        parsed.data.city ?? (await getProfile(getDb(), c.get("userId")))?.city;
      if (!targetCity) {
        return c.json(
          { error: "NOT_FOUND", message: "Profile not found." },
          404,
        );
      }
      if (!isPointWithinCity(targetCity, parsed.data.lat, parsed.data.lng)) {
        return c.json(
          {
            error: "LOCATION_OUTSIDE_CITY",
            message: `Selected delivery pin is outside ${targetCity}. Please pick a location inside ${targetCity}.`,
          },
          400,
        );
      }
    }

    const hasFoodTypes =
      parsed.data.food_types !== undefined && parsed.data.food_types !== null;
    const patch = hasFoodTypes
      ? { ...parsed.data, diet: dietFromFoodTypes(parsed.data.food_types!) }
      : parsed.data;

    const updated = await updateProfile(getDb(), c.get("userId"), patch);
    if (!updated) {
      return c.json(
        { error: "NOT_FOUND", message: "Profile not found." },
        404,
      );
    }
    return c.json({ profile: updated });
  };

  app.put("/", handleUpdate);
  app.patch("/", handleUpdate);

  return app;
}
