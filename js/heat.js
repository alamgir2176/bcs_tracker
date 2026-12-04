// Syllabus heatmap: one picture of every subject → macro topic → micro topic, merged across routines.
//
// A routine topic is just a scheduling item ("read this on day 12"). A syllabus node is the real subject matter.
// data/syllabus.json maps routine topic ids to micro nodes (one topic may feed several nodes; a micro node
// belongs to exactly one macro node). Reads and exam results of every routine that touches a node are combined here.
// Routine pages keep their own per-routine counts; nothing in this file changes stored data.

import { readList, examAttempts, courseTestsFor, attemptResult, verdictThresholds, effTopics, dayKey, DAY } from "./logic.js";

const HEAT_TARGET = 2;          // reads of a node that count as "well read" (settings.heatTarget overrides)
const STALE_FACTOR = 3;         // a node not read for revisionDays × 3 is "stale"
const RECENT_ATTEMPTS = 5;      // exam results looked at per node
const MISS_PENALTY = 0.08;      // each exam where the learner tagged this node as a mistake lowers its result signal
const STALE_PENALTY = 0.8;      // stale nodes lose 20% of their overall value

export const METRICS = [
  { id: "overall", label: "সামগ্রিক" },
  { id: "reads", label: "পড়া" },
  { id: "score", label: "ফল" },
];

/** Structural checks for data/syllabus.json. Returns a list of problems (empty = fine). */
export function validateSyllabus(tree) {
  const errs = [];
  if (!tree || tree.schema !== 1 || !tree.subjects || !tree.maps) return ["syllabus.json এর কাঠামো ঠিক নেই"];
  const micro = new Set();
  for (const [sid, sub] of Object.entries(tree.subjects)) {
    for (const mac of sub.macros || []) {
      if (!mac.id || !mac.name) errs.push(`${sid}: ম্যাক্রো নোডের id/নাম নেই`);
      for (const mi of mac.micros || []) {
        if (!mi.id || !mi.name) errs.push(`${sid}/${mac.id}: মাইক্রো নোডের id/নাম নেই`);
        else if (micro.has(mi.id)) errs.push(`মাইক্রো id দুইবার: ${mi.id}`);
        else micro.add(mi.id);
      }
    }
  }
  for (const [tid, nodes] of Object.entries(tree.maps)) {
    if (!Array.isArray(nodes) || !nodes.length) errs.push(`${tid}: কোনো নোড নেই`);
    else for (const n of nodes) if (!micro.has(n)) errs.push(`${tid}: অচেনা নোড ${n}`);
  }
  for (const id of micro) if (!Object.values(tree.maps).some((l) => l.includes(id))) errs.push(`কোনো টপিক ${id} নোডে জোড়া নেই`);
  return errs;
}

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** red / yellow / green by the learner's own thresholds; "none" when there is nothing to judge. */
function status(value, T) {
  if (value == null) return "none";
  if (value < T.weak) return "red";
  if (value < T.good) return "yellow";
  return "green";
}

/** Everything the heatmap needs for one micro node. */
function microStats(state, node, topicIds, ctx) {
  const { target, T, now, routineName, examsByTopic } = ctx;

  // ----- reads, merged across routines; several reads of the node on one day count once -----
  const days = new Set();
  const perRoutine = new Map();
  let last = 0, present = 0;
  const topics = [];
  for (const tid of topicIds) {
    const home = ctx.topicHome.get(tid);
    if (!home) continue;                       // topic not in this learner's routines (or deleted)
    present++;
    const list = readList(state, tid);
    topics.push({ id: tid, name: home.name, count: list.length, routine: routineName(home.routineId) });
    const row = perRoutine.get(home.routineId) || { routineId: home.routineId, name: routineName(home.routineId), count: 0 };
    row.count += list.length;
    perRoutine.set(home.routineId, row);
    for (const ts of list) { days.add(dayKey(ts)); if (ts > last) last = ts; }
  }
  const reads = days.size;
  const readFrac = present ? clamp01(reads / target) : null;
  const stale = reads > 0 && now - last > (state.settings.revisionDays ?? 7) * STALE_FACTOR * DAY;

  // ----- exam results of every exam that re-tests or contains one of these topics -----
  const seen = new Set(), atts = [];
  let misses = 0;
  for (const tid of topicIds) for (const ex of examsByTopic.get(tid) || []) {
    for (const a of [...examAttempts(state, ex.id), ...courseTestsFor(state, ex.id)]) {
      if (seen.has(a.id)) continue;
      seen.add(a.id);
      atts.push(a);
      if ((a.wrongTopicIds || []).some((w) => topicIds.includes(w))) misses++;
    }
  }
  atts.sort((x, y) => x.at - y.at);
  const pcts = atts.slice(-RECENT_ATTEMPTS).map((a) => attemptResult(a).pct).filter((p) => p != null);
  const examAvg = avg(pcts);
  const scoreVal = examAvg == null ? null : clamp01(examAvg - MISS_PENALTY * Math.min(misses, 4));

  // ----- overall = what the learner has read, tempered by how exams went, tempered by staleness -----
  let overall = null;
  if (readFrac != null) {
    overall = scoreVal != null ? 0.5 * readFrac + 0.5 * scoreVal : readFrac;
    if (stale) overall *= STALE_PENALTY;
  } else if (scoreVal != null) overall = scoreVal;

  const val = { overall, reads: readFrac, score: scoreVal };
  return {
    id: node.id, name: node.name,
    inPlan: present > 0,                       // false: no routine of the learner covers this node yet
    reads, last: last || null, stale, target,
    routines: [...perRoutine.values()],
    topics: topics.sort((a, b) => a.count - b.count),
    exams: atts.length, examAvg, misses,
    value: val,
    status: { overall: status(overall, T), reads: present ? (reads === 0 ? "red" : reads >= target ? "green" : "yellow") : "none", score: status(scoreVal, T) },
  };
}

/** Roll child cells up into a macro/subject cell. Cells without data do not drag the average down. */
function rollUp(id, name, kids, T) {
  const value = {}, st = {};
  for (const m of ["overall", "reads", "score"]) {
    value[m] = avg(kids.map((k) => k.value[m]).filter((v) => v != null));
    st[m] = m === "reads"
      ? (value[m] == null ? "none" : value[m] >= 1 ? "green" : value[m] > 0 ? "yellow" : "red")
      : status(value[m], T);
  }
  const inPlan = kids.filter((k) => k.inPlan);
  return {
    id, name, value, status: st,
    inPlan: inPlan.length > 0,
    cells: kids.length, planned: inPlan.length,
    started: kids.filter((k) => k.reads > 0).length,
    stale: kids.filter((k) => k.stale).length,
    withExam: kids.filter((k) => k.exams > 0).length,
  };
}

/**
 * Build the whole heat tree.
 * @returns {{subjects: Array, coverage: {planned:number, total:number, started:number, withExam:number}}}
 *   subject → macros[] → micros[]; every level carries value{overall,reads,score} (0..1|null) and status{…}.
 */
export function heatTree(state, tree, blueprint, now = Date.now()) {
  const T = verdictThresholds(state);
  const target = Math.max(1, Number(state.settings.heatTarget) || HEAT_TARGET);

  // topic id → { routineId, exam } for every live topic; topic id → exams that contain or re-test it
  const topicHome = new Map(), examsByTopic = new Map();
  const live = state.exams.filter((e) => !e.deletedAt);
  for (const e of live) for (const t of e.topics) topicHome.set(t.id, { routineId: e.routineId, exam: e, name: t.name });
  for (const e of live) for (const t of effTopics(state, e)) {
    const l = examsByTopic.get(t.id) || []; l.push(e); examsByTopic.set(t.id, l);
  }
  const routineName = (id) => (state.routines.find((r) => r.id === id) || {}).name || "রুটিন";
  const ctx = { target, T, now, routineName, topicHome, examsByTopic };

  // micro node id → topic ids that feed it
  const feeds = new Map();
  for (const [tid, nodes] of Object.entries(tree.maps)) for (const n of nodes) {
    const l = feeds.get(n) || []; l.push(tid); feeds.set(n, l);
  }

  // Topics the map does not know (custom, duplicated or imported routines, new pack revisions) are never dropped:
  // they land in a "বিবিধ" node of their subject, or in a "বিবিধ" row of their own when the subject has no tree.
  const mapped = new Set(Object.keys(tree.maps));
  const strays = new Map();
  for (const e of live) for (const t of e.topics) {
    if (mapped.has(t.id) || t.name.startsWith("সম্পূর্ণ সিলেবাস")) continue;   // whole-subject test topics are not syllabus nodes
    const key = tree.subjects[e.subject] ? e.subject : "_other";
    const l = strays.get(key) || []; l.push(t.id); strays.set(key, l);
  }
  const withStrays = (id, macros) => {
    const ids = strays.get(id);
    if (!ids || !ids.length) return macros;
    return [...macros, { id: id + ".mx", name: "বিবিধ", micros: [{ id: id + ".other", name: "বিবিধ (ম্যাপে নেই)", _topics: ids }] }];
  };
  const bp = strays.has("_other") ? [...blueprint, { id: "_other", name: "বিবিধ", short: "বিবিধ" }] : blueprint;

  const subjects = bp.map((b) => {
    const def = b.id === "_other" ? { macros: [] } : tree.subjects[b.id];
    if (!def) return { id: b.id, name: b.name, short: b.short, mapped: false, value: { overall: null, reads: null, score: null }, status: { overall: "none", reads: "none", score: "none" }, macros: [], cells: 0, planned: 0 };
    const macros = withStrays(b.id, def.macros).map((mac) => {
      const micros = mac.micros.map((mi) => microStats(state, mi, mi._topics || feeds.get(mi.id) || [], ctx));
      return { ...rollUp(mac.id, mac.name, micros, T), micros };
    });
    const flat = macros.flatMap((m) => m.micros);
    return { ...rollUp(b.id, b.name, flat, T), short: b.short, mapped: true, macros };
  });

  const flat = subjects.flatMap((s) => s.macros.flatMap((m) => m.micros));
  return {
    subjects, target,
    coverage: {
      mappedSubjects: subjects.filter((s) => s.mapped).length,
      total: flat.length,
      planned: flat.filter((c) => c.inPlan).length,
      started: flat.filter((c) => c.reads > 0).length,
      withExam: flat.filter((c) => c.exams > 0).length,
    },
  };
}
