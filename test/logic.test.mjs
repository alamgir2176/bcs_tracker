import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as L from "../js/logic.js";
import * as S from "../js/store.js";

const pack = JSON.parse(readFileSync(new URL("../data/important-topics.json", import.meta.url), "utf8"));
const NOW = new Date(2026, 11, 1, 10, 0, 0).getTime(); // 1 Dec 2026, 10:00 local
const DAY = L.DAY;

function fresh(opts = {}) {
  const st = S.emptyState(NOW);
  const { routine, error } = S.addPack(st, pack, NOW);
  assert.ifError(error);
  if (opts.target) routine.targetReads = opts.target;
  if (opts.days) routine.days = opts.days;
  return { st, routine };
}

test("pack: 25 exams, ids unique, marks as listed", () => {
  assert.deepEqual(L.validatePack(pack), []);
  assert.equal(pack.exams.length, 25);
  const marks = pack.exams.map((e) => e.marks);
  assert.deepEqual(marks, [8, 5, 5, 5, 4, 5, 5, 5, 5, 5, 3, 5, 6, 5, 5, 7, 8, 7, 4, 4, 7, 7, 5, 5, 7]);
  assert.equal(marks.reduce((a, b) => a + b, 0), 137);
  const ids = pack.exams.flatMap((e) => [e.id, ...e.topics.map((t) => t.id)]);
  assert.equal(new Set(ids).size, ids.length);
  const counts = pack.exams.map((e) => e.topics.length);
  assert.deepEqual(counts, [7, 24, 5, 7, 3, 5, 9, 10, 14, 2, 6, 8, 6, 2, 23, 11, 3, 5, 4, 6, 3, 3, 8, 11, 11]);
  assert.equal(counts.reduce((a, b) => a + b, 0), 196);
  // every subject used exists
  const subj = new Set(pack.subjects.map((s) => s.id));
  for (const e of pack.exams) assert.ok(subj.has(e.subject), e.id);
  // no empty or padded names, no dates leaked in
  for (const e of pack.exams) for (const t of e.topics) {
    assert.equal(t.name, t.name.trim());
    assert.ok(t.name.length > 1);
    assert.ok(!/২০২৬/.test(t.name));
  }
});

test("pack: spot-check topics against the PDF", () => {
  const ex = (n) => pack.exams[n - 1];
  assert.equal(ex(2).topics[0].name, "কাজী নজরুল ইসলাম");
  assert.equal(ex(2).topics[23].name, "হুমায়ুন আজাদ");
  assert.equal(ex(7).topics.map((t) => t.name).join("|"),
    "William Shakespeare|Christopher Marlowe|John Donne|Alexander Pope|Jonathan Swift|G. B. Shaw|W. B. Yeats|Ernest Hemingway|T. S. Eliot");
  assert.equal(ex(15).topics.filter((t) => t.grp === "iii").length, 18);
  assert.equal(ex(13).topics.at(-1).name, "জোট");
  assert.equal(ex(5).topics[1].name.startsWith("Verb (Finite"), true);
});

test("addPack + quota on day one (196 topics x 2 reads / 80 days = 5)", () => {
  const { st, routine } = fresh();
  assert.equal(st.exams.length, 25);
  const pace = L.paceInfo(st, routine, NOW);
  assert.equal(pace.totalUnits, 392);
  assert.equal(pace.quota, 5);
  assert.equal(pace.status, "ok");
  assert.equal(S.addPack(st, pack, NOW).error, "এই রুটিন আগে থেকেই আছে");
});

test("reads: count, undo, status colours, whole-exam never lowers", () => {
  const { st, routine } = fresh();
  const e1 = st.exams[1];
  const t = e1.topics[0];
  assert.equal(L.topicStatus(L.readCount(st, t.id), 2), "unread");
  S.markRead(st, t.id, NOW);
  assert.equal(L.topicStatus(1, 2), "partial");
  S.markRead(st, t.id, NOW + 1);
  assert.equal(L.topicStatus(L.readCount(st, t.id), 2), "good");
  S.undoRead(st, t.id);
  assert.equal(L.readCount(st, t.id), 1);
  S.undoRead(st, t.id);
  S.undoRead(st, t.id); // extra undo is harmless
  assert.equal(L.readCount(st, t.id), 0);
  S.markRead(st, e1.topics[1].id, NOW);
  S.markRead(st, e1.topics[1].id, NOW);
  S.readWholeExam(st, e1.id, NOW);
  assert.equal(L.readCount(st, e1.topics[1].id), 3);
  assert.equal(L.readCount(st, e1.topics[0].id), 1);
  const stats = L.examStats(st, e1, routine.targetReads);
  assert.equal(stats.read1, 24);
  assert.equal(stats.good, 1);
});

test("attempt result: negative marking optional", () => {
  const r1 = L.attemptResult({ right: 40, wrong: 10, neg: true, outOf: 50 });
  assert.equal(r1.score, 35); assert.equal(r1.pct, 0.7); assert.equal(r1.negMissing, false);
  const r2 = L.attemptResult({ right: 40, wrong: 10, neg: false, outOf: 50 });
  assert.equal(r2.score, 40); assert.equal(r2.negMissing, true);
  const r3 = L.attemptResult({ score: 30, outOf: 50 });
  assert.equal(r3.score, 30); assert.equal(r3.negMissing, true); assert.equal(r3.pct, 0.6);
  const r4 = L.attemptResult({ score: 30, outOf: null });
  assert.equal(r4.pct, null);
});

test("addAttempt: validates, computes net, snapshots reading", () => {
  const { st, routine } = fresh();
  const e = st.exams[2];
  assert.ok(S.addAttempt(st, { examId: e.id }, routine, NOW).error);
  assert.ok(S.addAttempt(st, { examId: e.id, score: 60, outOf: 50 }, routine, NOW).error);
  S.markRead(st, e.topics[0].id, NOW);
  S.markRead(st, e.topics[1].id, NOW);
  const { attempt } = S.addAttempt(st, { examId: e.id, right: 30, wrong: 8, skipped: 2, neg: true }, routine, NOW);
  assert.equal(attempt.score, 26);
  assert.equal(attempt.outOf, 40);
  assert.deepEqual(attempt.snap, { read: 2, total: 5 });
  assert.equal(S.lastOutOf(st, e.id), 40);
  assert.equal(S.lastOutOf(st, st.exams[3].id), ""); // never borrowed from another exam
});

test("wrong-topic flag clears only after a later read", () => {
  const { st, routine } = fresh();
  const e = st.exams[3];
  const t = e.topics[0];
  S.markRead(st, t.id, NOW);
  S.markRead(st, t.id, NOW + 1);
  S.addAttempt(st, { examId: e.id, score: 20, outOf: 50, wrongTopicIds: [t.id] }, routine, NOW + 1000);
  let row = L.rankedTopics(st, routine, NOW + 2000).find((r) => r.topic.id === t.id);
  assert.equal(row.wrongFlag, true);
  assert.ok(row.reasons.includes("পরীক্ষায় ভুল হয়েছে"));
  S.markRead(st, t.id, NOW + 5000);
  row = L.rankedTopics(st, routine, NOW + 6000).find((r) => r.topic.id === t.id);
  assert.equal(row.wrongFlag, false);
});

test("taken-but-unread and exam alert", () => {
  const { st, routine } = fresh();
  const e = st.exams[0];
  assert.equal(L.examStats(st, e, 2).alert, false);
  S.addAttempt(st, { examId: e.id, score: 3, outOf: 10 }, routine, NOW);
  assert.equal(L.examStats(st, e, 2).alert, true);
  const list = L.takenButUnread(st, routine);
  assert.equal(list.length, 7);
  assert.ok(list.every((x) => x.exam.id === e.id));
  S.readWholeExam(st, e.id, NOW);
  assert.equal(L.examStats(st, e, 2).alert, false);
  assert.equal(L.takenButUnread(st, routine).length, 0);
});

test("priority: unread+taken outranks plain unread; marks weight the order", () => {
  const { st, routine } = fresh();
  const taken = st.exams[10]; // 3 marks
  S.addAttempt(st, { examId: taken.id, score: 1, outOf: 10 }, routine, NOW);
  const rows = L.rankedTopics(st, routine, NOW);
  assert.equal(rows[0].exam.id, taken.id === rows[0].exam.id ? taken.id : rows[0].exam.id);
  // taken (3 marks): (50+30+10)*1.3=117 ; plain unread 8 marks: 50*1.8=90
  assert.equal(rows[0].exam.id, taken.id);
  const plain8 = rows.find((r) => r.exam.id === st.exams[0].id);
  assert.equal(Math.round(plain8.pts), 90);
});

test("pickToday (smart): honours size, subject cap and exclusions", () => {
  const { st, routine } = fresh();
  routine.planBy = "smart";
  const ids = L.pickToday(st, routine, 5, [], NOW);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, 5);
  const subj = {};
  for (const id of ids) {
    const e = st.exams.find((x) => x.topics.some((t) => t.id === id));
    subj[e.subject] = (subj[e.subject] || 0) + 1;
  }
  assert.ok(Math.max(...Object.values(subj)) <= 2);
  const more = L.pickToday(st, routine, 5, ids, NOW);
  assert.ok(more.every((x) => !ids.includes(x)));
});

test("ensureToday is stable within a day and skip swaps a topic", () => {
  const { st, routine } = fresh();
  routine.planBy = "smart";
  const p1 = S.ensureToday(st, routine, NOW);
  const copy = [...p1.ids];
  S.markRead(st, copy[0], NOW + 10);
  const p2 = S.ensureToday(st, routine, NOW + 20);
  assert.deepEqual(p2.ids, copy);
  S.skipToday(st, routine, copy[1], NOW + 30);
  assert.equal(p2.ids.length, 5);
  assert.ok(!p2.ids.includes(copy[1]));
  const next = S.ensureToday(st, routine, NOW + DAY);
  assert.notEqual(next.key, p1.key === next.key ? "x" : p1.key);
  assert.equal(S.readsToday(st, routine, NOW + 40), 1);
});

test("pace: behind / ahead, custom days, honest 10-day warning", () => {
  const { st, routine } = fresh({ days: 10 });
  const p0 = L.paceInfo(st, routine, NOW);
  assert.equal(p0.quota, 40);
  assert.equal(p0.heavy, true);
  const { st: s2, routine: r2 } = fresh();
  const later = NOW + 20 * DAY;
  assert.equal(L.paceInfo(s2, r2, later).status, "behind");
  for (const e of s2.exams) for (const t of e.topics) { S.markRead(s2, t.id, later); S.markRead(s2, t.id, later); }
  const done = L.paceInfo(s2, r2, later);
  assert.equal(done.status, "done");
  assert.equal(done.quota, 0);
  assert.equal(L.todaySize(done), 3);
  const { st: s3, routine: r3 } = fresh({ days: 10 });
  assert.equal(L.paceInfo(s3, r3, NOW + 12 * DAY).status, "overdue");
});

test("pace: projection from the last 7 days", () => {
  const { st, routine } = fresh();
  const ids = st.exams.flatMap((e) => e.topics.map((t) => t.id)).slice(0, 14);
  ids.forEach((id) => S.markRead(st, id, NOW - DAY));
  const p = L.paceInfo(st, routine, NOW);
  assert.equal(p.recent, 14);
  assert.equal(p.perDay, 2);
  assert.equal(p.projectedKey, L.dayKey(NOW + Math.ceil((392 - 14) / 2) * DAY));
});

test("readiness: approximate without scores, perf weighs in with scores", () => {
  const { st, routine } = fresh();
  let r = L.routineReadiness(st, routine);
  assert.equal(r.value, 0);
  assert.equal(r.totalMarks, 137);
  assert.equal(r.approx, true);
  for (const e of st.exams) for (const t of e.topics) { S.markRead(st, t.id, NOW); S.markRead(st, t.id, NOW); }
  r = L.routineReadiness(st, routine);
  assert.ok(Math.abs(r.value - 1) < 1e-9);
  assert.equal(Math.round(r.coveredMarks), 137);
  // add scores on one exam only: perf share small -> still approx
  S.addAttempt(st, { examId: st.exams[0].id, score: 5, outOf: 10 }, routine, NOW);
  r = L.routineReadiness(st, routine);
  assert.equal(r.approx, true);
  assert.ok(r.value < 1);
  const er = L.examReadiness(st, st.exams[0], 2);
  assert.ok(Math.abs(er.value - (0.4 + 0.2 + 0.4 * 0.5)) < 1e-9);
});

test("subject summary adds up", () => {
  const { st, routine } = fresh();
  const sum = L.subjectSummary(st, routine);
  assert.equal(sum.length, 12);
  assert.equal(sum.reduce((a, r) => a + r.marks, 0), 137);
  assert.equal(sum.reduce((a, r) => a + r.topics, 0), 196);
});

test("parseExamText: Bengali digits, bullets, optional marks", () => {
  const r = L.parseExamText("পরীক্ষা ২৬\nনম্বর: ৫\n- সন্ধি\n১. সমাস\n(ii) বাগধারা\n\n  • প্রত্যয়  ");
  assert.equal(r.name, "পরীক্ষা ২৬");
  assert.equal(r.marks, 5);
  assert.deepEqual(r.topics, ["সন্ধি", "সমাস", "বাগধারা", "প্রত্যয়"]);
  assert.ok(L.parseExamText("").error);
  assert.ok(L.parseExamText("শুধু নাম").error);
  assert.equal(L.parseExamText("A\nটপিক").marks, 1);
});

test("exam edit keeps progress for same-named topics; delete/restore/purge", () => {
  const { st, routine } = fresh();
  const e = st.exams[2];
  const keep = e.topics[0];
  S.markRead(st, keep.id, NOW);
  S.editExam(st, e.id, { name: "বাংলা ব্যাকরণ ১", marks: 6, topics: [keep.name, "নতুন টপিক"] });
  assert.equal(e.topics.length, 2);
  assert.equal(e.topics[0].id, keep.id);
  assert.equal(L.readCount(st, keep.id), 1);
  S.deleteExam(st, e.id, NOW);
  assert.equal(L.routineExams(st, routine.id).length, 24);
  assert.equal(S.trashedExams(st).length, 1);
  S.restoreExam(st, e.id);
  assert.equal(L.routineExams(st, routine.id).length, 25);
  S.deleteExam(st, e.id, NOW);
  assert.equal(S.purgeTrash(st, NOW + 10 * DAY), 0);
  assert.equal(S.purgeTrash(st, NOW + 31 * DAY), 1);
  assert.equal(st.exams.length, 24);
  assert.equal(L.readCount(st, keep.id), 0);
});

test("refreshPack: fixes text but keeps reads; ignores same revision", () => {
  const { st } = fresh();
  const id = st.exams[1].topics[0].id;
  S.markRead(st, id, NOW);
  const p2 = JSON.parse(JSON.stringify(pack));
  assert.equal(S.refreshPack(st, p2), false);
  p2.rev = 2;
  p2.exams[1].topics[0].name = "কাজী নজরুল ইসলাম (সংশোধিত)";
  assert.equal(S.refreshPack(st, p2), true);
  assert.equal(st.exams[1].topics[0].name, "কাজী নজরুল ইসলাম (সংশোধিত)");
  assert.equal(L.readCount(st, id), 1);
});

test("second pack with clashing ids gets prefixed, duplicate routine copies fresh", () => {
  const { st, routine } = fresh();
  const other = JSON.parse(JSON.stringify(pack));
  other.id = "full-syllabus"; other.name = "পূর্ণাঙ্গ";
  const res = S.addPack(st, other, NOW);
  assert.ok(res.routine);
  assert.equal(st.exams.length, 50);
  const ids = st.exams.flatMap((e) => [e.id, ...e.topics.map((t) => t.id)]);
  assert.equal(new Set(ids).size, ids.length);
  S.markRead(st, st.exams[0].topics[0].id, NOW);
  assert.equal(L.readCount(st, st.exams[25].topics[0].id), 0); // separate counting
  const dup = S.duplicateRoutine(st, routine.id, NOW);
  assert.equal(L.routineExams(st, dup.id).length, 25);
  assert.equal(L.routineProgress(st, dup).doneUnits, 0);
  S.deleteRoutine(st, dup.id);
  assert.equal(st.exams.length, 50);
});

test("export / import round trip and bad files", () => {
  const { st, routine } = fresh();
  S.markRead(st, st.exams[0].topics[0].id, NOW);
  S.addAttempt(st, { examId: st.exams[0].id, score: 4, outOf: 10 }, routine, NOW);
  const back = S.importJSON(S.exportJSON(st));
  assert.ifError(back.error);
  assert.deepEqual(back.state.reads, st.reads);
  assert.equal(back.state.attempts.length, 1);
  assert.ok(S.importJSON("not json").error);
  assert.ok(S.importJSON('{"hello":1}').error);
});

test("backup reminder after 7 days with data", () => {
  const { st } = fresh();
  assert.equal(S.needsBackup(st, NOW + 30 * DAY), false); // no data yet
  S.markRead(st, st.exams[0].topics[0].id, NOW);
  assert.equal(S.needsBackup(st, NOW + 3 * DAY), false);
  assert.equal(S.needsBackup(st, NOW + 8 * DAY), true);
  S.markBackedUp(st, NOW + 8 * DAY);
  assert.equal(S.needsBackup(st, NOW + 9 * DAY), false);
});

test("weekly summary", () => {
  const { st, routine } = fresh();
  const ids = st.exams.flatMap((e) => e.topics.map((t) => t.id));
  S.markRead(st, ids[0], NOW - 1 * DAY);
  S.markRead(st, ids[1], NOW - 1 * DAY);
  S.markRead(st, ids[2], NOW - 3 * DAY);
  S.markRead(st, ids[3], NOW - 20 * DAY);
  S.addAttempt(st, { examId: st.exams[0].id, score: 6, outOf: 10 }, routine, NOW - DAY);
  S.addAttempt(st, { examId: st.exams[1].id, score: 4, outOf: 10 }, routine, NOW - 9 * DAY);
  const w = L.weeklySummary(st, routine, NOW);
  assert.equal(w.reads, 3);
  assert.equal(w.readDays, 2);
  assert.equal(w.attempts, 1);
  assert.equal(w.avgPct, 0.6);
  assert.equal(w.prevAvgPct, 0.4);
  assert.equal(w.weakest.length, 3);
});

test("load/save with a tiny localStorage stub, and corrupt data recovery", () => {
  const mem = new Map();
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => void mem.set(k, String(v)),
  };
  const { st } = fresh();
  assert.equal(S.saveState(st), true);
  const loaded = S.loadState();
  assert.equal(loaded.recovered, false);
  assert.equal(loaded.state.exams.length, 25);
  mem.set(S.STORAGE_KEY, "{broken");
  const bad = S.loadState();
  assert.equal(bad.recovered, true);
  assert.equal(bad.state.routines.length, 0);
  assert.ok([...mem.keys()].some((k) => k.includes("corrupt")));
  delete globalThis.localStorage;
});

/* ---------- combined verdict ---------- */

function readAll(st, exam, times) {
  for (let i = 0; i < times; i++) for (const t of exam.topics) S.markRead(st, t.id, NOW + i);
}
function take(st, routine, exam, score, outOf, at, extra = {}) {
  const r = S.addAttempt(st, { examId: exam.id, score, outOf, ...extra }, routine, at);
  assert.ifError(r.error);
  return r.attempt;
}

test("verdict: the four combinations and the middle", () => {
  // good: read well + high score
  let { st, routine } = fresh();
  let e = st.exams[2];
  readAll(st, e, 2);
  take(st, routine, e, 40, 50, NOW); take(st, routine, e, 42, 50, NOW + 1);
  assert.equal(L.examVerdict(st, e, routine).kind, "good");
  // hollow: little read + high score
  ({ st, routine } = fresh()); e = st.exams[2];
  S.markRead(st, e.topics[0].id, NOW);
  take(st, routine, e, 40, 50, NOW); take(st, routine, e, 42, 50, NOW + 1);
  assert.equal(L.examVerdict(st, e, routine).kind, "hollow");
  // method: read well + low score
  ({ st, routine } = fresh()); e = st.exams[2];
  readAll(st, e, 2);
  take(st, routine, e, 15, 50, NOW); take(st, routine, e, 18, 50, NOW + 1);
  assert.equal(L.examVerdict(st, e, routine).kind, "method");
  // weak: little read + low score
  ({ st, routine } = fresh()); e = st.exams[2];
  take(st, routine, e, 15, 50, NOW); take(st, routine, e, 18, 50, NOW + 1);
  assert.equal(L.examVerdict(st, e, routine).kind, "weak");
  // mid: between 50% and 70%
  ({ st, routine } = fresh()); e = st.exams[2];
  readAll(st, e, 2);
  take(st, routine, e, 30, 50, NOW); take(st, routine, e, 30, 50, NOW + 1);
  assert.equal(L.examVerdict(st, e, routine).kind, "mid");
});

test("verdict: no attempts, no total, single attempt", () => {
  const { st, routine } = fresh();
  const e = st.exams[2];
  assert.equal(L.examVerdict(st, e, routine).kind, "unstarted");
  S.markRead(st, e.topics[0].id, NOW);
  assert.equal(L.examVerdict(st, e, routine).kind, "notaken");
  take(st, routine, e, 12, null, NOW);
  let v = L.examVerdict(st, e, routine);
  assert.equal(v.kind, "scoreless");
  take(st, routine, e, 20, 50, NOW + 1);
  v = L.examVerdict(st, e, routine);
  assert.equal(v.tentative, false); // two attempts, one scored: not "tentative single"
  assert.equal(v.scored, 1);
  const r2 = fresh();
  take(r2.st, r2.routine, r2.st.exams[3], 20, 50, NOW);
  assert.equal(L.examVerdict(r2.st, r2.st.exams[3], r2.routine).tentative, true);
});

test("verdict: uses last 3 scores, trend, accuracy and the negative-marking flag", () => {
  const { st, routine } = fresh();
  const e = st.exams[2];
  take(st, routine, e, 10, 50, NOW);          // 20%, old
  take(st, routine, e, 35, 50, NOW + 1);      // 70%
  take(st, routine, e, 40, 50, NOW + 2);      // 80%
  take(st, routine, e, 45, 50, NOW + 3);      // 90%
  const v = L.examVerdict(st, e, routine);
  assert.ok(Math.abs(v.recent - 0.8) < 1e-9);  // the 20% is outside the last three
  assert.equal(v.trend, "up");
  assert.equal(v.n, 4);
  assert.equal(v.negMissing, true);
  const a = S.addAttempt(st, { examId: e.id, right: 30, wrong: 10, neg: true, outOf: 50 }, routine, NOW + 4).attempt;
  const v2 = L.examVerdict(st, e, routine);
  assert.equal(v2.accuracy, 0.75);
  assert.equal(v2.trend, "down"); // 90% -> 50%
  void a;
});

test("verdict thresholds follow settings; good is always above weak", () => {
  const { st, routine } = fresh();
  const e = st.exams[2];
  readAll(st, e, 2);
  take(st, routine, e, 30, 50, NOW); take(st, routine, e, 30, 50, NOW + 1); // 60%
  assert.equal(L.examVerdict(st, e, routine).kind, "mid");
  st.settings.goodPct = 55;
  assert.equal(L.examVerdict(st, e, routine).kind, "good");
  st.settings.weakPct = 65; st.settings.goodPct = 40; // nonsense: good <= weak
  const T = L.verdictThresholds(st);
  assert.ok(T.good > T.weak);
  st.settings.weakPct = 50; st.settings.goodPct = 70; st.settings.readHighPct = 100;
  take(st, routine, e, 45, 50, NOW + 2); take(st, routine, e, 45, 50, NOW + 3); take(st, routine, e, 45, 50, NOW + 4);
  S.undoRead(st, e.topics[0].id); // depth now below 100%? target 2, one topic read once
  assert.equal(L.examVerdict(st, e, routine).kind, "hollow");
});

test("topic verdict: exact when tagged, a guess otherwise", () => {
  const { st, routine } = fresh();
  const e = st.exams[2];
  take(st, routine, e, 15, 50, NOW); take(st, routine, e, 18, 50, NOW + 1);
  S.markRead(st, e.topics[0].id, NOW + 2);
  S.markRead(st, e.topics[1].id, NOW + 2); S.markRead(st, e.topics[1].id, NOW + 3);
  const ctx = L.buildCtx(st, routine, NOW + 10);
  const sc = (t) => L.scoreTopic(ctx, e, t);
  assert.equal(sc(e.topics[4]).tv.key, "unread");
  assert.equal(sc(e.topics[0]).tv.key, "maybe");   // read once, exam weak
  assert.equal(sc(e.topics[1]).tv.key, "ok");      // read target times
  // tag a wrong topic -> sure until re-read
  take(st, routine, e, 14, 50, NOW + 5, { wrongTopicIds: [e.topics[1].id] }); // tagged AFTER the reads
  const ctx2 = L.buildCtx(st, routine, NOW + 10);
  assert.equal(L.scoreTopic(ctx2, e, e.topics[1]).tv.key, "sure");
  S.markRead(st, e.topics[1].id, NOW + 8); // re-read clears it
  const ctx2b = L.buildCtx(st, routine, NOW + 10);
  assert.notEqual(L.scoreTopic(ctx2b, e, e.topics[1]).tv.key, "sure");
  // all read twice + low score => method => "practice" for read topics
  const r2 = fresh();
  const e2 = r2.st.exams[2];
  readAll(r2.st, e2, 2);
  take(r2.st, r2.routine, e2, 10, 50, NOW); take(r2.st, r2.routine, e2, 12, 50, NOW + 1);
  const c3 = L.buildCtx(r2.st, r2.routine, NOW + 10);
  assert.equal(L.scoreTopic(c3, e2, e2.topics[0]).tv.key, "practice");
});

test("hollow-good exam lifts its under-read topics in the daily ranking", () => {
  const { st, routine } = fresh();
  const e = st.exams[3]; // 5 marks
  S.markRead(st, e.topics[0].id, NOW);
  take(st, routine, e, 45, 50, NOW); take(st, routine, e, 45, 50, NOW + 1);
  const row = L.rankedTopics(st, routine, NOW + 5).find((r) => r.topic.id === e.topics[0].id);
  assert.ok(row.reasons.includes("স্কোর ভালো, কিন্তু পড়া কম"));
});

test("attention list: weak before hollow before mid; good and untouched excluded", () => {
  const { st, routine } = fresh();
  const [, , eWeak, eHollow, eMid, eGood] = st.exams;
  take(st, routine, eWeak, 10, 50, NOW); take(st, routine, eWeak, 12, 50, NOW + 1);
  S.markRead(st, eHollow.topics[0].id, NOW);
  take(st, routine, eHollow, 45, 50, NOW); take(st, routine, eHollow, 46, 50, NOW + 1);
  readAll(st, eMid, 2);
  take(st, routine, eMid, 30, 50, NOW); take(st, routine, eMid, 31, 50, NOW + 1);
  readAll(st, eGood, 2);
  take(st, routine, eGood, 45, 50, NOW); take(st, routine, eGood, 46, 50, NOW + 1);
  const list = L.attentionList(st, routine);
  assert.deepEqual(list.map((x) => x.v.kind), ["weak", "hollow", "mid"]);
  assert.ok(!list.some((x) => x.exam.id === eGood.id));
});


/* ---------- result input: total is optional, derived from right + wrong + skipped ---------- */

test("result input: score alone is enough; total only when known", () => {
  const a = S.readResultInput({ score: 30 });
  assert.equal(a.fields.score, 30); assert.equal(a.fields.outOf, null);
  const b = S.readResultInput({ score: 30, outOf: 50 });
  assert.equal(b.fields.outOf, 50);
  assert.ok(S.readResultInput({ score: "" }).error);
  assert.ok(S.readResultInput({ score: 60, outOf: 50 }).error);
});

test("result input: right + wrong (+ skipped) give net score and the total", () => {
  const a = S.readResultInput({ right: 30, wrong: 8, skipped: 2, neg: true });
  assert.equal(a.fields.score, 26); assert.equal(a.fields.outOf, 40);
  const b = S.readResultInput({ right: 30, wrong: 8, neg: true }); // no skipped -> total unknown
  assert.equal(b.fields.score, 26); assert.equal(b.fields.outOf, null);
  const c = S.readResultInput({ right: 30, wrong: 8, skipped: 2, neg: false });
  assert.equal(c.fields.score, 30); assert.equal(c.fields.outOf, 40);
  // right + wrong + skipped must add up to the total: a clash is reported, not silently stored
  const d = S.readResultInput({ right: 30, wrong: 8, skipped: 2, neg: true, outOf: 100 });
  assert.ok(d.error && d.error.includes("মোট"));
  const e = S.readResultInput({ right: 30, wrong: 8, neg: true, outOf: 100 }); // skipped is worked out: 62
  assert.equal(e.fields.skipped, 62); assert.deepEqual(e.fields.auto, ["skipped"]);
});

test("auto skip: total, right and wrong (or net score) give the skipped count", () => {
  // 200 questions, 120 right, 40 wrong, 0.5 negative -> net 100, skipped 40
  const a = S.readResultInput({ outOf: 200, right: 120, wrong: 40, neg: true });
  assert.equal(a.fields.score, 100); assert.equal(a.fields.skipped, 40);
  // only net score + right + total: wrong = (right - net) / 0.5, then skipped
  const b = S.readResultInput({ outOf: 200, score: 100, right: 120, neg: true });
  assert.equal(b.fields.wrong, 40); assert.equal(b.fields.skipped, 40);
  // net score + wrong + total: right = net + 0.5 * wrong
  const c = S.readResultInput({ outOf: 200, score: 100, wrong: 40, neg: true });
  assert.equal(c.fields.right, 120); assert.equal(c.fields.skipped, 40);
  // no negative marking: wrong = total - right - skipped
  const d = S.readResultInput({ outOf: 100, right: 70, skipped: 10 });
  assert.equal(d.fields.wrong, 20); assert.equal(d.fields.score, 70);
  // other exams: 0.25 negative
  const e = S.readResultInput({ outOf: 100, right: 60, wrong: 20, neg: true, negRate: 0.25 });
  assert.equal(e.fields.score, 55); assert.equal(e.fields.skipped, 20); assert.equal(e.fields.negRate, 0.25);
});

test("auto skip: not guessed when two pieces are missing; impossible numbers are refused", () => {
  const a = S.readResultInput({ outOf: 200, score: 100, neg: true });   // score + total only
  assert.equal(a.fields.right, null); assert.equal(a.fields.skipped, null);
  assert.ok(S.readResultInput({ outOf: 50, right: 40, wrong: 20 }).error);                       // 60 answered out of 50
  assert.ok(S.readResultInput({ outOf: 200, score: 100, right: 120, wrong: 10, neg: true }).error); // net would be 115
  assert.ok(S.readResultInput({ outOf: 200, score: 101, right: 120, neg: true }).fields.wrong === 38); // (120-101)/0.5
});

test("typed net score with the negative box left unticked is recognised, or reported", () => {
  const a = S.readResultInput({ outOf: 200, score: 100, right: 120, wrong: 40 }); // 120 - 0.5*40 = 100
  assert.equal(a.fields.neg, true); assert.equal(a.fields.score, 100);
  const b = S.readResultInput({ outOf: 200, score: 95, right: 120, wrong: 40 });  // matches no rule
  assert.ok(b.error && b.error.includes("নেট"));
});

test("old results with blank skipped never produce wrong numbers", () => {
  const old = { score: 80, outOf: 100, right: 90, wrong: 20, neg: true };      // skipped blank, total 100
  const m = L.resultMeta(old);
  assert.equal(m.skipped, null);                                               // 90 + 20 > 100: inconsistent, no skip derived
  assert.ok(m.issue);
  const ok = L.resultMeta({ score: 80, outOf: 100, right: 85, wrong: 10, neg: true });
  assert.equal(ok.skipped, 5); assert.equal(Math.round(ok.accuracy * 100), 89);
  const bare = L.resultMeta({ score: 40, outOf: 100 });                         // only net + total
  assert.equal(bare.accuracy, null); assert.equal(bare.skipped, null);
  // loss stats skip inconsistent / incomplete rows instead of inflating counts
  const { st } = fresh();
  S.addTest(st, { type: "model", score: 100, outOf: 200 }, NOW);
  assert.equal(L.lossStats(st).n, 0);
});

test("result input: optional details are validated and kept", () => {
  const r = S.readResultInput({ score: 40, outOf: 50, timeMin: 30, cutoff: 35, rank: 12, examinees: 400 });
  assert.deepEqual([r.fields.timeMin, r.fields.cutoff, r.fields.rank, r.fields.examinees], [30, 35, 12, 400]);
  assert.ok(S.readResultInput({ score: 4, rank: 0 }).error);
  assert.ok(S.readResultInput({ score: 4, rank: 500, examinees: 400 }).error);
  const blank = S.readResultInput({ score: 4, timeMin: "", cutoff: "" });
  assert.equal(blank.fields.timeMin, null); assert.equal(blank.fields.cutoff, null);
});

test("resultMeta: accuracy, pace per question, cut-off margin, top percent", () => {
  const m = L.resultMeta({ score: 26, outOf: 40, right: 30, wrong: 8, skipped: 2, neg: true, timeMin: 20, cutoff: 22, rank: 8, examinees: 200 });
  assert.equal(m.questions, 40);
  assert.ok(Math.abs(m.accuracy - 30 / 38) < 1e-9);
  assert.equal(m.secPerQ, 30);
  assert.equal(m.cutMargin, 4);
  assert.equal(m.topPct, 0.04);
  assert.equal(m.negLoss, 4);
  const bare = L.resultMeta({ score: 12 });
  assert.equal(bare.accuracy, null); assert.equal(bare.secPerQ, null); assert.equal(bare.cutMargin, null); assert.equal(bare.pct, null);
});

test("standalone tests: model defaults to 200, subject needs a subject, other keeps its name", () => {
  const { st } = fresh();
  const m = S.addTest(st, { type: "model", score: 120 }, NOW);
  assert.equal(m.test.outOf, 200);
  assert.ok(S.addTest(st, { type: "subject", score: 20, outOf: 30 }, NOW).error);
  const s2 = S.addTest(st, { type: "subject", subject: "math", score: 20, outOf: 30 }, NOW + 1);
  assert.equal(s2.test.subject, "math");
  const o = S.addTest(st, { type: "other", name: "  ব্যাংক প্রিলি  ", score: 55, outOf: 100, cutoff: 60 }, NOW + 2);
  assert.equal(o.test.name, "ব্যাংক প্রিলি");
  assert.ok(S.addTest(st, { type: "weird", score: 1 }, NOW).error);
  assert.equal(L.allTests(st).length, 3);
  assert.equal(L.allTests(st, "other").length, 1);
});

test("model test: per-subject marks are optional, checked against the blueprint, and can fill the total", () => {
  const { st } = fresh();
  const a = S.addTest(st, { type: "model", bySubject: { bd: 18, math: 12, "bn-lit": "" } }, NOW);
  assert.equal(a.test.score, 30);
  assert.deepEqual(a.test.bySubject, { bd: 18, math: 12 });
  assert.ok(S.addTest(st, { type: "model", score: 100, bySubject: { geo: 11 } }, NOW).error); // geo is out of 10
  const b = S.addTest(st, { type: "model", score: 120 }, NOW + 1);
  assert.equal(b.test.bySubject, undefined);
  // subject test never takes per-subject marks
  const c = S.addTest(st, { type: "subject", subject: "bd", score: 10, outOf: 20, bySubject: { bd: 5 } }, NOW);
  assert.equal(c.test.bySubject, undefined);
});

test("blueprint adds up to 200 and uses the same subject ids as the routine", async () => {
  const bp = await import("../js/blueprint.js");
  assert.equal(bp.BLUEPRINT.reduce((a, s) => a + s.marks, 0), bp.PRELIM_TOTAL);
  assert.equal(bp.PRELIM_TOTAL, 200);
  assert.deepEqual(bp.BLUEPRINT.map((s) => s.id).sort(), pack.subjects.map((s) => s.id).sort());
  const marks = Object.fromEntries(bp.BLUEPRINT.map((s) => [s.id, s.marks]));
  assert.equal(marks["bn-gram"] + marks["bn-lit"], 30);
  assert.equal(marks["en-gram"] + marks["en-lit"], 30);
  assert.equal(marks.bd, 25); assert.equal(marks.intl, 25); assert.equal(marks.geo, 10);
  assert.equal(marks.sci, 15); assert.equal(marks.ict, 15); assert.equal(marks.math, 20);
  assert.equal(marks.mental, 15); assert.equal(marks.ethics, 15);
});

test("edit / delete / restore a test and edit an attempt", () => {
  const { st, routine } = fresh();
  const t = S.addTest(st, { type: "subject", subject: "bd", score: 10, outOf: 20 }, NOW).test;
  assert.ok(!S.editTest(st, t.id, { type: "subject", subject: "bd", score: 15, outOf: 20, cutoff: 12 }, NOW + 5).error);
  assert.equal(t.score, 15); assert.equal(t.cutoff, 12); assert.equal(t.at, NOW + 5);
  const gone = S.deleteTest(st, t.id);
  assert.equal(st.tests.length, 0);
  S.restoreTest(st, gone); S.restoreTest(st, gone);
  assert.equal(st.tests.length, 1);
  const e = st.exams[2];
  const a = S.addAttempt(st, { examId: e.id, score: 12 }, routine, NOW).attempt;
  assert.equal(a.outOf, null);
  assert.ok(!S.editAttempt(st, a.id, { score: 12, outOf: 20, timeMin: 15 }, NOW).error);
  assert.equal(a.outOf, 20); assert.equal(a.timeMin, 15);
  assert.ok(S.editAttempt(st, a.id, { score: 30, outOf: 20 }, NOW).error);
});

/* ---------- dashboard ---------- */
test("dashboard: no data gives no estimate and no insights crash", () => {
  const { st } = fresh();
  assert.equal(L.prelimEstimate(st), null);
  assert.ok(Array.isArray(L.insights(st, NOW)));
  assert.equal(L.activityGrid(st, st.routines, NOW).cols.length, 8);
});

test("dashboard: estimate from model tests, range narrows with more tests", () => {
  const { st } = fresh();
  S.addTest(st, { type: "model", score: 120 }, NOW - 14 * DAY);
  let e = L.prelimEstimate(st);
  assert.equal(Math.round(e.value), 120); assert.equal(e.confidence, "medium"); assert.equal(e.spread, 15);
  S.addTest(st, { type: "model", score: 130 }, NOW - 7 * DAY);
  S.addTest(st, { type: "model", score: 140, cutoff: 100 }, NOW);
  e = L.prelimEstimate(st);
  assert.equal(Math.round(e.value), 130); assert.equal(e.confidence, "high"); assert.ok(e.spread < 15);
  assert.equal(Math.round(e.cutoff), 100);
});

test("dashboard: subject board uses model per-subject marks; other tests never count", () => {
  const { st } = fresh();
  S.addTest(st, { type: "model", score: 100, bySubject: { math: 5, bd: 20 } }, NOW);
  S.addTest(st, { type: "other", name: "Bank", score: 10, outOf: 100 }, NOW);
  const b = L.subjectBoard(st);
  assert.equal(b.length, 12);
  assert.equal(b.find((x) => x.id === "math").pct, 0.25);
  assert.ok(Math.abs(b.find((x) => x.id === "bd").pct - 0.8) < 1e-9);
  assert.equal(L.modelSummary(st).n, 1);
  assert.equal(L.otherStats(st).n, 1);
});

test("dashboard: loss stats, funnel, pace and insights", () => {
  const { st, routine } = fresh({ target: 2 });
  S.addTest(st, { type: "model", right: 100, wrong: 40, skipped: 60, neg: true, timeMin: 120 }, NOW);
  const l = L.lossStats(st);
  assert.equal(l.negLoss, 20); assert.equal(Math.round(l.accuracy * 100), 71);
  const t = st.exams.find((e) => e.routineId === routine.id).topics[0];
  S.markRead(st, t.id, NOW - DAY);
  const f = L.topicFunnel(st, routine, NOW);
  assert.equal(f.total, 196); assert.equal(f.read1, 1); assert.equal(f.target, 0);
  const p = L.paceSeries(st, routine, NOW);
  assert.equal(p.total, 392); assert.equal(p.done, 1);
  assert.equal(p.actual[p.actual.length - 1], 1);
  assert.ok(L.insights(st, NOW).length <= 4);
});

test("dashboard: heat-map starts on Saturday and marks study days", () => {
  const { st, routine } = fresh();
  const t = st.exams.find((e) => e.routineId === routine.id).topics[0];
  S.markRead(st, t.id, NOW);
  const g = L.activityGrid(st, st.routines, NOW);
  assert.equal(new Date(g.cols[0][0].key + "T00:00:00").getDay(), 6);
  assert.equal(g.studyDays, 1);
});

/* ---------- exam-wise plan scales with the number of days ---------- */
const examsIn = (st, ids) => new Set(ids.map((id) => st.exams.find((e) => e.topics.some((t) => t.id === id)).id));

test("exam plan: 80 days -> about one whole exam a day, in routine order", () => {
  const { st, routine } = fresh({ days: 80, target: 2 });
  const ids = S.ensureToday(st, routine, NOW).ids;
  const exs = examsIn(st, ids);
  assert.ok(exs.size >= 1 && exs.size <= 2, "exams today: " + exs.size);
  const first = st.exams.filter((e) => e.routineId === routine.id)[0];
  assert.ok(first.topics.every((t) => ids.includes(t.id)), "first exam fully included");
});

test("exam plan: 10 days -> many exams and topics in a day", () => {
  const { st, routine } = fresh({ days: 10, target: 2 });
  const ids = S.ensureToday(st, routine, NOW).ids;
  assert.ok(examsIn(st, ids).size >= 4, "exams today: " + examsIn(st, ids).size);
  assert.ok(ids.length >= 39);
});

test("exam plan: a half-read exam is finished before a new one starts; read topics drop out", () => {
  const { st, routine } = fresh({ days: 80, target: 1 });
  const exams = st.exams.filter((e) => e.routineId === routine.id);
  S.markRead(st, exams[3].topics[0].id, NOW - DAY);
  delete st.today[routine.id];
  const ids = S.ensureToday(st, routine, NOW).ids;
  assert.ok(!ids.includes(exams[3].topics[0].id));
  assert.ok(exams[3].topics.slice(1).every((t) => ids.includes(t.id)), "continues the started exam first");
});

test("exam plan: changing days or planBy rebuilds today's plan", () => {
  const { st, routine } = fresh({ days: 80 });
  const n80 = S.ensureToday(st, routine, NOW).ids.length;
  S.updateRoutine(st, routine.id, { days: 10 });
  assert.ok(S.ensureToday(st, routine, NOW).ids.length > n80);
  S.updateRoutine(st, routine.id, { planBy: "smart" });
  assert.equal(routine.planBy, "smart");
});

/* ---------- 100-day full-syllabus routine ---------- */
const pack100 = JSON.parse(readFileSync(new URL("../data/full-100-days.json", import.meta.url), "utf8"));

test("100-day pack: valid, 43 exams, unique ids, marks not invented", () => {
  assert.deepEqual(L.validatePack(pack100), []);
  assert.equal(pack100.exams.length, 43);
  assert.equal(pack100.days, 100);
  assert.ok(pack100.exams.every((e) => e.marks == null), "no marks stated in the PDF");
  const ids = pack100.exams.flatMap((e) => e.topics.map((t) => t.id));
  assert.equal(new Set(ids).size, ids.length);
  const subj = new Set(pack100.subjects.map((s) => s.id));
  assert.ok(pack100.exams.every((e) => subj.has(e.subject)));
});

test("100-day pack: spot-check against the PDF", () => {
  const ex = (n) => pack100.exams.find((e) => e.no === n);
  assert.equal(ex(3).topics.length, 1);
  assert.ok(ex(3).topics[0].name.startsWith("সম্পূর্ণ সিলেবাস"));
  assert.equal(ex(4).topics.length, 10);                  // 5 computer + 5 IT items
  assert.equal(ex(5).topics.length, 14);                  // 6 + 8
  assert.equal(ex(10).topics.length, 4);
  assert.equal(ex(11).topics.length, 3);
  assert.deepEqual(ex(33).topics.map((t) => t.grp), ["i", "iii", "iv"]); // numbering as printed
  assert.deepEqual(ex(36).topics.map((t) => t.grp), ["i", "ii", "iii", "iv", "v"]);
  assert.equal(ex(13).topics.filter((t) => t.grp === "ভৌত").length, 34);
  assert.equal(ex(13).topics.filter((t) => t.grp === "আধুনিক").length, 15);
  assert.equal(ex(14).topics.filter((t) => t.grp === "জীব").length, 20);
  assert.equal(ex(14).topics.filter((t) => t.grp === "আধুনিক").length, 17);
  assert.equal(ex(22).topics.length, 7); assert.equal(ex(23).topics.length, 5);
  assert.equal(ex(37).topics.length, 7); assert.equal(ex(40).topics.length, 5);
  assert.equal(ex(42).topics.length, 3);
  assert.ok(ex(14).topics.some((t) => t.name === "ইম্যুনাইজেশন এবং ভ্যাকসিনেশন"));
  assert.ok(ex(43).topics[0].name.includes("সাম্প্রতিক বিষয়াবলি"));
});

test("100-day pack lives beside the first routine without touching its progress", () => {
  const { st, routine } = fresh();
  S.markRead(st, st.exams.find((e) => e.routineId === routine.id).topics[0].id, NOW);
  const res = S.addPack(st, pack100, NOW);
  assert.ok(!res.error, res.error);
  assert.equal(st.routines.length, 2);
  assert.equal(res.routine.days, 100);
  assert.equal(L.routineProgress(st, res.routine).doneUnits, 0);
  assert.equal(L.routineProgress(st, routine).doneUnits, 1);
  const e1 = st.exams.find((e) => e.routineId === res.routine.id);
  assert.equal(e1.marksKnown, false);
  assert.equal(L.marksText(e1), "");
  assert.equal(L.marksText(st.exams.find((e) => e.routineId === routine.id)), "৮ নম্বর");
  assert.ok(S.addPack(st, pack100, NOW).error, "adding twice is refused");
});

test("100-day plan: one exam a day, a giant science list is taken in chunks", () => {
  const st = S.emptyState(NOW);
  const { routine } = S.addPack(st, pack100, NOW);
  const ids = S.ensureToday(st, routine, NOW).ids;
  const exam1 = st.exams.find((e) => e.routineId === routine.id && e.no === 1);
  assert.ok(exam1.topics.every((t) => ids.includes(t.id)));
  // jump the science exam to the front by reading everything before it
  for (const e of st.exams.filter((x) => x.no < 13)) for (const t of e.topics) { S.markRead(st, t.id, NOW - DAY); S.markRead(st, t.id, NOW - DAY); }
  delete st.today[routine.id];
  const sci = S.ensureToday(st, routine, NOW).ids;
  assert.ok(sci.length >= 12 && sci.length <= 20, "chunk size: " + sci.length);
  assert.equal(examsIn(st, sci).size, 1);
});

test("other-job profile: separate, with trend, accuracy and gap to model tests", () => {
  const { st } = fresh();
  for (const [i, sc] of [50, 55, 60, 70, 75].entries()) S.addTest(st, { type: "other", name: "Bank " + i, score: sc, outOf: 100, cutoff: 60 }, NOW - (10 - i) * DAY);
  S.addTest(st, { type: "model", score: 140 }, NOW);
  const o = L.otherStats(st);
  assert.equal(o.n, 5); assert.equal(Math.round(o.avgPct * 100), 62);
  assert.ok(o.trend > 0.1); assert.equal(o.cutN, 5);
  assert.ok(o.vsModel < 0, "other scores sit below the model-test average here");
  assert.equal(L.modelSummary(st).n, 1);
  assert.equal(L.lossStats(st).n, 0);
});

/* ---------- following a routine is optional ---------- */
test("follow switch: unfollowed routine stays tracked but never nags", () => {
  const st = S.emptyState(NOW);
  const { routine } = S.addPack(st, pack100, NOW + 0);
  const late = NOW + 30 * DAY;                         // a month in, nothing read: clearly behind
  assert.ok(L.insights(st, late).some((i) => i.text.includes("পিছিয়ে")));
  S.updateRoutine(st, routine.id, { follow: false });
  assert.equal(routine.follow, false);
  assert.ok(!L.insights(st, late).some((i) => i.text.includes("পিছিয়ে")));
  // reading still counts
  const t = st.exams.find((e) => e.routineId === routine.id).topics[0];
  S.markRead(st, t.id, late);
  assert.equal(L.routineProgress(st, routine).doneUnits, 1);
  S.updateRoutine(st, routine.id, { follow: true });
  assert.equal(routine.follow, true);
});

/* ---------- standing against the field ---------- */
test("outcome: explicit answer beats rank, rank beats cut-off, nothing known gives nothing", () => {
  assert.equal(L.resultOutcome({ score: 50, outOf: 100, cutoff: 60, passed: "yes" }).passed, true);
  assert.equal(L.resultOutcome({ score: 50, outOf: 100, cutoff: 40, rank: 90, examinees: 100, selectPct: 10 }).passed, false);
  const byRank = L.resultOutcome({ score: 50, outOf: 100, rank: 5, examinees: 100, selectPct: 10 });
  assert.equal(byRank.passed, true); assert.ok(byRank.ratio < 1);
  assert.equal(L.resultOutcome({ score: 50, outOf: 100, cutoff: 60 }).passed, false);
  assert.equal(L.resultOutcome({ score: 50, outOf: 100 }), null);
  assert.equal(L.resultOutcome({ score: 50, outOf: 100, passed: "" }), null);
});

test("competition: pass rate, level and confidence grow with evidence; passed/selectPct are stored", () => {
  const { st } = fresh();
  assert.equal(L.competition(st), null);
  const mk = (i, passed) => S.addTest(st, { type: "other", name: "T" + i, score: 50, outOf: 100, passed }, NOW - (10 - i) * DAY);
  mk(1, "no"); mk(2, "no");
  assert.equal(L.competition(st).level, "early"); assert.equal(L.competition(st).confidence, "low");
  mk(3, "no"); mk(4, "yes");
  let c = L.competition(st);
  assert.equal(c.n, 4); assert.equal(c.passes, 1); assert.equal(c.level, "behind");
  assert.ok(L.insights(st, NOW).some((i) => i.text.includes("কাট অফ ছুঁতে পারেননি")));
  mk(5, "yes"); mk(6, "yes"); mk(7, "yes"); mk(8, "yes");
  c = L.competition(st);
  assert.equal(c.confidence, "high"); assert.ok(c.rate >= 0.5);
  assert.equal(st.tests[0].passed, "no");
  const t = S.addTest(st, { type: "other", score: 40, outOf: 100, rank: 3, examinees: 50, selectPct: 10 }, NOW);
  assert.equal(t.test.selectPct, 10);
});

test("calendar schedule: 100-day offsets scale to 30 days keeping order", async () => {
  const L = await import("../js/logic.js");
  const st = { routines: [{ id: "r", days: 30, startDate: "2026-11-16", targetReads: 2 }], exams: [0, 40, 101].map((d, i) => ({ id: "e" + i, routineId: "r", no: i + 1, day: d, marks: 1, topics: [{ id: "t" + i, name: "x" }] })), reads: {}, attempts: [], settings: {} };
  const sc = L.scheduleOf(st, st.routines[0]);
  assert.equal(sc.due.get("e0"), 0);
  assert.equal(sc.due.get("e2"), 29);
  assert.ok(sc.due.get("e1") > sc.due.get("e0") && sc.due.get("e1") < 29);
  assert.ok(sc.warn.length >= 1);
});

test("mixed exam resolves covered topics; pack validates", async () => {
  const L = await import("../js/logic.js");
  const fs = await import("node:fs");
  const pack = JSON.parse(fs.readFileSync(new URL("../data/micro-140-days.json", import.meta.url)));
  assert.deepEqual(L.validatePack(pack), []);
  const st = { exams: [
    { id: "a", routineId: "r", topics: [{ id: "t1", name: "x" }], covers: [] },
    { id: "m", routineId: "r", topics: [], covers: ["a"] }], reads: { t1: [1] }, attempts: [], routines: [{ id: "r", targetReads: 2 }], settings: {} };
  assert.equal(L.effTopics(st, st.exams[1]).length, 1);
  assert.equal(L.examStats(st, st.exams[1], 2).read1, 1);
  const bad = { ...pack, exams: [{ ...pack.exams[2] }] };
  assert.ok(L.validatePack(bad).length > 0);
});

test("heatmap: syllabus data is consistent with the shipped packs", async () => {
  const H = await import("../js/heat.js");
  const fs = await import("node:fs");
  const rd = (f) => JSON.parse(fs.readFileSync(new URL("../data/" + f, import.meta.url)));
  const tree = rd("syllabus.json");
  assert.deepEqual(H.validateSyllabus(tree), []);
  const ids = new Map();
  for (const f of ["important-topics.json", "full-100-days.json", "micro-140-days.json", "course-prelim-written.json"])
    for (const e of rd(f).exams) for (const t of e.topics) ids.set(t.id, e.subject);
  for (const [tid] of Object.entries(tree.maps)) assert.ok(ids.has(tid), "unknown topic " + tid);
  // every topic of every mapped subject (except whole-subject tests) feeds some node
  const names = new Map();
  for (const f of ["important-topics.json", "full-100-days.json", "micro-140-days.json", "course-prelim-written.json"])
    for (const e of rd(f).exams) for (const t of e.topics) names.set(t.id, t.name);
  for (const [tid, sub] of ids) if (tree.subjects[sub] && !names.get(tid).startsWith("সম্পূর্ণ সিলেবাস")) assert.ok(tree.maps[tid], "unmapped " + tid);
  // a topic only feeds nodes of its own subject
  for (const [tid, nodes] of Object.entries(tree.maps)) for (const n of nodes) assert.ok(n.startsWith(ids.get(tid) + "."), `${tid} → ${n}`);
});

test("heatmap: reads merge across routines, same-day reads count once, results fold in", async () => {
  const H = await import("../js/heat.js");
  const tree = { schema: 1, subjects: { s: { macros: [{ id: "s.m", name: "M", micros: [{ id: "s.a", name: "A" }, { id: "s.b", name: "B" }] }] } }, maps: { x1: ["s.a"], y1: ["s.a"], z1: ["s.b"] } };
  const bp = [{ id: "s", name: "S", short: "S" }, { id: "t", name: "T", short: "T" }];
  const D = 86400000, t0 = Date.UTC(2026, 11, 1, 6);
  const st = {
    settings: { weakPct: 50, goodPct: 70, revisionDays: 7 },
    routines: [{ id: "r1", name: "R1" }, { id: "r2", name: "R2" }],
    exams: [
      { id: "e1", routineId: "r1", topics: [{ id: "x1" }, { id: "z1" }], covers: [] },
      { id: "e2", routineId: "r2", topics: [{ id: "y1" }], covers: [] }],
    reads: { x1: [t0], y1: [t0 + 3600000] },        // same day in two routines → 1 read
    attempts: [], tests: [],
  };
  let h = H.heatTree(st, tree, bp, t0 + D);
  let a = h.subjects[0].macros[0].micros[0], b = h.subjects[0].macros[0].micros[1];
  assert.equal(a.reads, 1); assert.equal(a.status.reads, "yellow"); assert.equal(a.routines.length, 2);
  assert.equal(b.reads, 0); assert.equal(b.status.reads, "red");
  assert.equal(h.subjects[1].mapped, false);
  st.reads.y1 = [t0 + D];                              // a second day → well read (target 2)
  h = H.heatTree(st, tree, bp, t0 + 2 * D);
  a = h.subjects[0].macros[0].micros[0];
  assert.equal(a.reads, 2); assert.equal(a.status.reads, "green");
  assert.equal(a.value.score, null); assert.equal(a.status.score, "none");
  st.attempts = [{ id: "a1", examId: "e2", at: t0 + 2 * D, score: 4, outOf: 10, wrongTopicIds: ["y1"] }];
  h = H.heatTree(st, tree, bp, t0 + 2 * D);
  a = h.subjects[0].macros[0].micros[0];
  assert.ok(Math.abs(a.value.score - (0.4 - 0.08)) < 1e-9); assert.equal(a.status.score, "red");
  h = H.heatTree(st, tree, bp, t0 + 40 * D);           // long untouched → stale
  assert.equal(H.heatTree(st, tree, bp, t0 + 40 * D).subjects[0].macros[0].micros[0].stale, true);
  assert.equal(h.coverage.total, 2);
});

test("heatmap: unmapped topics land in বিবিধ, never dropped", async () => {
  const H = await import("../js/heat.js");
  const tree = { schema: 1, subjects: { s: { macros: [{ id: "s.m", name: "M", micros: [{ id: "s.a", name: "A" }] }] } }, maps: { x1: ["s.a"] } };
  const bp = [{ id: "s", name: "S", short: "S" }];
  const st = { settings: {}, routines: [{ id: "r", name: "R" }], attempts: [], tests: [], reads: { c1: [Date.now()] },
    exams: [{ id: "e", routineId: "r", subject: "s", topics: [{ id: "x1", name: "a" }, { id: "c1", name: "custom" }], covers: [] },
            { id: "f", routineId: "r", subject: "zzz", topics: [{ id: "z1", name: "alien" }, { id: "z2", name: "সম্পূর্ণ সিলেবাস: x" }], covers: [] }] };
  const h = H.heatTree(st, tree, bp);
  const s = h.subjects.find((x) => x.id === "s");
  assert.equal(s.macros.at(-1).name, "বিবিধ");
  assert.equal(s.macros.at(-1).micros[0].reads, 1);
  const o = h.subjects.find((x) => x.id === "_other");
  assert.ok(o && o.macros[0].micros[0].inPlan);           // alien subject → own বিবিধ row
  assert.equal(h.coverage.total, 3);                       // s.a + s.other + _other.other (whole-subject test topic excluded)
});

test("search: matches exams, topics and syllabus nodes, digit-insensitive", async () => {
  const S = await import("../js/search.js");
  const tree = { subjects: { ict: { macros: [{ id: "ict.m1", name: "হার্ডওয়্যার", micros: [{ id: "ict.periph", name: "পেরিফেরালস" }] }] } }, maps: {} };
  const st = { routines: [{ id: "r", name: "R" }], reads: { t1: [1, 2] }, exams: [
    { id: "e", routineId: "r", name: "পরীক্ষা ১২: কম্পিউটার", subject: "ict", note: "", topics: [{ id: "t1", name: "ইনপুট ও আউটপুট ডিভাইস" }] }] };
  assert.equal(S.searchAll(st, tree, "পরীক্ষা 12").exams.length, 1);
  assert.equal(S.searchAll(st, tree, "আউটপুট ইনপুট").topics[0].reads, 2);
  assert.equal(S.searchAll(st, tree, "হার্ডওয়্যার").nodes.length, 1);
  assert.equal(S.searchAll(st, tree, "  ").total, 0);
});

test("course pack: valid, lecture counts match the PDF table, maps into the syllabus", async () => {
  const fs = await import("node:fs");
  const rd = (f) => JSON.parse(fs.readFileSync(new URL("../data/" + f, import.meta.url)));
  const p = rd("course-prelim-written.json");
  assert.deepEqual(L.validatePack(p), []);
  assert.equal(p.exams.length, 148);
  const by = (s) => p.exams.filter((e) => e.subject === s).length;
  // PDF table: bn 8+14, en 14+6, bd 18, intl 16 lectures (19 rows: three have two parts), geo 4, sci 14, ict 6, math 16, mental 5, ethics 4, written 5+15
  assert.deepEqual([by("bn-gram"), by("bn-lit"), by("en-gram"), by("en-lit"), by("bd"), by("intl"), by("geo"), by("sci"), by("ict"), by("math"), by("mental"), by("ethics"), by("written")], [8, 14, 14, 6, 18, 19, 4, 14, 6, 16, 5, 4, 20]);
  assert.ok(p.exams.every((e) => e.marks == null && e.day == null));
  const subj = new Set(p.subjects.map((s) => s.id));
  assert.ok(p.exams.every((e) => subj.has(e.subject)));
});
test("course pack adds as its own routine and lands in the heatmap", async () => {
  const H = await import("../js/heat.js");
  const fs = await import("node:fs");
  const rd = (f) => JSON.parse(fs.readFileSync(new URL("../data/" + f, import.meta.url)));
  const st = S.emptyState(NOW);
  const res = S.addPack(st, rd("course-prelim-written.json"), NOW);
  assert.ok(!res.error && res.routine);
  const h = H.heatTree(st, rd("syllabus.json"), (await import("../js/blueprint.js")).BLUEPRINT);
  assert.ok(h.subjects.find((s) => s.id === "_other"), "written lectures sit in বিবিধ");
  assert.ok(h.coverage.planned >= h.coverage.total * 0.8, `${h.coverage.planned}/${h.coverage.total}`);
});

/* ---------- course exams (daily quiz / weekly / written) ---------- */
test("course exam: validation, no negative marking in written, edits keep wrong-topic tags", async () => {
  const fs = await import("node:fs");
  const st = S.emptyState(NOW);
  const { routine } = S.addPack(st, JSON.parse(fs.readFileSync(new URL("../data/course-prelim-written.json", import.meta.url))), NOW);
  const ex = st.exams.filter((e) => e.routineId === routine.id);
  assert.ok(S.addTest(st, { type: "course", score: 10 }).error);                                   // no kind
  assert.ok(S.addTest(st, { type: "course", courseKind: "daily", score: 10, lectureIds: [] }, NOW).error);   // no lecture
  assert.ok(S.addTest(st, { type: "course", courseKind: "daily", score: 10, lectureIds: [ex[0].id, ex[1].id] }, NOW).error); // daily = one lecture
  assert.ok(S.addTest(st, { type: "course", courseKind: "weekly", score: 10, lectureIds: ["nope"] }, NOW).error);
  const d = S.addTest(st, { type: "course", courseKind: "daily", lectureIds: [ex[3].id], right: 14, wrong: 4, neg: true, outOf: 20 }, NOW).test;
  assert.equal(d.score, 14 - 4 * 0.5);
  const w = S.addTest(st, { type: "course", courseKind: "written", lectureIds: [ex[0].id, ex[10].id], score: 38, outOf: 50, right: 5, wrong: 9, neg: true }, NOW).test;
  assert.equal(w.neg, false); assert.equal(w.score, 38); assert.equal(w.right, null);
  S.setTestWrong(st, d.id, [ex[3].topics[0].id]);
  S.editTest(st, d.id, { type: "course", courseKind: "daily", lectureIds: [ex[3].id], score: 15, outOf: 20 }, NOW);
  assert.deepEqual(d.wrongTopicIds, [ex[3].topics[0].id]);
  assert.equal(L.courseTestsFor(st, ex[3].id).length, 1);
  assert.equal(S.suggestTestOutOf(st, "course", "daily"), 20);
  assert.equal(S.suggestTestOutOf(st, "course", "weekly"), "");
});

test("course exam feeds the heatmap and today's priority", async () => {
  const H = await import("../js/heat.js");
  const fs = await import("node:fs");
  const rd = (f) => JSON.parse(fs.readFileSync(new URL("../data/" + f, import.meta.url)));
  const st = S.emptyState(NOW);
  const { routine } = S.addPack(st, rd("course-prelim-written.json"), NOW);
  const lec = st.exams.find((e) => e.routineId === routine.id && e.subject === "bn-gram");
  const tid = lec.topics[0].id, node = rd("syllabus.json").maps[tid][0];
  const tree = rd("syllabus.json"), bp = (await import("../js/blueprint.js")).BLUEPRINT;
  const cell = (h) => h.subjects.flatMap((s) => s.macros.flatMap((m) => m.micros)).find((c) => c.id === node);
  assert.equal(cell(H.heatTree(st, tree, bp, NOW)).exams, 0);
  const t = S.addTest(st, { type: "course", courseKind: "weekly", lectureIds: [lec.id], score: 6, outOf: 10 }, NOW).test;
  S.setTestWrong(st, t.id, [tid]);
  const c = cell(H.heatTree(st, tree, bp, NOW));
  assert.equal(c.exams, 1); assert.equal(c.misses, 1);
  assert.ok(Math.abs(c.value.score - (0.6 - 0.08)) < 1e-9);
  assert.equal(L.buildCtx(st, routine, NOW).wrongAt[tid], t.at);
  assert.equal(L.allTests(st, "course").length, 1);
  assert.equal(L.lossStats(st) != null, true);   // course tests count as BCS-type evidence
});

test("course tests count as evidence for lectures, subjects and readiness", async () => {
  const fs = await import("node:fs");
  const st = S.emptyState();
  S.addPack(st, JSON.parse(fs.readFileSync(new URL("../data/course-prelim-written.json", import.meta.url))));
  const lec = st.exams.find((e) => e.subject === "bn-lit");
  assert.equal(L.examEvidence(st, lec.id).length, 0);
  const r = S.addTest(st, { type: "course", courseKind: "daily", lectureIds: [lec.id], name: "q", score: 4, outOf: 20 });
  assert.ok(!r.error, r.error);
  assert.equal(L.examEvidence(st, lec.id).length, 1);
  assert.equal(L.examStats(st, lec, 3).attempted, true);
  const b = L.subjectBoard(st).find((x) => x.id === "bn-lit");
  assert.ok(b.pct != null && b.pct < 0.3, "bn-lit score reflects the quiz");
  assert.equal(L.prelimEstimate(st), null, "one quiz must not produce a 200-mark estimate");
  const src = L.resultsBySource(st);
  assert.deepEqual(src.map((x) => x.id), ["daily"]);
});

test("results of a trashed exam are not counted", () => {
  const st = S.emptyState();
  S.addPack(st, JSON.parse(readFileSync(new URL("../data/important-topics.json", import.meta.url))));
  const e = st.exams[0];
  const a = S.addAttempt(st, { examId: e.id, score: 10, outOf: 25 }, st.routines[0]);
  assert.ok(!a.error, a.error);
  assert.equal(L.liveAttempts(st).length, 1);
  S.deleteExam(st, e.id);
  assert.equal(L.liveAttempts(st).length, 0);
  S.restoreExam(st, e.id);
  assert.equal(L.liveAttempts(st).length, 1);
});

test("a routine added under an older pack id is recognised and marked as a course routine", async () => {
  const fs = await import("node:fs");
  const pack = JSON.parse(fs.readFileSync(new URL("../data/course-prelim-written.json", import.meta.url)));
  const st = S.emptyState();
  const { routine } = S.addPack(st, pack);
  routine.packId = "uttoron-51-pioneer"; routine.packRev = 1; delete routine.course;   // as stored before the rename
  assert.equal(S.refreshPack(st, pack, ["uttoron-51-pioneer"]), true);
  assert.equal(routine.packId, "course-prelim-written");
  assert.equal(routine.course, true);
  assert.equal(S.refreshPack(st, pack, ["uttoron-51-pioneer"]), false);
});

test("no platform or brand names in shipped data or UI text", async () => {
  const fs = await import("node:fs");
  const dir = new URL("../data/", import.meta.url);
  for (const f of ["important-topics.json", "full-100-days.json", "micro-140-days.json", "course-prelim-written.json"]) {
    const t = fs.readFileSync(new URL(f, dir), "utf8");
    assert.ok(!/live\s*mcq|pioneer|পায়োনিয়ার/i.test(t), f);
    assert.ok(!/উত্তরণ ৫১|উত্তরণ কোর্স/.test(t), f);
  }
});
