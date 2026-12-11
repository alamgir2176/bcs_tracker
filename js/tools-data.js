// Data rules for the "সরঞ্জাম" (tools) page: tasks, countdowns, notes, roadmaps, study sessions.
// Pure functions over the app state, so they run in node tests. Every collection is a top-level array of records
// with an `id`; sync.js stamps and merges them like routines and exams.

import { dayKey, addDays, uid, DAY } from "./logic.js";
import { VOCAB } from "./vocab333.js";

export const LIMITS = { decks: 200, cards: 2500, cardChars: 400, tasks: 3000, countdowns: 300, notes: 1000, roadmaps: 200, habits: 100, sessions: 8000, steps: 300, noteChars: 20000, title: 300 };
const clip = (s, n) => String(s ?? "").slice(0, n);
const COLLS = ["tasks", "countdowns", "notes", "roadmaps", "sessions", "decks", "cards", "events", "plans", "habits"];

export function ensureCollections(state) {
  for (const k of COLLS) if (!Array.isArray(state[k])) state[k] = [];
  return state;
}

/* ---------- first-time samples: fixed ids, so devices that seed separately still end up with one copy ---------- */

export function seedTools(state, now = Date.now()) {
  ensureCollections(state);
  const flash = seedFlash(state, now);
  if (state.settings.toolsSeeded) return flash;
  state.settings.toolsSeeded = true;
  const t = dayKey(now);
  const has = (coll, id) => state[coll].some((x) => x.id === id);
  const put = (coll, rec) => { if (!has(coll, rec.id)) state[coll].push(rec); };
  put("tasks", { id: "seed-task-1", title: "আজকের পড়ার তালিকা দেখে নিন", done: false, due: t, prio: 0, createdAt: now });
  put("tasks", { id: "seed-task-2", title: "একটা মডেল টেস্ট দিন", done: false, due: addDays(t, 3), prio: 1, createdAt: now });
  put("tasks", { id: "seed-task-3", title: "সপ্তাহের পড়া রিভিশন", done: false, due: addDays(t, 7), prio: 0, createdAt: now });
  put("countdowns", { id: "seed-cd-1", title: "নমুনা মিশন (নিজের তারিখ দিন)", date: addDays(t, 30), time: "", pinned: true, createdAt: now });
  put("notes", { id: "seed-note-1", title: "স্বাগতম", body: "এখানে যা খুশি লিখে রাখুন: সূত্র, মনে রাখার কৌশল, ভুলের তালিকা।\n\nসরঞ্জাম পেইজের সব নমুনা আপনি বদলাতে বা মুছতে পারবেন।", pinned: false, createdAt: now, edited: now });
  put("roadmaps", { id: "seed-road-1", title: "নমুনা রোডম্যাপ: প্রিলি প্রস্তুতি", goal: addDays(t, 120), createdAt: now, steps: [
    { id: "s1", title: "সিলেবাস পড়ে বিষয় ভাগ করা", date: addDays(t, 3), done: false },
    { id: "s2", title: "প্রথম রাউন্ডের পড়া শেষ", date: addDays(t, 45), done: false },
    { id: "s3", title: "সাপ্তাহিক মডেল টেস্ট শুরু", date: addDays(t, 60), done: false },
    { id: "s4", title: "দুর্বল টপিকের রিভিশন", date: addDays(t, 90), done: false },
    { id: "s5", title: "শেষ প্রস্তুতি ও পরীক্ষা", date: addDays(t, 120), done: false },
  ] });
  return true;
}

let removedSamples = [];
/** Keys ("deck:id" / "card:id") of the old sample cards removed by the last seed run, so the caller can tombstone them. */
export function takeRemoved() { const r = removedSamples; removedSamples = []; return r; }

export function greBack([, pos, bn, syn, ant, sent]) {
  return `${bn} (${pos})\nসমার্থক: ${syn}\n` + (ant ? `বিপরীত: ${ant}\n` : "") + `“${sent}”`;
}

/** One-time: swap the 5 sample words for the 333 high-frequency GRE words (Barron's "Hit Parade"). Fixed ids, so devices seed identically. */
function seedFlash(state, now) {
  if (state.settings.greSeeded) return false;
  state.settings.greSeeded = true; state.settings.flashSeeded = true;
  const oldDeck = state.decks.some((d) => d.id === "seed-deck-1");
  if (oldDeck) removedSamples.push("deck:seed-deck-1");
  state.decks = state.decks.filter((d) => d.id !== "seed-deck-1");
  state.cards = state.cards.filter((c) => { const drop = /^seed-card-\d+$/.test(c.id) && c.deck === "seed-deck-1"; if (drop) removedSamples.push("card:" + c.id); return !drop; });
  const t = dayKey(now);
  if (!state.decks.some((d) => d.id === "seed-gre")) state.decks.push({ id: "seed-gre", title: "GRE ৩৩৩ (Hit Parade)", createdAt: now });
  const have = new Set(state.cards.map((c) => c.id));
  VOCAB.forEach((row, i) => { const id = "seed-gre-" + i; if (!have.has(id)) state.cards.push({ id, deck: "seed-gre", front: row[0], back: greBack(row), box: 0, due: t, reps: 0, lapses: 0, createdAt: now + i }); });
  return true;
}

/** Add a ready-made deck (from deck-data.js). Fixed ids, so adding it on two devices still ends in one copy. Returns the number of cards added. */
export function addPresetDeck(state, preset, now = Date.now()) {
  ensureCollections(state);
  if (preset.replaces) removeDeck(state, preset.replaces); // older version of the same deck (its cards had pictures that did not show)
  if (!state.decks.some((d) => d.id === preset.id)) { if (state.decks.length >= LIMITS.decks) return 0; state.decks.push({ id: preset.id, title: preset.title, createdAt: now }); }
  const have = new Set(state.cards.map((c) => c.id)), t = dayKey(now);
  let n = 0;
  preset.cards.forEach(([front, back], i) => {
    const id = preset.id + "-" + i;
    if (have.has(id) || state.cards.length >= LIMITS.cards) return;
    state.cards.push({ id, deck: preset.id, front: clip(front, LIMITS.cardChars), back: clip(back, LIMITS.cardChars), box: 0, due: t, reps: 0, lapses: 0, createdAt: now + i }); n++;
  });
  return n;
}

/* ---------- tasks ---------- */

export function addTask(state, { title, due = null, prio = 0 }, now = Date.now()) {
  ensureCollections(state);
  const name = clip(title, LIMITS.title).trim();
  if (!name || state.tasks.length >= LIMITS.tasks) return null;
  const task = { id: uid("tk-"), title: name, done: false, due: due || null, prio: prio ? 1 : 0, createdAt: now };
  state.tasks.push(task);
  return task;
}

export function toggleTask(state, id, now = Date.now()) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return null;
  t.done = !t.done;
  if (t.done) t.doneAt = now; else delete t.doneAt;
  return t;
}

/** open tasks grouped for display: overdue / today / upcoming / undated, each by priority then date */
export function groupTasks(state, now = Date.now()) {
  const today = dayKey(now);
  const open = (state.tasks || []).filter((t) => !t.done);
  const cmp = (a, b) => (b.prio || 0) - (a.prio || 0) || String(a.due || "9").localeCompare(String(b.due || "9")) || a.createdAt - b.createdAt;
  return {
    overdue: open.filter((t) => t.due && t.due < today).sort(cmp),
    today: open.filter((t) => t.due === today).sort(cmp),
    upcoming: open.filter((t) => t.due && t.due > today).sort(cmp),
    undated: open.filter((t) => !t.due).sort(cmp),
    done: (state.tasks || []).filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)),
  };
}

/** tasks needing attention today: overdue or due today */
export function dueNow(state, now = Date.now()) {
  const g = groupTasks(state, now);
  return [...g.overdue, ...g.today];
}

/* ---------- countdowns ---------- */

export function targetTime(c) {
  const [y, m, d] = String(c.date || "").split("-").map(Number);
  if (!y || !m || !d) return null;
  const [hh, mm] = /^\d{1,2}:\d{2}$/.test(c.time || "") ? c.time.split(":").map(Number) : [0, 0];
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

/** { ms, days, hours, mins, secs, past } — `days` counts whole calendar days remaining */
export function remaining(c, now = Date.now()) {
  const t = targetTime(c);
  if (t == null) return null;
  const ms = t - now, a = Math.abs(ms);
  return { ms, past: ms < 0, days: Math.floor(a / DAY), hours: Math.floor((a % DAY) / 36e5), mins: Math.floor((a % 36e5) / 6e4), secs: Math.floor((a % 6e4) / 1e3) };
}

export function sortedCountdowns(state, now = Date.now()) {
  const list = (state.countdowns || []).filter((c) => targetTime(c) != null);
  const up = list.filter((c) => targetTime(c) >= now).sort((a, b) => targetTime(a) - targetTime(b));
  const past = list.filter((c) => targetTime(c) < now).sort((a, b) => targetTime(b) - targetTime(a));
  return { up, past };
}

/** the one to show on small cards: a pinned upcoming one first, else the nearest upcoming */
export function featuredCountdown(state, now = Date.now()) {
  const { up } = sortedCountdowns(state, now);
  return up.find((c) => c.pinned) || up[0] || null;
}

/* ---------- notes ---------- */

export function sortedNotes(state, q = "") {
  const s = String(q).trim().toLowerCase();
  return (state.notes || [])
    .filter((n) => !s || (n.title + " " + n.body).toLowerCase().includes(s))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.edited || 0) - (a.edited || 0));
}

export function saveNote(state, id, { title, body, pinned }, now = Date.now()) {
  ensureCollections(state);
  let n = id && state.notes.find((x) => x.id === id);
  if (!n) {
    if (state.notes.length >= LIMITS.notes) return null;
    n = { id: id || uid("nt-"), title: "", body: "", pinned: false, createdAt: now, edited: now };
    state.notes.push(n);
  }
  if (title != null) n.title = clip(title, LIMITS.title);
  if (body != null) n.body = clip(body, LIMITS.noteChars);
  if (pinned != null) n.pinned = !!pinned;
  n.edited = now;
  return n;
}

/* ---------- roadmaps ---------- */

export function addRoadmap(state, { title, goal = null, steps = [] }, now = Date.now()) {
  ensureCollections(state);
  const name = clip(title, LIMITS.title).trim();
  if (!name || state.roadmaps.length >= LIMITS.roadmaps) return null;
  const r = { id: uid("rm-"), title: name, goal: goal || null, createdAt: now, steps: [] };
  state.roadmaps.push(r);
  for (const s of steps) addStep(r, s);
  return r;
}

export function addStep(road, { title, date = null }) {
  const name = clip(title, LIMITS.title).trim();
  if (!name || road.steps.length >= LIMITS.steps) return null;
  const s = { id: uid("st-"), title: name, date: date || null, done: false };
  road.steps.push(s);
  return s;
}

export function moveStep(road, id, dir) {
  const i = road.steps.findIndex((s) => s.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= road.steps.length) return false;
  [road.steps[i], road.steps[j]] = [road.steps[j], road.steps[i]];
  return true;
}

export function roadProgress(road, now = Date.now()) {
  const total = road.steps.length, done = road.steps.filter((s) => s.done).length;
  const today = dayKey(now);
  const next = road.steps.find((s) => !s.done) || null;
  const late = road.steps.filter((s) => !s.done && s.date && s.date < today).length;
  return { total, done, frac: total ? done / total : 0, next, late };
}

/* ---------- study sessions ---------- */

export function addSession(state, { mins, subject = "", label = "", at = Date.now() }) {
  ensureCollections(state);
  const m = Math.round(Number(mins));
  if (!Number.isFinite(m) || m < 1 || m > 600) return null;
  const s = { id: uid("ss-"), at, mins: m, subject: clip(subject, 60), label: clip(label, 120) };
  state.sessions.push(s);
  if (state.sessions.length > LIMITS.sessions) {
    state.sessions.sort((a, b) => a.at - b.at);
    state.sessions.splice(0, state.sessions.length - LIMITS.sessions);
  }
  return s;
}

/** minutes per day key for the last `days` days (oldest first) */
export function studyByDay(state, days = 14, now = Date.now()) {
  const out = [];
  const byKey = new Map();
  for (const s of state.sessions || []) byKey.set(dayKey(s.at), (byKey.get(dayKey(s.at)) || 0) + s.mins);
  const today = dayKey(now);
  for (let i = days - 1; i >= 0; i--) { const k = addDays(today, -i); out.push({ key: k, mins: byKey.get(k) || 0 }); }
  return out;
}

/** minutes per subject within the last `days` days, most first */
export function studyBySubject(state, days = 30, now = Date.now()) {
  const from = now - days * DAY, by = new Map();
  for (const s of state.sessions || []) if (s.at >= from) by.set(s.subject || "", (by.get(s.subject || "") || 0) + s.mins);
  return [...by.entries()].map(([subject, mins]) => ({ subject, mins })).sort((a, b) => b.mins - a.mins);
}

/** consecutive days (ending today, or yesterday if nothing yet today) with at least `min` minutes */
export function studyStreak(state, min = 20, now = Date.now()) {
  const days = studyByDay(state, 120, now);
  let i = days.length - 1;
  if (days[i].mins < min) i--;
  let n = 0;
  for (; i >= 0 && days[i].mins >= min; i--) n++;
  return n;
}

/** "২ ঘণ্টা ৫ মিনিট" style text from minutes */
export function fmtMins(m, bn) {
  const h = Math.floor(m / 60), r = m % 60, f = bn || String;
  if (!h) return `${f(r)} মিনিট`;
  return r ? `${f(h)} ঘণ্টা ${f(r)} মিনিট` : `${f(h)} ঘণ্টা`;
}

/* ---------- flashcards ---------- */

const BOX_DAYS = [0, 1, 3, 7, 16, 35, 70];           // days until the next review, by box (box 0 = new or just forgotten)
export const GRADES = [["again", "ভুল"], ["hard", "কঠিন"], ["good", "ঠিক"], ["easy", "সহজ"]];

export function addDeck(state, title, now = Date.now()) {
  ensureCollections(state);
  const name = clip(title, LIMITS.title).trim();
  if (!name || state.decks.length >= LIMITS.decks) return null;
  const d = { id: uid("dk-"), title: name, createdAt: now };
  state.decks.push(d);
  return d;
}

export function addCard(state, deckId, front, back, now = Date.now()) {
  ensureCollections(state);
  const f = clip(front, LIMITS.cardChars).trim(), b = clip(back, LIMITS.cardChars).trim();
  if (!f || !b || state.cards.length >= LIMITS.cards || !state.decks.some((d) => d.id === deckId)) return null;
  const c = { id: uid("cd-"), deck: deckId, front: f, back: b, box: 0, due: dayKey(now), reps: 0, lapses: 0, createdAt: now };
  state.cards.push(c);
  return c;
}

/** "front | back" per line (tab, "|" or ";" also work, and a CSV with two columns). Returns { added, skipped }. */
export function importCards(state, deckId, text, now = Date.now()) {
  let added = 0, skipped = 0;
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^(.*?)\s*(?:\t|\||;|,)\s*(.+)$/);
    if (m && addCard(state, deckId, m[1], m[2], now)) added++; else skipped++;
  }
  return { added, skipped };
}

export function removeDeck(state, deckId) {
  state.decks = state.decks.filter((d) => d.id !== deckId);
  state.cards = state.cards.filter((c) => c.deck !== deckId);
}

/** cards due today or earlier, oldest due first; new cards (reps 0) are capped so a big import does not flood one day */
export function dueCards(state, deckId = null, now = Date.now(), newLimit = 20) {
  const today = dayKey(now);
  const all = (state.cards || []).filter((c) => (!deckId || c.deck === deckId) && c.due <= today);
  const seen = all.filter((c) => c.reps > 0).sort((a, b) => a.due.localeCompare(b.due) || a.createdAt - b.createdAt);
  const fresh = all.filter((c) => c.reps === 0).sort((a, b) => a.createdAt - b.createdAt).slice(0, newLimit);
  return [...seen, ...fresh];
}

/** Move a card after an answer. `again` keeps it due today so the session shows it once more. */
export function gradeCard(card, grade, now = Date.now()) {
  const today = dayKey(now);
  card.reps = (card.reps || 0) + 1;
  card.last = now;
  if (grade === "again") { card.box = 0; card.lapses = (card.lapses || 0) + 1; card.due = today; return card; }
  const step = grade === "easy" ? 2 : grade === "good" ? 1 : 0;
  card.box = Math.min(BOX_DAYS.length - 1, (card.box || 0) + step);
  const days = grade === "hard" ? Math.max(1, Math.round(BOX_DAYS[card.box] / 2)) : Math.max(1, BOX_DAYS[card.box]);
  card.due = addDays(today, days);
  return card;
}

export function deckStats(state, deckId, now = Date.now()) {
  const cards = (state.cards || []).filter((c) => c.deck === deckId);
  const today = dayKey(now);
  return { total: cards.length, due: dueCards(state, deckId, now).length, fresh: cards.filter((c) => !c.reps).length, mature: cards.filter((c) => (c.box || 0) >= 4).length };
}

export function totalDue(state, now = Date.now()) { return dueCards(state, null, now).length; }
