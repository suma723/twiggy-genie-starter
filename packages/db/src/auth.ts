import type { Allergen, City, Diet, FoodType, Profile } from "@twiggy/shared";
import type pg from "pg";

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  created_at: Date;
}

export interface ApiTokenMetadata {
  id: string;
  expires_at: string | null;
  created_at: string;
}

interface ProfileRow {
  user_id: string;
  address: string;
  city: City;
  lat: number;
  lng: number;
  diet: Diet;
  food_types: FoodType[] | null;
  allergens: Allergen[];
  dislikes: string[];
  default_budget: number | null;
  suggestions_enabled: boolean;
  updated_at: Date;
}

function mapProfileRow(row: ProfileRow): Profile {
  return {
    user_id: row.user_id,
    address: row.address,
    city: row.city,
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: row.diet,
    food_types: row.food_types ?? null,
    allergens: row.allergens ?? [],
    dislikes: row.dislikes ?? [],
    default_budget:
      row.default_budget === null ? null : Number(row.default_budget),
    suggestions_enabled: row.suggestions_enabled,
    updated_at: row.updated_at.toISOString(),
  };
}

export async function getCityCenter(
  pool: pg.Pool | pg.PoolClient,
  city: City,
): Promise<{ lat: number; lng: number }> {
  const result = await pool.query<{ lat: number | null; lng: number | null }>(
    `SELECT avg(lat)::double precision AS lat, avg(lng)::double precision AS lng
     FROM restaurants
     WHERE city = $1`,
    [city],
  );
  const row = result.rows[0];
  if (!row || row.lat === null || row.lng === null) {
    throw new Error(`No restaurants found to compute city center for ${city}.`);
  }
  return { lat: Number(row.lat), lng: Number(row.lng) };
}

export interface CreateUserWithProfileInput {
  email: string;
  passwordHash: string;
  address: string;
  city: City;
  lat?: number;
  lng?: number;
  diet: Diet;
  foodTypes?: FoodType[] | null;
  allergens: Allergen[];
  dislikes: string[];
  defaultBudget: number | null;
  suggestionsEnabled: boolean;
  tokenHash: string;
  tokenExpiresAt: Date | null;
}

export async function createUserWithProfile(
  pool: pg.Pool,
  input: CreateUserWithProfileInput,
): Promise<{
  user: { id: string; email: string; created_at: string };
  profile: Profile;
  tokenId: string;
}> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const coords =
      input.lat !== undefined && input.lng !== undefined
        ? { lat: input.lat, lng: input.lng }
        : await getCityCenter(client, input.city);

    const userRes = await client.query<{
      id: string;
      email: string;
      created_at: Date;
    }>(
      `INSERT INTO users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id, email, created_at`,
      [input.email, input.passwordHash],
    );
    const userRow = userRes.rows[0]!;

    const profileRes = await client.query<ProfileRow>(
      `INSERT INTO profiles (
         user_id, address, city, lat, lng, diet, food_types, allergens, dislikes, default_budget, suggestions_enabled
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING user_id, address, city, lat, lng, diet, food_types, allergens, dislikes, default_budget, suggestions_enabled, updated_at`,
      [
        userRow.id,
        input.address,
        input.city,
        coords.lat,
        coords.lng,
        input.diet,
        input.foodTypes ?? null,
        input.allergens,
        input.dislikes,
        input.defaultBudget,
        input.suggestionsEnabled,
      ],
    );

    const tokenRes = await client.query<{ id: string }>(
      `INSERT INTO api_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [userRow.id, input.tokenHash, input.tokenExpiresAt],
    );

    await client.query("COMMIT");

    return {
      user: {
        id: userRow.id,
        email: userRow.email,
        created_at: userRow.created_at.toISOString(),
      },
      profile: mapProfileRow(profileRes.rows[0]!),
      tokenId: tokenRes.rows[0]!.id,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function findUserByEmail(
  pool: pg.Pool,
  email: string,
): Promise<UserRecord | null> {
  const result = await pool.query<UserRecord>(
    `SELECT id, email, password_hash, created_at
     FROM users
     WHERE email = $1`,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function createApiToken(
  pool: pg.Pool,
  userId: string,
  tokenHash: string,
  expiresAt: Date | null,
): Promise<ApiTokenMetadata> {
  const result = await pool.query<{
    id: string;
    expires_at: Date | null;
    created_at: Date;
  }>(
    `INSERT INTO api_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)
     RETURNING id, expires_at, created_at`,
    [userId, tokenHash, expiresAt],
  );
  const row = result.rows[0]!;
  return {
    id: row.id,
    expires_at: row.expires_at ? row.expires_at.toISOString() : null,
    created_at: row.created_at.toISOString(),
  };
}

export async function findActiveToken(
  pool: pg.Pool,
  tokenHash: string,
): Promise<{ tokenId: string; userId: string } | null> {
  const result = await pool.query<{ id: string; user_id: string }>(
    `SELECT id, user_id
     FROM api_tokens
     WHERE token_hash = $1
       AND (expires_at IS NULL OR expires_at > now())`,
    [tokenHash],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { tokenId: row.id, userId: row.user_id };
}

export async function listUserTokens(
  pool: pg.Pool,
  userId: string,
): Promise<ApiTokenMetadata[]> {
  const result = await pool.query<{
    id: string;
    expires_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, expires_at, created_at
     FROM api_tokens
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId],
  );
  return result.rows.map((row) => ({
    id: row.id,
    expires_at: row.expires_at ? row.expires_at.toISOString() : null,
    created_at: row.created_at.toISOString(),
  }));
}

export async function deleteUserToken(
  pool: pg.Pool,
  userId: string,
  tokenId: string,
): Promise<boolean> {
  const result = await pool.query(
    `DELETE FROM api_tokens
     WHERE id = $1 AND user_id = $2`,
    [tokenId, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function deleteTokenByHash(
  pool: pg.Pool,
  userId: string,
  tokenHash: string,
): Promise<boolean> {
  const result = await pool.query(
    `DELETE FROM api_tokens
     WHERE token_hash = $1 AND user_id = $2`,
    [tokenHash, userId],
  );
  return (result.rowCount ?? 0) > 0;
}

export async function getProfile(
  pool: pg.Pool,
  userId: string,
): Promise<Profile | null> {
  const result = await pool.query<ProfileRow>(
    `SELECT user_id, address, city, lat, lng, diet, food_types, allergens, dislikes, default_budget, suggestions_enabled, updated_at
     FROM profiles
     WHERE user_id = $1`,
    [userId],
  );
  const row = result.rows[0];
  return row ? mapProfileRow(row) : null;
}

export interface UpdateProfilePatch {
  address?: string;
  city?: City;
  lat?: number;
  lng?: number;
  diet?: Diet;
  food_types?: FoodType[] | null;
  allergens?: Allergen[];
  dislikes?: string[];
  default_budget?: number | null;
  suggestions_enabled?: boolean;
}

export async function updateProfile(
  pool: pg.Pool,
  userId: string,
  patch: UpdateProfilePatch,
): Promise<Profile | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const sets: string[] = ["updated_at = now()"];
    const values: unknown[] = [];

    const push = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };

    if (patch.address !== undefined) push("address", patch.address);

    if (patch.city !== undefined) {
      push("city", patch.city);
      if (patch.lat === undefined || patch.lng === undefined) {
        const center = await getCityCenter(client, patch.city);
        push("lat", center.lat);
        push("lng", center.lng);
      }
    }

    if (patch.lat !== undefined && patch.lng !== undefined) {
      push("lat", patch.lat);
      push("lng", patch.lng);
    }

    if (patch.diet !== undefined) push("diet", patch.diet);
    if (patch.food_types !== undefined) {
      push("food_types", patch.food_types);
    } else if (patch.diet !== undefined) {
      // Legacy diet update without food_types clears stale food_types so diet is honored
      push("food_types", null);
    }
    if (patch.allergens !== undefined) push("allergens", patch.allergens);
    if (patch.dislikes !== undefined) push("dislikes", patch.dislikes);
    if (patch.default_budget !== undefined) {
      push("default_budget", patch.default_budget);
    }
    if (patch.suggestions_enabled !== undefined) {
      push("suggestions_enabled", patch.suggestions_enabled);
    }

    values.push(userId);
    const result = await client.query<ProfileRow>(
      `UPDATE profiles
       SET ${sets.join(", ")}
       WHERE user_id = $${values.length}
       RETURNING user_id, address, city, lat, lng, diet, food_types, allergens, dislikes, default_budget, suggestions_enabled, updated_at`,
      values,
    );

    await client.query("COMMIT");
    const row = result.rows[0];
    return row ? mapProfileRow(row) : null;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
