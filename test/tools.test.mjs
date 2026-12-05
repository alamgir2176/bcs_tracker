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
