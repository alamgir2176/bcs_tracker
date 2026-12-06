import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../js/store.js";
import * as T from "../js/tools-data.js";

const NOW = new Date(2026, 11, 5, 12, 0, 0).getTime();
const fresh = () => { const s = S.emptyState(NOW); S.stampState(s); return s; };

test("seeding adds samples once and only once", () => {
  const s = fresh();
  assert.equal(S.seedTools(s), true);
  assert.equal(S.seedTools(s), false);
  assert.equal(s.tasks.length, 3); assert.equal(s.notes.length, 1); assert.equal(s.roadmaps[0].steps.length, 5); assert.equal(s.countdowns.length, 1);
  assert.equal(S.checkShape(JSON.parse(JSON.stringify(s))), "");
});

test("two devices that seeded separately merge into one copy", () => {
  const a = fresh(), b = fresh();
  S.seedTools(a); S.seedTools(b);
  const m = S.mergeStates(a, b);
  assert.equal(m.tasks.length, 3); assert.equal(m.notes.length, 1);
});

test("a sample deleted on one device stays deleted after merging with a device that never synced", () => {
  const a = fresh(), b = fresh();
  S.seedTools(a); S.seedTools(b);
  a.tasks = a.tasks.filter((t) => t.id !== "seed-task-2"); S.stampState(a, NOW + 5000);
  const m = S.mergeStates(a, b);
  assert.equal(m.tasks.some((t) => t.id === "seed-task-2"), false);
  const m2 = S.mergeStates(b, a);
  assert.equal(m2.tasks.some((t) => t.id === "seed-task-2"), false);
});

test("edits to a note on two devices: the later edit wins, nothing is duplicated", () => {
  const a = fresh(); T.saveNote(a, "n1", { title: "x", body: "one" }, NOW); S.stampState(a, NOW);
  const b = JSON.parse(JSON.stringify(a));
  T.saveNote(a, "n1", { body: "from A" }, NOW + 1000); S.stampState(a, NOW + 1000);
  T.saveNote(b, "n1", { body: "from B" }, NOW + 2000); S.stampState(b, NOW + 2000);
  const m = S.mergeStates(a, b);
  assert.equal(m.notes.length, 1); assert.equal(m.notes[0].body, "from B");
});

test("tasks are grouped by date and priority", () => {
  const s = fresh();
  const mk = (title, due, prio = 0) => T.addTask(s, { title, due, prio }, NOW);
  mk("old", "2026-12-01"); mk("today", "2026-12-05"); mk("today-hi", "2026-12-05", 1); mk("later", "2026-12-20"); mk("none", null);
  const g = T.groupTasks(s, NOW);
  assert.deepEqual(g.overdue.map((t) => t.title), ["old"]);
  assert.deepEqual(g.today.map((t) => t.title), ["today-hi", "today"]);
  assert.equal(g.upcoming.length, 1); assert.equal(g.undated.length, 1);
  T.toggleTask(s, g.today[0].id, NOW);
  assert.equal(T.groupTasks(s, NOW).done.length, 1);
  assert.equal(T.dueNow(s, NOW).length, 2);
});

test("countdown maths", () => {
  const r = T.remaining({ date: "2026-12-08", time: "14:30" }, NOW);
  assert.equal(r.past, false); assert.equal(r.days, 3); assert.equal(r.hours, 2); assert.equal(r.mins, 30);
  assert.equal(T.remaining({ date: "2026-12-01" }, NOW).past, true);
  assert.equal(T.remaining({ date: "bad" }, NOW), null);
  const s = fresh(); s.countdowns = [{ id: "a", date: "2026-12-30", pinned: false }, { id: "b", date: "2027-02-01", pinned: true }, { id: "c", date: "2026-12-06" }];
  assert.equal(T.featuredCountdown(s, NOW).id, "b");
});

test("roadmap steps: add, move, progress", () => {
  const s = fresh();
  const r = T.addRoadmap(s, { title: "R", steps: [{ title: "a", date: "2026-12-01" }, { title: "b" }, { title: "c" }] }, NOW);
  assert.equal(r.steps.length, 3);
  assert.equal(T.moveStep(r, r.steps[2].id, -1), true); assert.equal(r.steps[1].title, "c");
  assert.equal(T.moveStep(r, r.steps[0].id, -1), false);
  r.steps[0].done = true;
  const p = T.roadProgress(r, NOW);
  assert.equal(p.done, 1); assert.equal(p.next.title, "c"); assert.equal(p.late, 0);
});

test("study sessions: validation, per day, per subject, streak", () => {
  const s = fresh();
  assert.equal(T.addSession(s, { mins: 0 }), null); assert.equal(T.addSession(s, { mins: 700 }), null);
  for (let i = 0; i < 3; i++) T.addSession(s, { mins: 30, subject: "bn-gram", at: NOW - i * 864e5 });
  T.addSession(s, { mins: 10, subject: "math", at: NOW });
  assert.equal(T.studyByDay(s, 3, NOW).map((d) => d.mins).join(), "30,30,40");
  assert.equal(T.studyBySubject(s, 30, NOW)[0].subject, "bn-gram");
  assert.equal(T.studyStreak(s, 20, NOW), 3);
  assert.equal(T.fmtMins(125), "2 ঘণ্টা 5 মিনিট");
});

test("shape check rejects oversized or broken tool data", () => {
  const s = JSON.parse(JSON.stringify(fresh()));
  assert.notEqual(S.checkShape({ ...s, tasks: [{ title: "no id" }] }), "");
  assert.notEqual(S.checkShape({ ...s, roadmaps: [{ id: "r", steps: "x" }] }), "");
  assert.notEqual(S.checkShape({ ...s, notes: [{ id: "n", body: "x".repeat(50000) }] }), "");
});

test("flashcards: deck, import, review schedule", () => {
  const s = fresh();
  const d = T.addDeck(s, "শব্দ", NOW);
  const r = T.importCards(s, d.id, "apple | আপেল\nbook\tবই\nbad line\n\ncat;বিড়াল", NOW);
  assert.deepEqual(r, { added: 3, skipped: 1 });
  assert.equal(T.dueCards(s, d.id, NOW).length, 3);
  const c = T.dueCards(s, d.id, NOW)[0];
  T.gradeCard(c, "good", NOW);
  assert.equal(c.box, 1); assert.equal(c.due, "2026-12-06");
  T.gradeCard(c, "easy", NOW + 864e5);
  assert.equal(c.box, 3); assert.equal(c.due, "2026-12-13");
  T.gradeCard(c, "again", NOW + 2 * 864e5);
  assert.equal(c.box, 0); assert.equal(c.lapses, 1); assert.equal(c.due, "2026-12-07");
  assert.equal(T.dueCards(s, d.id, NOW).length, 2);
  assert.equal(T.deckStats(s, d.id, NOW).total, 3);
  T.removeDeck(s, d.id); assert.equal(s.cards.length, 0);
});

test("new cards are capped per day, old ones come first", () => {
  const s = fresh(); const d = T.addDeck(s, "d", NOW);
  for (let i = 0; i < 30; i++) T.addCard(s, d.id, "f" + i, "b" + i, NOW);
  assert.equal(T.dueCards(s, d.id, NOW).length, 20);
  assert.equal(T.dueCards(s, d.id, NOW, 5).length, 5);
});

test("flashcard sync: a graded card on one device wins over the ungraded copy; a deck delete removes its cards", () => {
  const a = fresh(); const d = T.addDeck(a, "d", NOW); const c = T.addCard(a, d.id, "f", "b", NOW); S.stampState(a, NOW);
  const b = JSON.parse(JSON.stringify(a));
  T.gradeCard(a.cards[0], "good", NOW); S.stampState(a, NOW + 1000);
  const m = S.mergeStates(a, b);
  assert.equal(m.cards[0].box, 1);
  T.removeDeck(b, d.id); S.stampState(b, NOW + 5000);
  const m2 = S.mergeStates(a, b);
  assert.equal(m2.decks.length, 0); assert.equal(m2.cards.length, 0);
  assert.notEqual(S.checkShape({ ...JSON.parse(JSON.stringify(fresh())), cards: [{ id: "x", deck: "d", front: 5, back: "b" }] }), "");
});

test("flash sample deck is seeded once", () => {
  const s = fresh(); S.seedTools(s);
  assert.equal(s.decks.length, 1); assert.equal(s.cards.length, 333);
  assert.equal(new Set(s.cards.map((c) => c.front.toLowerCase())).size, 333);
  assert.ok(s.cards.every((c) => c.back.length < 400 && c.back.includes("সমার্থক:")));
  assert.equal(S.seedTools(s), false);
});

test("old 5-card sample deck is replaced by the GRE deck and tombstoned", () => {
  const s = fresh(); S.seedTools(s);
  s.settings.greSeeded = false;
  s.decks = [{ id: "seed-deck-1", title: "নমুনা", createdAt: 1 }];
  s.cards = [0, 1, 2].map((i) => ({ id: "seed-card-" + i, deck: "seed-deck-1", front: "x", back: "y", box: 0, due: "2026-01-01", reps: 0, lapses: 0, createdAt: 1 }));
  S.seedTools(s);
  assert.ok(!s.decks.some((d) => d.id === "seed-deck-1"));
  assert.equal(s.cards.filter((c) => c.deck === "seed-deck-1").length, 0);
  assert.ok(s.sync.tomb["deck:seed-deck-1"] && s.sync.tomb["card:seed-card-0"]);
  assert.equal(s.cards.length, 333);
});
