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

import { BANK } from "../js/qbank.js";
test("question bank matches the book's counts and the count tables' topic names", () => {
  const want = { "en-gr": [314, 34], "en-lit": [179, 23] };
  for (const [sid, [qs, s3]] of Object.entries(want)) {
    const concepts = Object.values(BANK[sid]).flat();
    assert.equal(concepts.reduce((n, c) => n + c.i.length, 0), qs, sid + " questions");
    assert.equal(concepts.filter((c) => c.s === 3).length, s3, sid + " three-star concepts");
    const names = new Set(SUBJECTS.find((s) => s.id === sid).topics.map((t) => t.n));
    for (const t of Object.keys(BANK[sid])) assert.ok(names.has(t), "topic " + t);
    for (const c of concepts) for (const [q, a, b] of c.i) { assert.ok(q && a && /BCS|th|st|nd|rd/.test(b + "th"), q); assert.ok(!/BCS\)/.test(q + a)); }
    // each topic's questions equal its count-table total
    for (const t of SUBJECTS.find((s) => s.id === sid).topics) assert.equal((BANK[sid][t.n] || []).reduce((n, c) => n + c.i.length, 0), t.t, sid + " " + t.n);
  }
});

test("বাংলা-ইংরেজি বাদে সব বিষয়: প্রতিটি টপিক ও প্রতিটি বিসিএস-ঘরের প্রশ্ন সংখ্যা ছকের সঙ্গে মেলে", async () => {
  for (const sub of SUBJECTS.filter((s) => !s.id.startsWith("en-"))) {
    const { BANK: B } = await import(`../js/qb-${sub.id}.js`);
    assert.equal(Object.values(B).flat().reduce((n, c) => n + c.i.length, 0), sub.total, sub.id);
    for (const t of sub.topics) {
      const per = PAPERS.map(() => 0);
      for (const c of B[t.n] || []) for (const [q, a, b] of c.i) { assert.ok(q && a, q); assert.ok(!/[\u0980-\u09ff]ffi|◌|Ǫ/.test(q + a), q); const j = PAPERS.findIndex((p) => parseInt(p) === parseInt(b)); assert.ok(j >= 0, b); per[j]++; }
      assert.deepEqual(per, t.v.map((x) => x || 0), sub.id + " " + t.n);
    }
    for (const k of Object.keys(B)) assert.ok(sub.topics.some((t) => t.n === k), k);
  }
});

import { DECKS } from "../js/deck-data.js";
import { addPresetDeck } from "../js/tools-data.js";
test("তৈরি ডেক: দুবার যোগ করলে কার্ড দ্বিগুণ হয় না, প্রতিটি কার্ডের সীমা ঠিক", () => {
  const st = { decks: [], cards: [], settings: {} };
  for (const d of DECKS) {
    assert.ok(d.cards.length > 50);
    for (const [f, b] of d.cards) { assert.ok(f && b && f.length <= 400 && b.length <= 400, f); }
    const n = addPresetDeck(st, d); assert.equal(n, d.cards.length);
    assert.equal(addPresetDeck(st, d), 0);
  }
  assert.equal(st.decks.length, DECKS.length);
  const old = { decks: [{ id: "seed-bcs-words" }], cards: [{ id: "seed-bcs-words-0", deck: "seed-bcs-words" }], settings: {} };
  addPresetDeck(old, DECKS[0]);
  assert.ok(!old.decks.some((d) => d.id === "seed-bcs-words") && !old.cards.some((c) => c.deck === "seed-bcs-words"));
  assert.equal(new Set(st.cards.map((c) => c.id)).size, st.cards.length);
});
