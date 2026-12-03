// Global search over exams, topics and syllabus nodes. Pure: takes state + syllabus tree, returns plain rows.
import { subjectInfo } from "./blueprint.js";

const BN = "০১২৩৪৫৬৭৮৯";
/** lower-case, Bengali digits → ASCII, collapse spaces, so "পরীক্ষা ১২" finds "পরীক্ষা 12" and the reverse. */
export function normalize(s) {
  return String(s ?? "").normalize("NFC").toLowerCase().replace(/[০-৯]/g, (d) => String(BN.indexOf(d))).replace(/\s+/g, " ").trim();
}

const hit = (hay, tokens) => { const h = normalize(hay); return tokens.every((t) => h.includes(t)); };

/**
 * @returns {{exams: Array, topics: Array, nodes: Array, total: number}} each list capped at `limit`
 * Every word typed must appear (in any order). Archived routines are still searched; deleted exams are not.
 */
export function searchAll(state, tree, query, { limit = 8 } = {}) {
  const tokens = normalize(query).split(" ").filter(Boolean);
  if (!tokens.length) return { exams: [], topics: [], nodes: [], total: 0 };
  const routineName = (id) => (state.routines.find((r) => r.id === id) || {}).name || "";
  const live = state.exams.filter((e) => !e.deletedAt);
  const subj = (id) => (subjectInfo(id) || {}).name || "";

  const exams = [], topics = [];
  for (const e of live) {
    if (hit(`${e.name} ${subj(e.subject)} ${e.note || ""}`, tokens)) exams.push({ id: e.id, name: e.name, routine: routineName(e.routineId), subject: subj(e.subject) });
    for (const t of e.topics) {
      if (hit(t.name, tokens)) topics.push({ id: t.id, name: t.name, examId: e.id, exam: e.name, routine: routineName(e.routineId), reads: (state.reads[t.id] || []).length });
    }
  }
  const nodes = [];
  for (const [sid, sub] of Object.entries((tree && tree.subjects) || {})) {
    for (const mac of sub.macros) for (const mi of mac.micros) {
      if (hit(`${mi.name} ${mac.name} ${subj(sid)}`, tokens)) nodes.push({ id: mi.id, name: mi.name, macro: mac.name, subjectId: sid, subject: subj(sid) });
    }
  }
  const cap = (l) => l.slice(0, limit);
  return { exams: cap(exams), topics: cap(topics), nodes: cap(nodes), total: exams.length + topics.length + nodes.length, more: { exams: Math.max(0, exams.length - limit), topics: Math.max(0, topics.length - limit), nodes: Math.max(0, nodes.length - limit) } };
}
