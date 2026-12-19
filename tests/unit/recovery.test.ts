import { test } from "node:test";
import assert from "node:assert/strict";
import {
  repairThai,
  analyzePage,
  joinText,
  edit,
  undo,
  redo,
  exportText,
  safeFilename,
  compactThaiSpaces,
  progressLabel,
  pendingScanIndexes,
  ocrCompletionNotice,
} from "../../src/lib/recovery";
test("optional Thai OCR cleanup preserves English, numbers and line boundaries", () => {
  assert.equal(
    compactThaiSpaces("ภา ษา ไท ย PDF Rescue 1,250.00\nก ิ ่ ง"),
    "ภาษาไทย PDF Rescue 1,250.00\nกิ่ง",
  );
});
test("repairs known Thai presentation marks with Thai context", () => {
  assert.deepEqual(repairThai("กิ\uf70aง น้ำ"), {
    text: "กิ่ง น้ำ",
    repaired: 1,
    unknown: 0,
  });
});
test("recomposes decomposed Thai Sara Am and reorders tone marks emitted before vowels", () => {
  assert.deepEqual(repairThai("ท\uf711า น\uf711\uf706า ป\uf706\uf711า"), {
    text: "ทำ น้ำ ป้ำ",
    repaired: 5,
    unknown: 0,
  });
  assert.deepEqual(repairThai("น\u0e4d\u0e49\u0e32 อ\u0e4d"), {
    text: "น้ำ อ\u0e4d",
    repaired: 0,
    unknown: 0,
  });
  assert.deepEqual(repairThai("ก\uf70a\uf701ง สิทธ\uf70e\uf701"), {
    text: "กิ่ง สิทธิ์",
    repaired: 4,
    unknown: 0,
  });
  assert.deepEqual(repairThai("น\u0e33\uf706 น\u0e4d\u0e32\u0e49 ก\u0e33\u0e48"), {
    text: "น้ำ น้ำ ก่ำ",
    repaired: 1,
    unknown: 0,
  });
});
test("does not reinterpret symbols without Thai context or invent unknown glyphs", () => {
  assert.equal(repairThai("icon \uf70a").repaired, 0);
  assert.equal(repairThai("ไทย\ue123\ufffd").unknown, 2);
  assert.equal(analyzePage("ภาษาไทย\ue123", 1).kind, "uncertain");
  assert.equal(analyzePage("", 1).kind, "scan");
});
test("preserves combining mark extraction order and explicit line breaks", () => {
  const item = (
    str: string,
    x: number,
    y: number,
    width = 5,
    hasEOL = false,
  ) => ({ str, transform: [10, 0, 0, 10, x, y], width, height: 10, hasEOL });
  assert.equal(
    joinText([
      item("ก", 0, 20),
      item("ิ", 6, 20, 0),
      item("่", 7, 20, 0),
      item("ง", 5, 20, 5, true),
      item("น้ำ", 0, 0),
    ]),
    "กิ่ง\nน้ำ",
  );
  assert.equal(
    joinText([
      item("น", 0, 20, 6),
      item("\uf711", 2, 23, 0),
      item("\uf706", 2, 24, 0),
      item("า", 6.5, 20, 5),
      item("ใส", 15, 20, 10),
    ]),
    "น\uf711\uf706า ใส",
  );
  assert.equal(
    joinText([
      item("น", 0, 20, 6),
      item("\uf711", 2, 27, 0),
      item("\uf706", 2, 29, 0),
      item("า", 6.5, 20, 5),
      item("ใหม่", 0, 0, 10),
    ]),
    "น\uf711\uf706า\nใหม่",
  );
});
test("handles rotated text transforms without inserting spurious line breaks", () => {
  const rotated = (str: string, x: number, y: number, width = 6) => ({
    str,
    transform: [0, 12, -12, 0, x, y],
    width,
    height: 0,
  });
  assert.equal(
    joinText([rotated("ภา", 0, 20, 10), rotated("ษา", 11, 22, 10)]),
    "ภาษา",
  );
});
test("undo, redo and new edits retain recoverable states", () => {
  const first = { past: [], present: "ต้นฉบับ", future: [] };
  const changed = edit(first, "แก้แล้ว");
  assert.equal(undo(changed).present, "ต้นฉบับ");
  assert.equal(redo(undo(changed)).present, "แก้แล้ว");
  assert.deepEqual(edit(undo(changed), "ใหม่").future, []);
});
test("export preserves page boundaries and safe filenames", () => {
  assert.equal(
    exportText([analyzePage("หน้าแรก", 1), analyzePage("หน้าสอง", 2)]),
    "--- หน้า 1 ---\nหน้าแรก\n\n--- หน้า 2 ---\nหน้าสอง",
  );
  assert.equal(safeFilename("../a.pdf"), ".._a");
});
test("download names handle Windows device names without changing ordinary Thai names", () => {
  for (const name of ["CON.pdf", "aux.PDF", "COM1.pdf", "lpt9.pdf", "COM¹.pdf", "NUL.notes.pdf"]) {
    assert.ok(safeFilename(name).startsWith("_"), name);
  }
  assert.equal(safeFilename("รายงานภาษาไทย.pdf"), "รายงานภาษาไทย");
  assert.equal(safeFilename("CONTRACT.pdf"), "CONTRACT");
  assert.equal(safeFilename("COM10.pdf"), "COM10");
});
test("download names remove empty/trailing stems and do not split emoji when truncating", () => {
  assert.equal(safeFilename(" ... .pdf "), "document");
  assert.equal(safeFilename("รายงาน. .pdf"), "รายงาน");
  assert.equal(safeFilename(".pdf"), "document");
  const name = "a".repeat(99) + "😀" + "tail.pdf";
  assert.equal(safeFilename(name), "a".repeat(99) + "😀");
  assert.equal(safeFilename('a<b>:c?.pdf'), "a_b__c_");
});
test("pendingScanIndexes skips pages already converted by OCR", () => {
  const first = analyzePage("", 1);
  const second = { ...analyzePage("", 2), source: "ocr" as const };
  const third = analyzePage("ภาษาไทย", 3);
  const fourth = analyzePage("กิ\uf70aงไทย", 4);
  const fifth = analyzePage("", 5);
  assert.deepEqual(
    pendingScanIndexes([first, second, third, fourth, fifth]),
    [0, 4],
  );
  assert.equal(progressLabel(first.kind, first.source), "อาจต้อง OCR");
  assert.equal(progressLabel(second.kind, second.source), "OCR แล้ว");
  assert.equal(progressLabel(fourth.kind, fourth.source), "แก้ Thai PUA ได้");
  assert.equal(progressLabel("uncertain"), "ควรตรวจเพิ่มเติม");
});
test("ocrCompletionNotice preserves empty-page warnings instead of overwriting them", () => {
  assert.equal(
    ocrCompletionNotice(0, [2]),
    "หน้า 2: OCR ไม่พบข้อความ เก็บข้อความเดิมไว้",
  );
  assert.equal(
    ocrCompletionNotice(0, [2, 4]),
    "หน้า 2, 4: OCR ไม่พบข้อความ เก็บข้อความเดิมไว้",
  );
  assert.equal(
    ocrCompletionNotice(2, [3]),
    "OCR เสร็จแล้ว 2 หน้า (หน้า 3 ไม่พบข้อความ เก็บข้อความเดิมไว้) ตรวจผลกับภาพต้นฉบับ และแก้ข้อความได้ด้านขวา",
  );
  assert.equal(
    ocrCompletionNotice(1, []),
    "OCR เสร็จแล้ว ตรวจผลกับภาพต้นฉบับ และแก้ข้อความได้ด้านขวา",
  );
});
