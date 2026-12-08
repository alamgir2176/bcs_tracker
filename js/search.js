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

/** Places a person might want to jump to, with the words they might type for them. */
export const PAGES = [
  ["home", "হোম", "হোম মূল পাতা dashboard"], ["today", "আজকের পড়া", "আজ পড়া তালিকা today"], ["exams", "পরীক্ষা", "পরীক্ষা তালিকা exam"],
  ["analysis", "বিশ্লেষণ", "বিশ্লেষণ analysis ফল পড়া রুটিনের তুলনা হিটম্যাপ"], ["settings", "সেটিংস ও প্রোফাইল", "সেটিংস প্রোফাইল নাম লক্ষ্য অ্যাকাউন্ট সিঙ্ক লগআউট লগইন ব্যাকআপ থিম রাত দিন বার্তা নিয়ম রুটিন settings backup logout"],
  ["tools", "সরঞ্জাম", "সরঞ্জাম টুলস tools"], ["tools/cal", "ক্যালেন্ডার", "ক্যালেন্ডার ছুটি তারিখ calendar"], ["tools/plan", "দিনের ছক", "দিনের ছক রুটিন সময় plan schedule"],
  ["tools/tasks", "কাজ", "কাজ টু-ডু task todo"], ["tools/countdown", "কাউন্টডাউন", "কাউন্টডাউন উল্টো গণনা countdown"], ["tools/road", "রোডম্যাপ", "রোডম্যাপ ধাপ roadmap"],
  ["tools/notes", "নোট", "নোট notes"], ["tools/flash", "ফ্ল্যাশকার্ড", "ফ্ল্যাশকার্ড কার্ড শব্দ GRE flashcard"], ["tools/dict", "অভিধান", "অভিধান ডিকশনারি শব্দ অর্থ সমার্থক বিপরীত dictionary meaning synonym antonym"], ["tools/qa", "প্রশ্ন বিশ্লেষণ", "প্রশ্ন বিশ্লেষণ বিসিএস প্রশ্ন কোন টপিক থেকে কত প্রশ্ন গুরুত্বপূর্ণ টপিক question count analysis"], ["tools/habit", "অভ্যাস", "অভ্যাস হ্যাবিট ধারাবাহিকতা habit streak"], ["tools/timer", "টাইমার", "টাইমার পোমোডোরো ঘড়ি timer"],
].map(([to, title, words]) => ({ to, title, words }));

/**
 * Everything searchable in one pass. Every word typed must appear (any order).
 * @returns {{sections: Array<{id:string,title:string,items:Array<{title:string,sub:string,tag?:string,to:string|object}>}>, total:number}}
 * `to` is a route, or { node } / { routine } for the few places that need more than a route.
 */
export function searchEverything(state, tree, query, { holidays = [] } = {}) {
  const tokens = normalize(query).split(" ").filter(Boolean);
  if (!tokens.length) return { sections: [], total: 0 };
  const routineName = (id) => (state.routines.find((r) => r.id === id) || {}).name || "";
  const subj = (id) => (subjectInfo(id) || {}).name || "";
  const S = (id, title) => ({ id, title, items: [] });
  const sec = { pages: S("pages", "পেইজ ও সেটিং"), routines: S("routines", "রুটিন"), exams: S("exams", "পরীক্ষা"), topics: S("topics", "টপিক"), nodes: S("nodes", "সিলেবাসের নোড"),
    habit: S("habit", "অভ্যাস"), tasks: S("tasks", "কাজ"), cards: S("cards", "ফ্ল্যাশকার্ড"), notes: S("notes", "নোট"), road: S("road", "রোডম্যাপ"), cd: S("cd", "কাউন্টডাউন"), cal: S("cal", "ইভেন্ট ও ছুটি"), plan: S("plan", "দিনের ছক") };

  for (const p of PAGES) if (hit(`${p.title} ${p.words}`, tokens)) sec.pages.items.push({ title: p.title, sub: "", to: p.to });
  for (const r of state.routines || []) if (hit(r.name, tokens)) sec.routines.items.push({ title: r.name, sub: r.archived ? "আর্কাইভ" : "", to: { routine: r.id } });
  for (const e of (state.exams || []).filter((x) => !x.deletedAt)) {
    if (hit(`${e.name} ${subj(e.subject)} ${e.note || ""}`, tokens)) sec.exams.items.push({ title: e.name, sub: [routineName(e.routineId), subj(e.subject)].filter(Boolean).join(" · "), to: "exam/" + encodeURIComponent(e.id) });
    for (const t of e.topics || []) if (hit(t.name, tokens)) sec.topics.items.push({ title: t.name, sub: `${e.name} · ${routineName(e.routineId)}`, tag: (state.reads[t.id] || []).length ? `${(state.reads[t.id] || []).length}` : "", read: (state.reads[t.id] || []).length, to: "exam/" + encodeURIComponent(e.id) });
  }
  for (const [sid, sb] of Object.entries((tree && tree.subjects) || {})) for (const mac of sb.macros) for (const mi of mac.micros)
    if (hit(`${mi.name} ${mac.name} ${subj(sid)}`, tokens)) sec.nodes.items.push({ title: mi.name, sub: `${subj(sid)} › ${mac.name}`, to: { node: mi.id, subject: sid } });
  for (const b of state.habits || []) if (hit(b.title, tokens)) sec.habit.items.push({ title: b.title, sub: "", to: "tools/habit" });
  for (const t of state.tasks || []) if (hit(t.title, tokens)) sec.tasks.items.push({ title: t.title, sub: t.due || "", tag: t.done ? "শেষ" : "", to: "tools/tasks" });
  for (const c of state.cards || []) if (hit(`${c.front} ${c.back}`, tokens)) sec.cards.items.push({ title: c.front, sub: String(c.back).split("\n")[0], to: "tools/flash" });
  for (const n of state.notes || []) if (hit(`${n.title} ${n.body}`, tokens)) {
    const body = String(n.body || ""), at = normalize(body).indexOf(tokens[0]);
    sec.notes.items.push({ title: n.title || "শিরোনামহীন", sub: at > 0 ? "…" + body.slice(Math.max(0, at - 20), at + 50).replace(/\s+/g, " ") : body.slice(0, 60).replace(/\s+/g, " "), to: "tools/notes" });
  }
  for (const r of state.roadmaps || []) {
    if (hit(r.title, tokens)) sec.road.items.push({ title: r.title, sub: "", to: "tools/road" });
    for (const s of r.steps || []) if (hit(s.title, tokens)) sec.road.items.push({ title: s.title, sub: r.title, to: "tools/road" });
  }
  for (const c of state.countdowns || []) if (hit(c.title, tokens)) sec.cd.items.push({ title: c.title, sub: c.date, to: "tools/countdown" });
  for (const e of state.events || []) if (hit(e.title, tokens)) sec.cal.items.push({ title: e.title, sub: e.date, to: "tools/cal" });
  for (const h of holidays) if (hit(h.name, tokens)) sec.cal.items.push({ title: h.name, sub: h.date + (h.approx ? " · আনুমানিক" : ""), to: "tools/cal" });
  for (const b of state.plans || []) if (hit(b.title, tokens)) sec.plan.items.push({ title: b.title, sub: `${b.start}–${b.end}`, to: "tools/plan" });

  const sections = Object.values(sec).filter((s) => s.items.length);
  return { sections, total: sections.reduce((a, s) => a + s.items.length, 0) };
}
