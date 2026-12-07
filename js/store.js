// State, persistence and every change the user can make. UI code only calls these.

import {
  DAY, dayKey, uid, readList, routineExams, examAttempts, examStats,
  paceInfo, pickToday, todaySize, validatePack, attemptResult, deriveCounts, negRateOf, effTopics,
} from "./logic.js";
import { subjectInfo, PRELIM_TOTAL } from "./blueprint.js";
import { stamp, markKnown, clockNow } from "./sync.js";
import * as T from "./tools-data.js";

export const STORAGE_KEY = "bcs-tracker-v1";
const PREV_KEY = "bcs-tracker-v1-prev";

export function emptyState(now = Date.now()) {
  return {
    v: 1,
    createdAt: now,
    routines: [],
    exams: [],
    reads: {},
    attempts: [],
    tests: [],
    tasks: [],
    countdowns: [],
    notes: [],
    roadmaps: [],
    sessions: [],
    decks: [],
    cards: [],
    events: [],
    habits: [],
    plans: [],
    today: {},
    skipped: {},
    settings: { weakPct: 50, revisionDays: 7, lastBackupAt: null, targetScore: null },
  };
}

/** JSON.parse that drops keys able to change an object's prototype (a hostile backup or cloud document). */
export function parseSafe(text) {
  return JSON.parse(text, (k, v) => (k === "__proto__" || k === "constructor" || k === "prototype" ? undefined : v));
}

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const str = (x, n = 2000) => typeof x === "string" && x.length <= n;
/** Structure check for data that did not come from this device's own save (import, cloud). Returns an error text or "". */
export function checkShape(s) {
  if (!isObj(s) || s.v !== 1) return "ডেটার সংস্করণ মেলেনি";
  if (!Array.isArray(s.routines) || !Array.isArray(s.exams) || !isObj(s.reads)) return "ডেটার গঠন ঠিক নেই";
  for (const k of ["attempts", "tests", "tasks", "countdowns", "notes", "roadmaps", "sessions", "decks", "cards", "events", "plans", "habits"]) if (s[k] != null && !Array.isArray(s[k])) return "ডেটার গঠন ঠিক নেই";
  for (const k of ["today", "skipped", "settings"]) if (s[k] != null && !isObj(s[k])) return "ডেটার গঠন ঠিক নেই";
  if (s.routines.length > 200 || s.exams.length > 20000) return "ডেটা অস্বাভাবিক রকম বড়";
  for (const r of s.routines) if (!isObj(r) || !str(r.id, 200) || !str(r.name ?? "", 500) || (r.startDate != null && !/^\d{4}-\d{2}-\d{2}$/.test(r.startDate))) return "রুটিনের তথ্য ঠিক নেই";
  for (const e of s.exams) {
    if (!isObj(e) || !str(e.id, 200) || !str(e.routineId, 200) || !str(e.name ?? "", 1000) || !Array.isArray(e.topics) || e.topics.length > 3000) return "পরীক্ষার তথ্য ঠিক নেই";
    for (const t of e.topics) if (!isObj(t) || !str(t.id, 200) || !str(t.name ?? "", 1000)) return "টপিকের তথ্য ঠিক নেই";
  }
  for (const v of Object.values(s.reads)) if (!Array.isArray(v) || v.length > 1000 || !v.every((x) => Number.isFinite(x))) return "পড়ার তথ্য ঠিক নেই";
  for (const a of s.attempts || []) if (!isObj(a) || !str(a.id, 200) || !str(a.examId, 200) || !Number.isFinite(a.at)) return "ফলের তথ্য ঠিক নেই";
  for (const t of s.tests || []) if (!isObj(t) || !str(t.id, 200) || !Number.isFinite(t.at)) return "টেস্টের তথ্য ঠিক নেই";
  for (const [k, max] of [["tasks", T.LIMITS.tasks], ["countdowns", T.LIMITS.countdowns], ["notes", T.LIMITS.notes], ["roadmaps", T.LIMITS.roadmaps], ["sessions", T.LIMITS.sessions], ["decks", T.LIMITS.decks], ["cards", T.LIMITS.cards], ["events", 3000], ["plans", 400], ["habits", 100]]) {
    const list = s[k] || [];
    if (list.length > max) return "সরঞ্জামের ডেটা অস্বাভাবিক রকম বড়";
    for (const x of list) if (!isObj(x) || !str(x.id, 200)) return "সরঞ্জামের তথ্য ঠিক নেই";
  }
  for (const r of s.roadmaps || []) if (!Array.isArray(r.steps) || r.steps.length > T.LIMITS.steps || !r.steps.every((x) => isObj(x) && str(x.id, 200))) return "রোডম্যাপের তথ্য ঠিক নেই";
  for (const c of s.cards || []) if (typeof c.front !== "string" || typeof c.back !== "string" || c.front.length > 2000 || c.back.length > 2000 || typeof c.deck !== "string" || (c.due != null && !/^\d{4}-\d{2}-\d{2}$/.test(c.due))) return "কার্ডের তথ্য ঠিক নেই";
  for (const n of s.notes || []) if (typeof (n.body ?? "") !== "string" || String(n.body ?? "").length > T.LIMITS.noteChars * 2) return "নোটের তথ্য ঠিক নেই";
  return "";
}

function ls() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/** Returns { state, recovered } — recovered is true when saved data could not be read. */
export function loadState() {
  const store = ls();
  let recovered = false;
  if (store) {
    let raw = null;
    try { raw = store.getItem(STORAGE_KEY); } catch { raw = null; }
    if (raw) {
      try {
        const s = parseSafe(raw);
        if (!checkShape(s)) return { state: normalize(s), recovered: false };
        throw new Error("bad shape");
      } catch {
        try { store.setItem(STORAGE_KEY + "-corrupt-" + Date.now(), raw); } catch { /* ignore */ }
        recovered = true;
      }
    }
  }
  return { state: emptyState(), recovered };
}

function normalize(s) {
  const base = emptyState(s.createdAt || Date.now());
  const out = { ...base, ...s, settings: { ...base.settings, ...(s.settings || {}) } };
  out.reads = s.reads || {};
  out.attempts = s.attempts || [];
  out.tests = s.tests || [];
  out.today = s.today || {};
  out.skipped = s.skipped || {};
  // a routine from an older or hand-edited file may lack fields the pages rely on
  const today = dayKey(out.createdAt || Date.now());
  out.routines = out.routines.map((r) => ({
    packId: null, packRev: 0, source: "", planBy: "exam", follow: true, archived: false, subjects: [],
    ...r,
    days: Math.max(1, Math.round(r.days) || 30),
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(r.startDate || "") ? r.startDate : today,
    targetReads: Math.min(5, Math.max(1, Math.round(r.targetReads) || 2)),
  }));
  T.ensureCollections(out);
  out.exams = out.exams.map((e) => ({ ...e, marks: Number.isFinite(Number(e.marks)) ? Number(e.marks) : 0, topics: e.topics || [] }));
  return out;
}

/** Add the sample tools once. Returns true when something was added (the caller then saves). */
export function seedTools(state) {
  const added = T.seedTools(state);
  if (added) {
    markKnown(state);
    // the old sample cards were removed on purpose: tombstone them so another device's copy does not bring them back
    for (const key of T.takeRemoved()) state.sync.tomb[key] = clockNow();
  }
  return added;
}

export function saveState(state) {
  const store = ls();
  if (!store) return false;
  try {
    stamp(state);
    store.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/* ---------- routines & packs ---------- */

function idsOf(state) {
  const ids = new Set();
  for (const e of state.exams) { ids.add(e.id); for (const t of e.topics) ids.add(t.id); }
  return ids;
}

export function addPack(state, pack, now = Date.now()) {
  const errs = validatePack(pack);
  if (errs.length) return { error: errs.join("; ") };
  if (state.routines.some((r) => r.packId === pack.id || r.id === pack.id)) {
    return { error: "এই রুটিন আগে থেকেই আছে" };
  }
  const used = idsOf(state);
  let prefix = "";
  const collide = pack.exams.some((e) => used.has(e.id) || e.topics.some((t) => used.has(t.id)));
  if (collide) prefix = pack.id + ":";
  const routine = {
    id: pack.id,
    packId: pack.id,
    packRev: pack.rev || 1,
    course: !!pack.course,
    name: pack.name,
    source: pack.source || "",
    days: pack.days > 0 ? pack.days : 80,
    startDate: dayKey(now),
    targetReads: 2,
    archived: false,
    subjects: pack.subjects || [],
  };
  state.routines.push(routine);
  for (const e of pack.exams) {
    state.exams.push({
      id: prefix + e.id,
      routineId: routine.id,
      no: e.no ?? null,
      name: e.name,
      subject: e.subject || "other",
      marks: e.marks > 0 ? e.marks : 1,
      marksKnown: e.marks > 0, day: Number.isFinite(e.day) ? e.day : null,
      note: e.note || "",
      kind: e.kind || "quiz", covers: (e.covers || []).map((c) => prefix + c),
      topics: e.topics.map((t) => ({ id: prefix + t.id, name: t.name, grp: t.grp || "" })),
      deletedAt: null,
    });
  }
  return { routine };
}

/** Apply text/marks fixes from a newer copy of the built-in pack, keeping ids (and so all progress). */
export function refreshPack(state, pack, aliases = []) {
  const r = state.routines.find((x) => x.packId === pack.id || aliases.includes(x.packId));
  if (!r) return false;
  let changed = false;
  if (r.packId !== pack.id) { r.packId = pack.id; changed = true; }          // a routine added under an older pack id
  if (!!pack.course !== !!r.course) { r.course = !!pack.course; changed = true; }
  if ((pack.rev || 1) <= (r.packRev || 1)) return changed;
  for (const pe of pack.exams) {
    let e = state.exams.find((x) => x.id === pe.id);
    if (!e) {
      state.exams.push({
        id: pe.id, routineId: r.id, no: pe.no ?? null, name: pe.name, subject: pe.subject || "other",
        marks: pe.marks > 0 ? pe.marks : 1, marksKnown: pe.marks > 0, day: Number.isFinite(pe.day) ? pe.day : null, note: pe.note || "",
        kind: pe.kind || "quiz", covers: pe.covers || [],
        topics: pe.topics.map((t) => ({ id: t.id, name: t.name, grp: t.grp || "" })), deletedAt: null,
      });
      continue;
    }
    e.name = pe.name; e.marks = pe.marks > 0 ? pe.marks : 1; e.marksKnown = pe.marks > 0; e.day = Number.isFinite(pe.day) ? pe.day : null; e.note = pe.note || ""; e.kind = pe.kind || e.kind || "quiz"; e.covers = pe.covers || e.covers || []; e.subject = pe.subject || e.subject;
    for (const pt of pe.topics) {
      const t = e.topics.find((x) => x.id === pt.id);
      if (t) { t.name = pt.name; t.grp = pt.grp || ""; }
      else e.topics.push({ id: pt.id, name: pt.name, grp: pt.grp || "" });
    }
  }
  r.packRev = pack.rev || 1;
  return true;
}

export function addRoutine(state, { name, days, startDate, targetReads }, now = Date.now()) {
  const r = {
    id: uid("r-"),
    packId: null,
    packRev: 0,
    name: name.trim() || "আমার রুটিন",
    source: "",
    days: Math.max(1, Math.round(days) || 30),
    startDate: startDate || dayKey(now),
    targetReads: Math.min(5, Math.max(1, Math.round(targetReads) || 2)),
    planBy: "exam",
    follow: true,
    archived: false,
    subjects: [],
  };
  state.routines.push(r);
  return r;
}

export function updateRoutine(state, id, patch) {
  const r = state.routines.find((x) => x.id === id);
  if (!r) return null;
  if (patch.name != null) r.name = String(patch.name).trim() || r.name;
  if (patch.days != null) r.days = Math.max(1, Math.round(patch.days) || r.days);
  if (patch.startDate) r.startDate = patch.startDate;
  if (patch.targetReads != null) r.targetReads = Math.min(5, Math.max(1, Math.round(patch.targetReads) || r.targetReads));
  if (patch.archived != null) r.archived = !!patch.archived;
  if (patch.follow != null) r.follow = !!patch.follow;
  if (patch.planBy) r.planBy = patch.planBy === "smart" ? "smart" : "exam";
  delete state.today[id]; // plan depends on pace and target
  return r;
}

export function duplicateRoutine(state, id, now = Date.now()) {
  const src = state.routines.find((x) => x.id === id);
  if (!src) return null;
  const copy = addRoutine(state, {
    name: src.name + " (নতুন রাউন্ড)", days: src.days, startDate: dayKey(now), targetReads: src.targetReads,
  }, now);
  copy.planBy = src.planBy === "smart" ? "smart" : "exam";
  copy.follow = src.follow !== false;
  copy.subjects = JSON.parse(JSON.stringify(src.subjects || []));
  for (const e of routineExams(state, id)) {
    const eid = uid("e-");
    state.exams.push({
      ...JSON.parse(JSON.stringify(e)),
      id: eid,
      routineId: copy.id,
      topics: e.topics.map((t) => ({ ...t, id: uid("t-") })),
      deletedAt: null,
    });
  }
  return copy;
}

export function deleteRoutine(state, id) {
  const examIds = new Set(state.exams.filter((e) => e.routineId === id).map((e) => e.id));
  for (const e of state.exams) {
    if (examIds.has(e.id)) for (const t of e.topics) delete state.reads[t.id];
  }
  state.exams = state.exams.filter((e) => !examIds.has(e.id));
  state.attempts = state.attempts.filter((a) => !examIds.has(a.examId));
  state.routines = state.routines.filter((r) => r.id !== id);
  delete state.today[id];
  delete state.skipped[id];
}

/* ---------- exams ---------- */

export function addExam(state, routineId, parsed, subject = "other") {
  const list = state.exams.filter((e) => e.routineId === routineId);
  const no = list.reduce((m, e) => Math.max(m, e.no ?? 0), 0) + 1;
  const e = {
    id: uid("e-"), routineId, no, name: parsed.name, subject, marks: parsed.marks, note: "",
    topics: parsed.topics.map((n) => ({ id: uid("t-"), name: n, grp: "" })),
    deletedAt: null,
  };
  state.exams.push(e);
  delete state.today[routineId];
  return e;
}

/** Replace name/marks/topics from pasted text. Topics with the same name keep their progress. */
export function editExam(state, examId, parsed) {
  const e = state.exams.find((x) => x.id === examId);
  if (!e) return null;
  const byName = new Map(e.topics.map((t) => [t.name, t]));
  e.name = parsed.name;
  e.marks = parsed.marks;
  e.topics = parsed.topics.map((n) => byName.get(n) || { id: uid("t-"), name: n, grp: "" });
  delete state.today[e.routineId];
  return e;
}

export function deleteExam(state, examId, now = Date.now()) {
  const e = state.exams.find((x) => x.id === examId);
  if (e) { e.deletedAt = now; delete state.today[e.routineId]; }
}

export function restoreExam(state, examId) {
  const e = state.exams.find((x) => x.id === examId);
  if (e) { e.deletedAt = null; delete state.today[e.routineId]; }
}

export function purgeTrash(state, now = Date.now(), days = 30) {
  const old = state.exams.filter((e) => e.deletedAt && now - e.deletedAt > days * DAY);
  if (!old.length) return 0;
  const ids = new Set(old.map((e) => e.id));
  for (const e of old) for (const t of e.topics) delete state.reads[t.id];
  state.exams = state.exams.filter((e) => !ids.has(e.id));
  state.attempts = state.attempts.filter((a) => !ids.has(a.examId));
  return old.length;
}

export function trashedExams(state) {
  return state.exams.filter((e) => e.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
}

/* ---------- reading ---------- */

export function markRead(state, topicId, now = Date.now()) {
  (state.reads[topicId] ||= []).push(now);
}

export function undoRead(state, topicId) {
  const l = state.reads[topicId];
  if (l && l.length) l.pop();
  if (l && !l.length) delete state.reads[topicId];
}

/** One more read for every topic of the exam (never lowers an existing count). */
export function readWholeExam(state, examId, now = Date.now()) {
  const e = state.exams.find((x) => x.id === examId);
  if (!e) return 0;
  const tp = effTopics(state, e);
  for (const t of tp) markRead(state, t.id, now);
  return tp.length;
}

/* ---------- attempts ---------- */

const num = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * Normalise one result (a routine-exam attempt or a standalone test).
 * Only the obtained score is required. Right + wrong give the net score; adding "skipped" gives the total.
 */
export function readResultInput(input) {
  let neg = !!input.neg;
  let negRate = num(input.negRate);
  if (negRate != null && !(negRate > 0 && negRate <= 5)) negRate = null;
  const asNums = () => ({
    outOf: input.outOf, score: input.score, right: input.right, wrong: input.wrong, skipped: input.skipped, neg, negRate,
  });
  let d = deriveCounts(asNums());
  // typed net score disagrees with right/wrong while "negative" is off: maybe the penalty was simply not ticked
  if (d.issue && !neg && d.right != null && d.wrong != null && num(input.score) != null) {
    for (const rate of [0.5, 0.25, 1 / 3, 1]) {
      if (Math.abs(d.right - rate * d.wrong - num(input.score)) < 1e-6) { neg = true; negRate = rate; d = deriveCounts(asNums()); break; }
    }
  }
  if (d.issue) return { error: d.issue };
  let score = num(input.score);
  if (d.right != null && d.wrong != null) score = d.right - (neg ? d.wrong * negRateOf({ neg, negRate }) : 0);
  if (score == null) return { error: "প্রাপ্ত নম্বর (বা সঠিক ও ভুলের সংখ্যা) দিন" };
  let outOf = d.outOf;
  if (outOf != null && outOf <= 0) outOf = null;
  if (outOf != null && score > outOf) return { error: "প্রাপ্ত নম্বর মোট নম্বরের বেশি হতে পারে না" };
  const timeMin = num(input.timeMin), cutoff = num(input.cutoff), rank = num(input.rank), examinees = num(input.examinees);
  if (rank != null && rank < 1) return { error: "র‍্যাংক ১ বা তার বেশি হতে হবে" };
  if (rank != null && examinees != null && rank > examinees) return { error: "র‍্যাংক মোট পরীক্ষার্থীর বেশি হতে পারে না" };
  const selectPct = num(input.selectPct);
  if (selectPct != null && !(selectPct > 0 && selectPct <= 100)) return { error: "কত শতাংশ টেকে তা ০ থেকে ১০০-র মধ্যে দিন" };
  const passed = input.passed === "yes" || input.passed === "no" ? input.passed : null;
  return {
    fields: {
      score, outOf, right: d.right, wrong: d.wrong, skipped: d.skipped, neg,
      negRate: neg && negRate != null && negRate !== 0.5 ? negRate : null,
      auto: d.derived.filter((x) => x !== "outOf" || num(input.outOf) == null),
      timeMin: timeMin != null && timeMin > 0 ? timeMin : null,
      cutoff: cutoff != null && cutoff >= 0 ? cutoff : null,
      rank, examinees, selectPct, passed,
    },
  };
}

/** input: { examId, score?, outOf?, right?, wrong?, skipped?, neg?, timeMin?, cutoff?, rank?, examinees?, wrongTopicIds? } */
export function addAttempt(state, input, routine, now = Date.now()) {
  const e = state.exams.find((x) => x.id === input.examId);
  if (!e) return { error: "পরীক্ষা পাওয়া যায়নি" };
  const r = readResultInput(input);
  if (r.error) return r;
  const a = {
    id: uid("a-"),
    examId: e.id,
    at: now,
    ...r.fields,
    wrongTopicIds: input.wrongTopicIds || [],
    snap: (() => { const tp = effTopics(state, e); return { read: tp.filter((t) => readList(state, t.id).length > 0).length, total: tp.length }; })(),
  };
  state.attempts.push(a);
  void routine;
  return { attempt: a };
}

export function updateAttempt(state, id, patch) {
  const a = state.attempts.find((x) => x.id === id);
  if (!a) return null;
  Object.assign(a, patch);
  if (Number.isFinite(a.right) && Number.isFinite(a.wrong)) {
    a.score = a.right - (a.neg ? a.wrong * negRateOf(a) : 0);
  }
  return a;
}

/** Edit all fields of an attempt from the form (keeps the snapshot and the wrong-topic tags). */
export function editAttempt(state, id, input, at) {
  const a = state.attempts.find((x) => x.id === id);
  if (!a) return { error: "পরীক্ষার হিসাব পাওয়া যায়নি" };
  const r = readResultInput(input);
  if (r.error) return r;
  Object.assign(a, r.fields);
  if (at) a.at = at;
  return { attempt: a };
}

export function deleteAttempt(state, id) {
  state.attempts = state.attempts.filter((a) => a.id !== id);
}

/** Total of the previous result for the SAME exam (never from other exams). */
export function lastOutOf(state, examId) {
  const l = state.attempts.filter((a) => a.examId === examId && a.outOf).sort((a, b) => b.at - a.at);
  return l.length ? l[0].outOf : "";
}

/* ---------- standalone tests: weekly model test, subject test, other job exams ---------- */

export const TEST_TYPES = ["model", "subject", "course", "other"];
/** Course exams: a daily quiz covers one lecture, a weekly or written exam covers several. */
export const COURSE_KINDS = ["daily", "weekly", "written"];

function cleanBySubject(type, raw) {
  if (type !== "model" || !raw) return { value: null };
  const out = {};
  for (const [sid, v] of Object.entries(raw)) {
    const n = num(v);
    if (n == null) continue;
    const info = subjectInfo(sid);
    if (!info) continue;
    if (n > info.marks) return { error: `${info.name}-এ নম্বর ${info.marks}-এর বেশি হতে পারে না` };
    out[sid] = n;
  }
  return { value: Object.keys(out).length ? out : null };
}

function prepareTest(input, state) {
  const type = TEST_TYPES.includes(input.type) ? input.type : null;
  if (!type) return { error: "পরীক্ষার ধরন বাছুন" };
  if (type === "subject" && !subjectInfo(input.subject)) return { error: "বিষয় বাছুন" };
  let lectureIds = null;
  if (type === "course") {
    if (!COURSE_KINDS.includes(input.courseKind)) return { error: "কুইজ, সাপ্তাহিক না রিটেন — ধরন বাছুন" };
    lectureIds = [...new Set((input.lectureIds || []).map(String))].filter((id) => !state || state.exams.some((e) => e.id === id && !e.deletedAt));
    if (!lectureIds.length) return { error: "অন্তত একটা লেকচার বাছুন" };
    if (input.courseKind === "daily" && lectureIds.length !== 1) return { error: "ডেইলি কুইজে একটা লেকচার বাছুন" };
  }
  const bs = cleanBySubject(type, input.bySubject);
  if (bs.error) return bs;
  let src = input;
  if (num(input.score) == null && !(num(input.right) != null && num(input.wrong) != null) && bs.value) {
    src = { ...input, score: Object.values(bs.value).reduce((a, b) => a + b, 0) };
  }
  if (type === "model" && num(src.outOf) == null && !(num(src.right) != null && num(src.wrong) != null && num(src.skipped) != null)) {
    src = { ...src, outOf: PRELIM_TOTAL };
  }
  if (type === "course" && input.courseKind === "written") src = { ...src, right: "", wrong: "", skipped: "", neg: false };   // written exams have no negative marking
  const r = readResultInput(src);
  if (r.error) return r;
  const meta = { type, name: String(input.name || "").trim().slice(0, 60) };
  if (lectureIds) { meta.courseKind = input.courseKind; meta.lectureIds = lectureIds; }
  if (type === "subject") meta.subject = input.subject;
  if (bs.value) meta.bySubject = bs.value;
  return { meta, fields: r.fields };
}

export function addTest(state, input, at = Date.now()) {
  const p = prepareTest(input, state);
  if (p.error) return p;
  const t = { id: uid("t-"), at, ...p.meta, ...p.fields };
  state.tests.push(t);
  return { test: t };
}

export function editTest(state, id, input, at) {
  const t = state.tests.find((x) => x.id === id);
  if (!t) return { error: "টেস্ট পাওয়া যায়নি" };
  const p = prepareTest(input, state);
  if (p.error) return p;
  for (const k of ["name", "subject", "bySubject", "courseKind", "lectureIds"]) delete t[k];
  Object.assign(t, p.meta, p.fields);
  if (at) t.at = at;
  return { test: t };
}

/** Which topics the learner got wrong in a course test (feeds today's priority and the heatmap). */
export function setTestWrong(state, id, topicIds) {
  const t = state.tests.find((x) => x.id === id);
  if (t) t.wrongTopicIds = [...topicIds];
  return t || null;
}

export function deleteTest(state, id) {
  const t = state.tests.find((x) => x.id === id);
  state.tests = state.tests.filter((x) => x.id !== id);
  return t || null;
}

export function restoreTest(state, t) {
  if (t && !state.tests.some((x) => x.id === t.id)) state.tests.push(t);
}

/** Suggested "out of" for a new test: model is 200 by definition; others reuse the last test of the same kind. */
export function suggestTestOutOf(state, type, subject) {
  if (type === "model") return PRELIM_TOTAL;
  const l = state.tests
    .filter((t) => t.type === type && t.outOf && (type !== "subject" ? type !== "course" || t.courseKind === subject : t.subject === subject))
    .sort((a, b) => b.at - a.at);
  return l.length ? l[0].outOf : "";
}

/* ---------- today's plan ---------- */

export function ensureToday(state, routine, now = Date.now()) {
  const key = dayKey(now);
  let plan = state.today[routine.id];
  if (!plan || plan.key !== key) {
    const pace = paceInfo(state, routine, now);
    const size = todaySize(pace);
    plan = { key, ids: pickToday(state, routine, size, [], now, true) };
    state.today[routine.id] = plan;
    state.skipped[routine.id] = { key, ids: [] };
  }
  return plan;
}

export function skipToday(state, routine, topicId, now = Date.now()) {
  const plan = ensureToday(state, routine, now);
  const sk = (state.skipped[routine.id] ||= { key: plan.key, ids: [] });
  if (sk.key !== plan.key) { sk.key = plan.key; sk.ids = []; }
  sk.ids.push(topicId);
  const i = plan.ids.indexOf(topicId);
  if (i < 0) return;
  const exclude = [...plan.ids, ...sk.ids];
  const [next] = pickToday(state, routine, 1, exclude, now);
  if (next) plan.ids[i] = next; else plan.ids.splice(i, 1);
}

export function readsToday(state, routine, now = Date.now()) {
  const key = dayKey(now);
  let n = 0;
  for (const e of routineExams(state, routine.id)) {
    for (const t of e.topics) for (const ts of readList(state, t.id)) if (dayKey(ts) === key) n++;
  }
  return n;
}

/* ---------- backup ---------- */

export function exportJSON(state) {
  return JSON.stringify({ app: "bcs-tracker", exportedAt: new Date().toISOString(), data: state }, null, 1);
}

export function importJSON(text) {
  let obj;
  if (typeof text !== "string" || text.length > 12_000_000) return { error: "ফাইলটা অনেক বড়, এটা ব্যাকআপ ফাইল নয়" };
  try { obj = parseSafe(text); } catch { return { error: "ফাইলটা পড়া গেল না (JSON ঠিক নেই)" }; }
  const s = obj && obj.app === "bcs-tracker" ? obj.data : obj;
  if (!s || s.v !== 1 || !Array.isArray(s.routines) || !Array.isArray(s.exams) || typeof s.reads !== "object") {
    return { error: "এটা এই অ্যাপের ব্যাকআপ ফাইল নয়" };
  }
  const bad = checkShape(s);
  if (bad) return { error: "ব্যাকআপ ফাইলে সমস্যা: " + bad };
  return { state: normalize(s) };
}

/** Remove everything this app stored on the device (used by "sign out and clear this phone"). */
export function wipeLocal() {
  const store = ls();
  if (!store) return;
  try { for (const k of Object.keys(store)) if (k.startsWith(STORAGE_KEY) || k === "sopanika-access" || k === "sopanika-cloud") store.removeItem(k); } catch { /* ignore */ }
}

/** Keep a copy of the current data before a restore, so a wrong import is reversible. */
export function stashPrevious(state) {
  const store = ls();
  if (!store) return;
  try { store.setItem(PREV_KEY, JSON.stringify(state)); } catch { /* ignore */ }
}

export function markBackedUp(state, now = Date.now()) {
  state.settings.lastBackupAt = now;
}

export function needsBackup(state, now = Date.now()) {
  const hasData = Object.keys(state.reads).length > 0 || state.attempts.length > 0;
  if (!hasData) return false;
  const since = state.settings.lastBackupAt ?? state.createdAt;
  return now - since > 7 * DAY;
}

export { touchAll, setClockOffset, isPristine, adoptRemote, merge as mergeStates, forCloud, sameForCloud, stamp as stampState } from "./sync.js";

/* tiny re-exports the UI needs */
export { routineExams, examAttempts, examStats, attemptResult };
