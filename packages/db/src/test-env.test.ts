import { describe, expect, it } from "vitest";
import { resolveTestDatabaseUrl } from "./client.js";

describe("resolveTestDatabaseUrl safety guard", () => {
  it("throws when TEST_DATABASE_URL is missing", () => {
    expect(() =>
      resolveTestDatabaseUrl({
        DATABASE_URL: "postgres://u:p@host-a.example/db",
      }),
    ).toThrow(/TEST_DATABASE_URL is not set/);
  });

  it("throws when TEST_DATABASE_URL is blank", () => {
    expect(() =>
      resolveTestDatabaseUrl({
        DATABASE_URL: "postgres://u:p@host-a.example/db",
        TEST_DATABASE_URL: "   ",
      }),
    ).toThrow(/TEST_DATABASE_URL is not set/);
  });

  it("throws when TEST_DATABASE_URL equals DATABASE_URL without leaking values", () => {
    const fakeUrl = "postgres://secretuser:secretpass@host-a.example/maindb";
    let message = "";
    try {
      resolveTestDatabaseUrl({
        DATABASE_URL: fakeUrl,
        TEST_DATABASE_URL: fakeUrl,
      });
    } catch (err) {
      message = err instanceof Error ? err.message : String(err);
    }
    expect(message).toMatch(/must not match DATABASE_URL/);
    expect(message).not.toContain("secretuser");
    expect(message).not.toContain("secretpass");
    expect(message).not.toContain("host-a.example");
  });

  it("throws when normalized host/db match despite query/slash differences", () => {
    expect(() =>
      resolveTestDatabaseUrl({
        DATABASE_URL:
          "postgres://user:pass@host-a.example:5432/maindb?sslmode=require",
        TEST_DATABASE_URL:
          "postgresql://user:pass@HOST-A.EXAMPLE/maindb/?sslmode=verify-full",
      }),
    ).toThrow(/must not match DATABASE_URL/);
  });

  it("returns TEST_DATABASE_URL when distinct from DATABASE_URL", () => {
    const testUrl = "postgres://user:pass@host-b.example/testdb";
    expect(
      resolveTestDatabaseUrl({
        DATABASE_URL: "postgres://user:pass@host-a.example/maindb",
        TEST_DATABASE_URL: testUrl,
      }),
    ).toBe(testUrl);
  });
});
