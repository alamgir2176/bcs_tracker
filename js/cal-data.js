// Calendar logic (pure): Bangla date, events, and the per-day aggregation of everything dated in the app.
import { dayKey, addDays, uid } from "./logic.js";
import { HOLIDAYS } from "./holidays.js";

export const LIMIT_EVENTS = 3000;
export const BN_MONTHS = ["বৈশাখ", "জ্যৈষ্ঠ", "আষাঢ়", "শ্রাবণ", "ভাদ্র", "আশ্বিন", "কার্তিক", "অগ্রহায়ণ", "পৌষ", "মাঘ", "ফাল্গুন", "চৈত্র"];
export const EN_MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
export const WEEKDAYS = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
// Bangladesh's revised calendar: each month's first day as [gregorian month, day], in Gregorian order from January.
// বৈশাখ–আশ্বিন ৩১ দিন, কার্তিক–চৈত্র ৩০ দিন, ফাল্গুন ২৯ (লিপ বছরে ৩০)।
const STARTS = [[1, 15, 9], [2, 14, 10], [3, 15, 11], [4, 14, 0], [5, 15, 1], [6, 15, 2], [7, 16, 3], [8, 16, 4], [9, 16, 5], [10, 17, 6], [11, 16, 7], [12, 16, 8]];

function parts(key) { const [y, m, d] = String(key).split("-").map(Number); return { y, m, d }; }
const utc = (y, m, d) => Date.UTC(y, m - 1, d);

/** Bangla date for a "YYYY-MM-DD" key: { d, m (0-11), y, name }. */
export function bnDate(key) {
  const { y, m, d } = parts(key);
  let s = null;
  for (const st of STARTS) if (m > st[0] || (m === st[0] && d >= st[1])) s = st;
  let sy = y;
  if (!s) { s = STARTS[11]; sy = y - 1; }
  const day = Math.round((utc(y, m, d) - utc(sy, s[0], s[1])) / 86400000) + 1;
  const by = (m > 4 || (m === 4 && d >= 14)) ? y - 593 : y - 594;
  return { d: day, m: s[2], y: by, name: BN_MONTHS[s[2]] };
}

/* ---------- user events ---------- */

export function addEvent(state, { title, date, time = "" }, now = Date.now()) {
  state.events ||= [];
  const name = String(title || "").trim().slice(0, 200);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date || "") || state.events.length >= LIMIT_EVENTS) return null;
  const ev = { id: uid("ev-"), title: name, date, time: /^\d{2}:\d{2}$/.test(time) ? time : "", createdAt: now };
  state.events.push(ev);
  return ev;
}

/* ---------- aggregation ---------- */

export const KINDS = {
  hol: { color: "var(--red)", label: "ছুটি" },
  event: { color: "#3b82f6", label: "ইভেন্ট" },
  task: { color: "var(--green)", label: "কাজ" },
  road: { color: "#8b5cf6", label: "ধাপ" },
  cd: { color: "var(--marigold)", label: "কাউন্টডাউন" },
  card: { color: "#14b8a6", label: "রিভিউ" },
  study: { color: "var(--muted)", label: "পড়া" },
};

/** Every dated thing in the app, indexed by day. Rebuilt on each call; cheap at this data size. */
export function indexByDay(state, extraHolidays = HOLIDAYS) {
  const map = new Map();
  const put = (key, it) => { if (!key) return; (map.get(key) || map.set(key, []).get(key)).push(it); };
  for (const h of extraHolidays) put(h.date, { kind: "hol", title: h.name, approx: h.approx });
  for (const e of state.events || []) put(e.date, { kind: "event", title: e.title, time: e.time, id: e.id });
  for (const t of state.tasks || []) if (t.due && !t.done) put(t.due, { kind: "task", title: t.title, id: t.id });
  for (const r of state.roadmaps || []) for (const s of r.steps || []) if (s.date) put(s.date, { kind: "road", title: s.title, sub: r.title, done: !!s.done });
  for (const c of state.countdowns || []) put(c.date, { kind: "cd", title: c.title, time: c.time });
  const dueCards = new Map();
  for (const c of state.cards || []) if (c.due) dueCards.set(c.due, (dueCards.get(c.due) || 0) + 1);
  for (const [k, n] of dueCards) put(k, { kind: "card", title: "কার্ড রিভিউ", n });
  const mins = new Map();
  for (const s of state.sessions || []) { const k = dayKey(s.at); mins.set(k, (mins.get(k) || 0) + (s.mins || 0)); }
  for (const [k, n] of mins) put(k, { kind: "study", title: "পড়েছেন", mins: n });
  return map;
}

/** Days of a month laid out Saturday-first (Bangladesh week); leading/trailing days are null. */
export function monthGrid(y, m) {
  const first = new Date(y, m, 1), lead = (first.getDay() + 1) % 7, n = new Date(y, m + 1, 0).getDate();
  const cells = Array(lead).fill(null);
  for (let d = 1; d <= n; d++) cells.push(`${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  return cells;
}

export const isFriday = (key) => { const { y, m, d } = parts(key); return new Date(y, m - 1, d).getDay() === 5; };
export const weekdayOf = (key) => { const { y, m, d } = parts(key); return WEEKDAYS[new Date(y, m - 1, d).getDay()]; };

/** Next holiday on or after a day. */
export function nextHoliday(from, list = HOLIDAYS) {
  return list.filter((h) => h.date >= from).sort((a, b) => (a.date < b.date ? -1 : 1))[0] || null;
}
export { addDays };
