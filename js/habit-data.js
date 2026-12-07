// Habit tracker data rules: `habits` is a top-level array like every other tool collection, so it syncs the same way.
// A habit keeps the list of day keys ("2026-12-07") it was done on, newest 400 only.
import { dayKey, addDays, uid } from "./logic.js";
import { ICONS, iconKey } from "./plan-data.js";

export const HABIT_LIMIT = 100, HABIT_DAYS = 400;
export const SUGGESTIONS = [["সকালে পত্রিকা পড়া", "notes"], ["১০টা নতুন শব্দ শেখা", "book"], ["ঘণ্টা ধরে মনোযোগী পড়া", "bolt"], ["পানি পান (৮ গ্লাস)", "droplet"], ["মডেল টেস্ট রিভিশন", "book"], ["রাতে তাড়াতাড়ি ঘুম", "moon"]];
export { ICONS };

export function addHabit(state, { title, icon = "bolt" }, now = Date.now()) {
  if (!Array.isArray(state.habits)) state.habits = [];
  const name = String(title ?? "").trim().slice(0, 120);
  if (!name || state.habits.length >= HABIT_LIMIT) return null;
  const hb = { id: uid("hb-"), title: name, icon: iconKey(icon), days: [], createdAt: now };
  state.habits.push(hb);
  return hb;
}

export const isDone = (hb, key) => (hb.days || []).includes(key);

/** Mark or unmark one day. Future days are refused. Returns the new state of that day. */
export function toggleDay(hb, key, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key > dayKey(now)) return isDone(hb, key);
  const set = new Set(hb.days || []);
  if (set.has(key)) set.delete(key); else set.add(key);
  hb.days = [...set].sort().slice(-HABIT_DAYS);
  return set.has(key);
}

/** Days in a row up to today. A day that is not done yet does not break the streak until the day is over. */
export function streak(hb, now = Date.now()) {
  const set = new Set(hb.days || []);
  let k = dayKey(now), n = 0;
  if (!set.has(k)) k = addDays(k, -1);
  while (set.has(k) && n < 5000) { n++; k = addDays(k, -1); }
  return n;
}

export function bestStreak(hb) {
  const days = [...new Set(hb.days || [])].sort();
  let best = 0, run = 0, prev = null;
  for (const d of days) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return best;
}

/** Share of the last `n` days (counted from the day the habit was made) that were done, 0..1. */
export function rate(hb, n = 30, now = Date.now()) {
  const today = dayKey(now), start = dayKey(hb.createdAt || now);
  let total = 0, done = 0;
  for (let i = 0; i < n; i++) { const k = addDays(today, -i); if (k < start && !isDone(hb, k)) continue; total++; if (isDone(hb, k)) done++; }
  return total ? done / total : 0;
}

export function lastDays(hb, n = 7, now = Date.now()) {
  const today = dayKey(now), out = [];
  for (let i = n - 1; i >= 0; i--) { const key = addDays(today, -i); out.push({ key, done: isDone(hb, key), today: i === 0 }); }
  return out;
}

export function todayProgress(state, now = Date.now()) {
  const k = dayKey(now), list = state.habits || [];
  return { done: list.filter((x) => isDone(x, k)).length, total: list.length };
}
