import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePage, MAX_FILE_BYTES, MAX_PAGES } from "../../src/lib/recovery";
import { validateSession, saveSession, type Session } from "../../src/lib/session";

function checkpoint(): Session {
  return { version: 1, name: "เอกสาร.PDF", bytes: new ArrayBuffer(8), pages: [analyzePage("ภาษาไทย", 1)], selected: 0, savedAt: "2026-10-31T12:00:00.000Z" };
}

test("valid checkpoints preserve edited text, original bytes and OCR metadata", () => {
  const saved = checkpoint();
  saved.pages[0] = { ...saved.pages[0], text: "แก้ข้อความแล้ว", source: "ocr", confidence: 83.5 };
  const before = structuredClone(saved);
  assert.equal(validateSession(saved), saved);
  assert.deepEqual(saved, before);
});

test("invalid checkpoint envelopes reject without changing their input", () => {
  const saved = checkpoint();
  const invalid: unknown[] = [
    null, {}, { ...saved, version: 2 }, { ...saved, name: "notes.txt" },
    { ...saved, bytes: new Uint8Array(8) }, { ...saved, bytes: new ArrayBuffer(0) },
    { ...saved, bytes: new ArrayBuffer(MAX_FILE_BYTES + 1) },
    { ...saved, pages: [] }, { ...saved, pages: new Array(1) },
    { ...saved, pages: Array.from({ length: MAX_PAGES + 1 }, (_, i) => analyzePage("ไทย", i + 1)) },
    { ...saved, selected: -1 }, { ...saved, selected: 0.5 }, { ...saved, selected: 1 },
    { ...saved, savedAt: "invalid" },
  ];
  for (const candidate of invalid) {
    const before = structuredClone(candidate);
    assert.throws(() => validateSession(candidate), /Checkpoint/);
    assert.deepEqual(candidate, before);
  }
});

test("malformed page records cannot enter restored text/history state", () => {
  const saved = checkpoint();
  for (const page of [
    null, {}, { ...saved.pages[0], number: 2 }, { ...saved.pages[0], text: null },
    { ...saved.pages[0], kind: "unknown" }, { ...saved.pages[0], source: "unknown" },
    { ...saved.pages[0], repaired: -1 }, { ...saved.pages[0], unknown: 0.5 },
    { ...saved.pages[0], confidence: Number.NaN }, { ...saved.pages[0], confidence: 101 },
    { ...saved.pages[0], warnings: [123] },
  ]) {
    assert.throws(() => validateSession({ ...saved, pages: [page] }), /Checkpoint/);
  }
});

test("invalid saves fail before opening IndexedDB or overwriting a checkpoint", async () => {
  const invalid = { ...checkpoint(), selected: 99 };
  const before = structuredClone(invalid);
  await assert.rejects(saveSession(invalid), /Checkpoint/);
  assert.deepEqual(invalid, before);
});
