// State, persistence and every change the user can make. UI code only calls these.

import {
  DAY, dayKey, uid, readList, routineExams, examAttempts, examStats,
  paceInfo, pickToday, todaySize, validatePack, attemptResult,
} from "./logic.js";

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
    today: {},
    skipped: {},
    settings: { weakPct: 50, revisionDays: 7, lastBackupAt: null },
  };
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
        const s = JSON.parse(raw);
        if (s && s.v === 1 && Array.isArray(s.routines) && Array.isArray(s.exams)) {
          return { state: normalize(s), recovered: false };
        }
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
  out.today = s.today || {};
  out.skipped = s.skipped || {};
  return out;
}

export function saveState(state) {
  const store = ls();
  if (!store) return false;
  try {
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
      marks: e.marks,
      note: e.note || "",
      topics: e.topics.map((t) => ({ id: prefix + t.id, name: t.name, grp: t.grp || "" })),
      deletedAt: null,
    });
  }
  return { routine };
}

/** Apply text/marks fixes from a newer copy of the built-in pack, keeping ids (and so all progress). */
export function refreshPack(state, pack) {
  const r = state.routines.find((x) => x.packId === pack.id);
  if (!r || (pack.rev || 1) <= (r.packRev || 1)) return false;
  for (const pe of pack.exams) {
    let e = state.exams.find((x) => x.id === pe.id);
    if (!e) {
      state.exams.push({
        id: pe.id, routineId: r.id, no: pe.no ?? null, name: pe.name, subject: pe.subject || "other",
        marks: pe.marks, note: pe.note || "",
        topics: pe.topics.map((t) => ({ id: t.id, name: t.name, grp: t.grp || "" })), deletedAt: null,
      });
      continue;
    }
    e.name = pe.name; e.marks = pe.marks; e.note = pe.note || ""; e.subject = pe.subject || e.subject;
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
  delete state.today[id]; // plan depends on pace and target
  return r;
}

export function duplicateRoutine(state, id, now = Date.now()) {
  const src = state.routines.find((x) => x.id === id);
  if (!src) return null;
  const copy = addRoutine(state, {
    name: src.name + " (নতুন রাউন্ড)", days: src.days, startDate: dayKey(now), targetReads: src.targetReads,
  }, now);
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
  for (const t of e.topics) markRead(state, t.id, now);
  return e.topics.length;
}

/* ---------- attempts ---------- */

/** input: { examId, score?, right?, wrong?, skipped?, neg?, outOf?, wrongTopicIds? } */
export function addAttempt(state, input, routine, now = Date.now()) {
  const e = state.exams.find((x) => x.id === input.examId);
  if (!e) return { error: "পরীক্ষা পাওয়া যায়নি" };
  const num = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  const right = num(input.right), wrong = num(input.wrong), skipped = num(input.skipped);
  let score = num(input.score);
  const a = {
    id: uid("a-"),
    examId: e.id,
    at: now,
    score: null,
    outOf: num(input.outOf),
    right, wrong, skipped,
    neg: !!input.neg,
    wrongTopicIds: input.wrongTopicIds || [],
    snap: { read: 0, total: e.topics.length },
  };
  if (right != null && wrong != null) {
    score = right - (a.neg ? wrong * 0.5 : 0);
    if (a.outOf == null) a.outOf = right + wrong + (skipped || 0) || null;
  }
  if (score == null) return { error: "প্রাপ্ত নম্বর (বা সঠিক ও ভুলের সংখ্যা) দিন" };
  a.score = score;
  if (a.outOf != null && score > a.outOf) return { error: "প্রাপ্ত নম্বর মোট নম্বরের বেশি হতে পারে না" };
  a.snap.read = e.topics.filter((t) => readList(state, t.id).length > 0).length;
  state.attempts.push(a);
  void routine;
  return { attempt: a };
}

export function updateAttempt(state, id, patch) {
  const a = state.attempts.find((x) => x.id === id);
  if (!a) return null;
  Object.assign(a, patch);
  if (Number.isFinite(a.right) && Number.isFinite(a.wrong)) {
    a.score = a.right - (a.neg ? a.wrong * 0.5 : 0);
  }
  return a;
}

export function deleteAttempt(state, id) {
  state.attempts = state.attempts.filter((a) => a.id !== id);
}

/** Remember the last "out of" for an exam's routine, to prefill the form. */
export function lastOutOf(state, routineId) {
  const ids = new Set(state.exams.filter((e) => e.routineId === routineId).map((e) => e.id));
  const l = state.attempts.filter((a) => ids.has(a.examId) && a.outOf).sort((a, b) => b.at - a.at);
  return l.length ? l[0].outOf : "";
}

/* ---------- today's plan ---------- */

export function ensureToday(state, routine, now = Date.now()) {
  const key = dayKey(now);
  let plan = state.today[routine.id];
  if (!plan || plan.key !== key) {
    const pace = paceInfo(state, routine, now);
    const size = todaySize(pace);
    plan = { key, ids: pickToday(state, routine, size, [], now) };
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
  try { obj = JSON.parse(text); } catch { return { error: "ফাইলটা পড়া গেল না (JSON ঠিক নেই)" }; }
  const s = obj && obj.app === "bcs-tracker" ? obj.data : obj;
  if (!s || s.v !== 1 || !Array.isArray(s.routines) || !Array.isArray(s.exams) || typeof s.reads !== "object") {
    return { error: "এটা এই অ্যাপের ব্যাকআপ ফাইল নয়" };
  }
  return { state: normalize(s) };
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

/* tiny re-exports the UI needs */
export { routineExams, examAttempts, examStats, attemptResult };
