import test from "node:test";
import assert from "node:assert/strict";
import { SUBJECTS, PAPERS } from "../js/qdata.js";
import { rank, recentIdx, askedPapers } from "../js/qa-calc.js";

const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);
test("data matches the book's own totals (rows and columns add up)", () => {
  assert.equal(PAPERS.length, 16);
  assert.equal(SUBJECTS.length, 12);
  const want = { "bn-gr": 231, "bn-lit": 270, "en-gr": 314, "en-lit": 179, bd: 457, intl: 333, geo: 128, sci: 186, ict: 183, math: 228, mental: 107, moral: 128 };
  for (const s of SUBJECTS) {
    assert.equal(s.total, want[s.id], s.id);
    assert.equal(sum(s.topics.map((t) => t.t)), s.total, s.id + " topics");
    for (const t of s.topics) assert.equal(sum(t.v), t.t, s.id + ": " + t.n);
    for (let i = 0; i < 16; i++) assert.equal(sum(s.topics.map((t) => t.v[i])), s.papers[i] || 0, s.id + " paper " + i);
    assert.equal(sum(s.papers), s.total);
  }
  assert.equal(sum(SUBJECTS.map((s) => s.total)), 2744);   // the book's stated number of questions
});
test("ranking, recent window and special-paper gaps", () => {
  const geo = SUBJECTS.find((s) => s.id === "geo");
  assert.equal(askedPapers(geo), 12);                                  // 4 special BCS had no geography
  assert.deepEqual(recentIdx(geo).map((i) => PAPERS[i]), ["44", "45", "46", "47", "50"]);
  const bd = SUBJECTS.find((s) => s.id === "bd");
  assert.equal(rank(bd, "total")[0].t, Math.max(...bd.topics.map((t) => t.t)));
  const r = rank(bd, "recent");
  assert.ok(r[0].recent >= r[r.length - 1].recent);
});
