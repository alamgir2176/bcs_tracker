import test from "node:test";
import assert from "node:assert/strict";
import * as D from "../js/dict-data.js";
import * as H from "../js/habit-data.js";
import { checkShape } from "../js/store.js";

const at = (k) => new Date(k + "T10:00:00").getTime();

test("dictionary: local search ranks exact, prefix, then Bangla meaning", () => {
  const e = D.localEntries({ cards: [] });
  assert.ok(e.length >= 333);
  const r = D.searchLocal(e, "aba");
  assert.ok(r.length && r[0].word.toLowerCase().startsWith("aba"));
  assert.equal(D.searchLocal(e, "").length, 0);
  assert.ok(D.isLatinWord("abate") && !D.isLatinWord("হ্রাস") && !D.isLatinWord("a;b"));
});
test("dictionary: card back round-trips and saved words become local entries once", () => {
  const back = D.buildBack({ bn: "হ্রাস", pos: "v", def: "to lessen", syn: ["ease"], ant: ["grow"], ex: "The storm abated." });
  const p = D.parseBack(back);
  assert.deepEqual([p.bn, p.pos, p.def, p.syn, p.ant, p.ex], ["হ্রাস", "v", "to lessen", ["ease"], ["grow"], "The storm abated."]);
  const s = { decks: [], cards: [] };
  assert.ok(D.saveWord(s, { word: "ephemeral", bn: "ক্ষণস্থায়ী", pos: "adj", syn: ["brief"], ant: [], ex: "", def: "" }));
  assert.equal(D.saveWord(s, { word: "Ephemeral", bn: "x" }), null);
  assert.equal(s.decks.length, 1);
  assert.ok(D.localEntries(s).some((x) => x.word === "ephemeral" && x.src === "mine"));
  assert.ok(D.buildBack({ bn: "ক".repeat(500), def: "d".repeat(500) }).length <= 400);
});
test("dictionary: online parsing and failures", async () => {
  const json = [{ word: "abate", phonetic: "/əˈbeɪt/", meanings: [{ partOfSpeech: "verb", definitions: [{ definition: "to lessen", example: "It abated." }], synonyms: ["ease"], antonyms: ["grow"] }] }];
  const p = D.parseOnline(json);
  assert.deepEqual([p.word, p.syn, p.ant, p.meanings[0].defs[0].def], ["abate", ["ease"], ["grow"], "to lessen"]);
  assert.equal(D.parseOnline([]), null);
  // one source down, others answer: still a result
  const mix = async (u) => { if (u.includes("dictionaryapi")) throw new TypeError("blocked"); if (u.includes("wiktionary")) return { ok: true, status: 200, json: async () => ({ en: [{ partOfSpeech: "Noun", definitions: [{ definition: "a <b>gentle</b> wind", examples: ["<i>A zephyr.</i>"] }] }] }) }; return { ok: true, status: 200, json: async () => (u.includes("rel_syn") ? [{ word: "breeze" }] : []) }; };
  const m = await D.fetchOnline("zephyr", mix);
  assert.deepEqual([m.meanings[0].defs[0].def, m.meanings[0].defs[0].ex, m.syn], ["a gentle wind", "A zephyr.", ["breeze"]]);
  await assert.rejects(D.fetchOnline("x", async () => { throw new TypeError("blocked"); }));
  assert.equal(await D.fetchOnline("zzzz", async () => ({ status: 404, ok: false })), null);
  await assert.rejects(D.fetchOnline("x", async () => ({ status: 500, ok: false })));
  assert.equal(await D.fetchBn("abate", async () => ({ ok: true, json: async () => ({ responseStatus: 200, responseData: { translatedText: "হ্রাস পাওয়া" } }) })), "হ্রাস পাওয়া");
  assert.equal(await D.fetchBn("abate", async () => ({ ok: true, json: async () => ({ responseStatus: 200, responseData: { translatedText: "abate" } }) })), "");
  const gt = [[["ক্ষণস্থায়ী", "ephemeral"]], [["adjective", ["ক্ষণস্থায়ী", "অচিরস্থায়ী", "ephemeral"]]]];
  assert.equal(D.parseGt(gt), "ক্ষণস্থায়ী, অচিরস্থায়ী");
  assert.equal(await D.fetchBn("x", async (u) => (u.includes("googleapis") ? { ok: true, json: async () => gt } : { ok: false })), "ক্ষণস্থায়ী, অচিরস্থায়ী");
});
test("synonym lists drop notes and long phrases", () => {
  assert.deepEqual(D.tidy(["it", "he or she", "these other third-person pronouns (see \"Combined forms\")", "atomic number 2", "it", "x".repeat(30)]), ["it", "he or she"]);
});
test("habits: toggle, streak, best, rate, no future days", () => {
  const s = { habits: [] };
  const hb = H.addHabit(s, { title: "শব্দ", icon: "nope" }, at("2026-12-01"));
  assert.equal(hb.icon, "book");   // unknown icon falls back
  const now = at("2026-12-07");
  for (const k of ["2026-12-04", "2026-12-05", "2026-12-06"]) H.toggleDay(hb, k, now);
  assert.equal(H.streak(hb, now), 3);          // today not done yet: streak survives
  H.toggleDay(hb, "2026-12-07", now);
  assert.equal(H.streak(hb, now), 4);
  H.toggleDay(hb, "2026-12-07", now);
  assert.equal(H.isDone(hb, "2026-12-07"), false);
  H.toggleDay(hb, "2026-12-09", now);
  assert.equal(H.isDone(hb, "2026-12-09"), false);
  H.toggleDay(hb, "2026-12-01", now); H.toggleDay(hb, "2026-12-02", now);
  assert.equal(H.bestStreak(hb), 3 + 0 + 2 === 5 ? 3 : 3);
  assert.equal(H.lastDays(hb, 7, now).length, 7);
  assert.ok(H.rate(hb, 30, now) > 0 && H.rate(hb, 30, now) <= 1);
  assert.equal(H.addHabit(s, { title: "  " }), null);
  assert.equal(H.todayProgress(s, now).total, 1);
});
test("habits pass the cloud shape check", () => {
  const base = { v: 1, routines: [], exams: [], reads: {}, habits: [{ id: "a", title: "x", days: [] }] };
  assert.equal(checkShape(base), "");
  assert.notEqual(checkShape({ ...base, habits: {} }), "");
});
