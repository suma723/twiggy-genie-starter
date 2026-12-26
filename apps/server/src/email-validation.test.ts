import crypto from "node:crypto";
import { closeTestPool, getTestPool, runMigrations } from "@twiggy/db";
import { isStrictValidEmail, suggestEmailTypo } from "@twiggy/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { checkEmailDomainMx } from "./auth/email-mx.js";

describe("signup email validation, typo suggestions, and MX check", () => {
  const runTag = crypto.randomUUID().slice(0, 8);
  const createdEmails: string[] = [];

  beforeAll(async () => {
    await runMigrations(getTestPool());
  });

  afterAll(async () => {
    if (createdEmails.length > 0) {
      await getTestPool().query(
        "DELETE FROM users WHERE email = ANY($1::text[])",
        [createdEmails],
      );
    }
    await closeTestPool();
  });

  it("enforces strict email format and suggests common typos like gmail.con", () => {
    expect(isStrictValidEmail("ramya@gmail.com")).toBe(true);
    expect(isStrictValidEmail("first.last+tag@company.co.in")).toBe(true);
    expect(isStrictValidEmail("a@b")).toBe(false);
    expect(isStrictValidEmail("a@b.c")).toBe(false);
    expect(isStrictValidEmail(".lead@gmail.com")).toBe(false);
    expect(isStrictValidEmail("trail.@gmail.com")).toBe(false);
    expect(isStrictValidEmail("two..dots@gmail.com")).toBe(false);
    expect(isStrictValidEmail("user@-bad.com")).toBe(false);
    expect(isStrictValidEmail("user@domain.123")).toBe(false);
    expect(isStrictValidEmail("user name@gmail.com")).toBe(false);

    expect(suggestEmailTypo("ramya@gmail.con")).toBe("ramya@gmail.com");
    expect(suggestEmailTypo("ramya@gmial.com")).toBe("ramya@gmail.com");
    expect(suggestEmailTypo("ramya@yaho.com")).toBe("ramya@yahoo.com");
    expect(suggestEmailTypo("ramya@outlok.com")).toBe("ramya@outlook.com");
    expect(suggestEmailTypo("ramya@gmail.com")).toBeNull();
  });

  it("MX helper rejects ENOTFOUND/ENODATA/empty records and allows transient lookup failures", async () => {
    const valid = await checkEmailDomainMx("ok@valid.example", {
      resolver: async () => [{ exchange: "mx.valid.example", priority: 10 }],
    });
    expect(valid).toEqual({ ok: true });

    const empty = await checkEmailDomainMx("no@empty.example", {
      resolver: async () => [],
    });
    expect(empty).toEqual({ ok: false, reason: "NO_MX" });

    const nullMx = await checkEmailDomainMx("no@nullmx.example", {
      resolver: async () => [{ exchange: ".", priority: 0 }],
    });
    expect(nullMx).toEqual({ ok: false, reason: "NO_MX" });

    const enotfound = await checkEmailDomainMx("no@missing.example", {
      resolver: async () => {
        const err = new Error("not found") as Error & { code?: string };
        err.code = "ENOTFOUND";
        throw err;
      },
    });
    expect(enotfound).toEqual({ ok: false, reason: "NO_MX" });

    const enodata = await checkEmailDomainMx("no@nomx.example", {
      resolver: async () => {
        const err = new Error("no data") as Error & { code?: string };
        err.code = "ENODATA";
        throw err;
      },
    });
    expect(enodata).toEqual({ ok: false, reason: "NO_MX" });

    const servfail = await checkEmailDomainMx("ok@flaky.example", {
      resolver: async () => {
        const err = new Error("servfail") as Error & { code?: string };
        err.code = "ESERVFAIL";
        throw err;
      },
    });
    expect(servfail).toEqual({ ok: true, skipped: true });

    const timeout = await checkEmailDomainMx("ok@slow.example", {
      timeoutMs: 25,
      resolver: async () =>
        new Promise((resolve) => {
          setTimeout(() => resolve([]), 200);
        }),
    });
    expect(timeout).toEqual({ ok: true, skipped: true });
  });

  it("rejects signup for no-MX domains with typo suggestion, allows on lookup failure, and never affects /api/eval/token", async () => {
    const noMxApp = createApp({
      pool: getTestPool(),
      checkEmailMx: async () => ({ ok: false, reason: "NO_MX" }),
    });

    const badFormat = await noMxApp.request("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "bad..email@gmail.com",
        password: "StrongPassword!123",
        city: "Bengaluru",
      }),
    });
    expect(badFormat.status).toBe(400);

    const typoRes = await noMxApp.request("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: `typo-${runTag}@gmail.con`,
        password: "StrongPassword!123",
        city: "Bengaluru",
      }),
    });
    expect(typoRes.status).toBe(400);
    const typoBody = (await typoRes.json()) as {
      error: string;
      message: string;
      suggestion?: string;
    };
    expect(typoBody.error).toBe("INVALID_EMAIL_DOMAIN");
    expect(typoBody.suggestion).toBe(`typo-${runTag}@gmail.com`);
    expect(typoBody.message).toContain(`typo-${runTag}@gmail.com`);

    // /api/eval/token must still work cleanly even when MX checker always rejects.
    const evalRes = await noMxApp.request("/api/eval/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        diet: "veg",
        allergens: ["peanut"],
        city: "Bengaluru",
        budget: 400,
      }),
    });
    expect(evalRes.status).toBe(200);
    const evalBody = (await evalRes.json()) as { token?: string };
    expect(typeof evalBody.token).toBe("string");

    // Clean up eval user created above.
    const evalToken = evalBody.token!;
    const profileRes = await noMxApp.request("/api/profile", {
      headers: { Authorization: `Bearer ${evalToken}` },
    });
    const profileBody = (await profileRes.json()) as { profile: { user_id: string } };
    await getTestPool().query("DELETE FROM users WHERE id = $1", [
      profileBody.profile.user_id,
    ]);

    // Signup succeeds when DNS lookup fails transiently (fail open).
    const dnsFailApp = createApp({
      pool: getTestPool(),
      checkEmailMx: async () => ({ ok: true, skipped: true }),
    });
    const okEmail = `mx-failopen-${runTag}@example.com`;
    createdEmails.push(okEmail);
    const okRes = await dnsFailApp.request("/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: okEmail,
        password: "StrongPassword!123",
        city: "Bengaluru",
      }),
    });
    expect(okRes.status).toBe(201);
  });
});
