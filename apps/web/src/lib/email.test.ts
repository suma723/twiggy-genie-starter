import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isStrictValidEmail, suggestEmailTypo } from "./email.ts";

describe("web signup email helpers", () => {
  it("validates strict email format", () => {
    assert.equal(isStrictValidEmail("user@example.com"), true);
    assert.equal(isStrictValidEmail("name.tag+1@sub.domain.co.in"), true);
    assert.equal(isStrictValidEmail("user@localhost"), false);
    assert.equal(isStrictValidEmail("a..b@gmail.com"), false);
    assert.equal(isStrictValidEmail(".a@gmail.com"), false);
    assert.equal(isStrictValidEmail("a@domain.123"), false);
  });

  it("suggests common typo corrections like gmail.con", () => {
    assert.equal(suggestEmailTypo("ramya@gmail.con"), "ramya@gmail.com");
    assert.equal(suggestEmailTypo("ramya@gmial.com"), "ramya@gmail.com");
    assert.equal(suggestEmailTypo("ramya@outlook.con"), "ramya@outlook.com");
    assert.equal(suggestEmailTypo("ramya@gmail.com"), null);
  });
});
