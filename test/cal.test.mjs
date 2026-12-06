import test from "node:test";
import assert from "node:assert/strict";
import { bnDate, addEvent, indexByDay, monthGrid, nextHoliday } from "../js/cal-data.js";
import { HOLIDAYS } from "../js/holidays.js";

test("Bangla date anchors", () => {
  const f = (k) => { const b = bnDate(k); return `${b.d} ${b.name} ${b.y}`; };
  assert.equal(f("2027-04-14"), "1 বৈশাখ 1434");
  assert.equal(f("2027-04-13"), "30 চৈত্র 1433");
  assert.equal(f("2027-02-21"), "8 ফাল্গুন 1433");
  assert.equal(f("2027-03-26"), "12 চৈত্র 1433");
  assert.equal(f("2026-12-16"), "1 পৌষ 1433");
  assert.equal(f("2028-03-14"), "30 ফাল্গুন 1434"); // leap year Falgun has 30
  assert.equal(f("2027-03-14"), "29 ফাল্গুন 1433");
});
test("every holiday is a valid, unique date", () => {
  const seen = new Set();
  for (const h of HOLIDAYS) { assert.match(h.date, /^\d{4}-\d{2}-\d{2}$/); assert.ok(!seen.has(h.date)); seen.add(h.date); }
});
test("events validate and aggregate by day", () => {
  const s = { events: [], tasks: [{ id: "t", title: "ক", due: "2027-01-05", done: false }, { id: "t2", title: "খ", due: "2027-01-05", done: true }], roadmaps: [{ title: "R", steps: [{ title: "s", date: "2027-01-05" }] }], countdowns: [], cards: [{ due: "2027-01-05" }, { due: "2027-01-05" }], sessions: [] };
  assert.equal(addEvent(s, { title: " ", date: "2027-01-05" }), null);
  assert.equal(addEvent(s, { title: "x", date: "bad" }), null);
  assert.ok(addEvent(s, { title: "মিটিং", date: "2027-01-05", time: "10:30" }));
  const kinds = indexByDay(s).get("2027-01-05").map((i) => i.kind).sort();
  assert.deepEqual(kinds, ["card", "event", "road", "task"]);
});
test("month grid is Saturday-first and padded to weeks", () => {
  const g = monthGrid(2026, 11); // Dec 2026 starts on Tuesday
  assert.equal(g.length % 7, 0);
  assert.equal(g.findIndex((x) => x === "2026-12-01"), 3);
  assert.equal(nextHoliday("2026-12-17").date, "2026-12-25");
});
