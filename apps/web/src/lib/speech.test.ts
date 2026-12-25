import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  sanitizeTextForSpeech,
  SPEECH_LANGUAGES,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
} from "./speech.ts";

describe("speech helpers (Module 10 voice)", () => {
  it("supports en-IN, hi-IN, and te-IN language choices", () => {
    assert.deepEqual(
      SPEECH_LANGUAGES.map((l) => l.code),
      ["en-IN", "hi-IN", "te-IN"],
    );
  });

  it("reports unsupported cleanly outside browser environments", () => {
    assert.equal(isSpeechRecognitionSupported(), false);
    assert.equal(isSpeechSynthesisSupported(), false);
  });

  it("strips UUIDs, short order IDs, internal dish/restaurant IDs, error codes, and tool traces", () => {
    const raw =
      "Order #A2118333 placed for Dosa (D0001) at R007! order_id=123e4567-e89b-12d3-a456-426614174000 confirmation_id=abc-123 ALLERGEN_BLOCKED **Total ₹240**.\nTool calls (2)\nsearch_restaurants (120ms)";
    const spoken = sanitizeTextForSpeech(raw);

    assert.equal(spoken.includes("#A2118333"), false);
    assert.equal(spoken.includes("123e4567"), false);
    assert.equal(spoken.includes("D0001"), false);
    assert.equal(spoken.includes("R007"), false);
    assert.equal(spoken.includes("abc-123"), false);
    assert.equal(spoken.includes("ALLERGEN_BLOCKED"), false);
    assert.equal(spoken.includes("Tool calls"), false);
    assert.equal(spoken.includes("search_restaurants"), false);
    assert.equal(spoken.includes("**"), false);
    assert.match(spoken, /Order your order placed for Dosa/);
    assert.match(spoken, /Total ₹240/);
  });

  it("preserves plain natural replies including English, Hinglish, and Tenglish", () => {
    assert.equal(
      sanitizeTextForSpeech("Preview ready: Masala Dosa ₹180. Say yes to confirm."),
      "Preview ready: Masala Dosa ₹180. Say yes to confirm.",
    );
    assert.equal(
      sanitizeTextForSpeech("Haan, order confirm karne ke liye yes bolein."),
      "Haan, order confirm karne ke liye yes bolein.",
    );
    assert.equal(
      sanitizeTextForSpeech("Avunu, mee order confirm cheyyadaniki yes cheppandi."),
      "Avunu, mee order confirm cheyyadaniki yes cheppandi.",
    );
  });
});
