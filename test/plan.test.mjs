import test from "node:test";
import assert from "node:assert/strict";
import { addBlock, blocksOf, nowAndNext, span, studyMins, seedSample, activeDay } from "../js/plan-data.js";

test("block validation and midnight span", () => {
  const s = { plans: [] };
  assert.equal(addBlock(s, { title: "", start: "06:00", end: "07:00" }), null);
  assert.equal(addBlock(s, { title: "x", start: "06:00", end: "06:00" }), null);
  assert.equal(addBlock(s, { title: "x", start: "25:00", end: "26:00" }), null);
  const b = addBlock(s, { title: "ঘুম", start: "23:00", end: "06:00", icon: "😴" });
  assert.equal(span(b), 7 * 60);
});
test("now and next, including past midnight", () => {
  const s = { plans: [] }; seedSample(s);
  const bl = blocksOf(s, "all");
  const at = (h, m = 0) => nowAndNext(bl, h * 60 + m);
  assert.equal(at(8).cur.block.title, "পড়া");
  assert.equal(at(8).cur.left, 120);
  assert.equal(at(8).next.block.title, "গোসল ও খাওয়া");
  assert.equal(at(2).cur.block.title, "ঘুম");      // after midnight, inside the 23:00–06:00 block
  assert.equal(at(18, 30).cur, null);               // gap
  assert.equal(at(18, 30).next.block.title, "পড়া");
});
test("sample only fills an empty plan; study minutes; friday plan", () => {
  const s = { plans: [] };
  assert.ok(seedSample(s) > 0); assert.equal(seedSample(s), 0);
  assert.ok(studyMins(s.plans) >= 8 * 60 - 1);
  assert.equal(activeDay(s, 5), "all");
  addBlock(s, { title: "জুমা", start: "12:00", end: "13:30", day: "fri" });
  assert.equal(activeDay(s, 5), "fri"); assert.equal(activeDay(s, 2), "all");
});
