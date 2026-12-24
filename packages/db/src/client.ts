import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const REPO_ROOT = path.resolve(__dirname, "../../..");

let envLoaded = false;
export function loadEnv(): void {
  if (envLoaded) return;
  const envPath = path.join(REPO_ROOT, ".env");
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
  }
  envLoaded = true;
}

function normalizeDbUrlForComparison(raw: string): string {
  const trimmed = raw.trim();
  try {
    const u = new URL(trimmed);
    const rawProtocol = u.protocol.replace(/:$/, "").toLowerCase();
    const protocol = rawProtocol === "postgresql" ? "postgres" : rawProtocol;
    const host = u.hostname.toLowerCase();
    const port = u.port || (protocol.startsWith("postgres") ? "5432" : "");
    const pathname = u.pathname.replace(/\/+$/, "");
    return `${protocol}://${host}:${port}${pathname}`;
  } catch {
    return trimmed;
  }
}

/**
 * Resolves TEST_DATABASE_URL and refuses to proceed if it is missing
 * or points to the same database as DATABASE_URL.
 * Never includes either URL value in thrown error messages.
 */
export function resolveTestDatabaseUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const testUrl = env.TEST_DATABASE_URL?.trim();
  if (!testUrl) {
    throw new Error(
      "Refusing to run database tests: TEST_DATABASE_URL is not set.",
    );
  }

  const mainUrl = env.DATABASE_URL?.trim();
  if (mainUrl) {
    if (
      testUrl === mainUrl ||
      normalizeDbUrlForComparison(testUrl) ===
        normalizeDbUrlForComparison(mainUrl)
    ) {
      throw new Error(
        "Refusing to run database tests: TEST_DATABASE_URL must not match DATABASE_URL.",
      );
    }
  }

  return testUrl;
}

let sharedPool: pg.Pool | null = null;
let sharedTestPool: pg.Pool | null = null;

export function createPool(): pg.Pool {
  loadEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString || connectionString.trim() === "") {
    throw new Error(
      "DATABASE_URL is not set. Add it to .env in the repository root.",
    );
  }
  return new Pool({ connectionString });
}

export function getPool(): pg.Pool {
  if (!sharedPool) {
    sharedPool = createPool();
  }
  return sharedPool;
}

export async function closePool(): Promise<void> {
  if (sharedPool) {
    const pool = sharedPool;
    sharedPool = null;
    await pool.end();
  }
}

export function createTestPool(): pg.Pool {
  loadEnv();
  const connectionString = resolveTestDatabaseUrl(process.env);
  return new Pool({ connectionString });
}

export function getTestPool(): pg.Pool {
  if (!sharedTestPool) {
    sharedTestPool = createTestPool();
  }
  return sharedTestPool;
}

export async function closeTestPool(): Promise<void> {
  if (sharedTestPool) {
    const pool = sharedTestPool;
    sharedTestPool = null;
    await pool.end();
  }
}
