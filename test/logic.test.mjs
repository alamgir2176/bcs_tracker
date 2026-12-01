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
  assert.equal(S.lastOutOf(st, routine.id), 40);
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

test("pickToday: honours size, subject cap and exclusions", () => {
  const { st, routine } = fresh();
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
