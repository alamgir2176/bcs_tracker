// In-app notifications. Everything runs on the device (no server, no push), so it works offline.
// Messages are derived from the study data, written once per "key" (so a reminder never repeats), and capped per day.
// The list and the usage clock live in this device's localStorage, not in the synced data.

import { dayKey, addDays, toBn, DAY } from "./logic.js";
import * as L from "./logic.js";
import { dueNow, featuredCountdown, sortedCountdowns, remaining, fmtMins } from "./tools-data.js";

export const KINDS = {
  usage: "অ্যাপ ব্যবহারের সময়",
  tasks: "কাজের তালিকা",
  countdown: "কাউন্টডাউন",
  study: "পড়ার অগ্রগতি",
  backup: "ব্যাকআপ",
};
export const USAGE_STEPS = [30, 60, 120];            // minutes of use in one day
const DAILY_CAP = 3;                                  // new non-usage messages per day
const KEEP = 40, KEEP_DAYS = 30;
const LS_LIST = "sopanika-notif", LS_USE = "sopanika-usage";
const STREAKS = [3, 7, 14, 30, 60, 100];

/* ---------- name ---------- */

export function personName(state, googleName = "") {
  const own = String(state.settings?.name || "").trim();
  if (own) return own;
  return String(googleName || "").trim().split(/\s+/)[0] || "";
}
/** "নাম, " prefix, or nothing */
const hi = (name) => (name ? `${name}, ` : "");

export function greeting(name, now = Date.now()) {
  const h = new Date(now).getHours();
  const part = h < 4 ? "শুভ রাত্রি" : h < 12 ? "শুভ সকাল" : h < 16 ? "শুভ দুপুর" : h < 18 ? "শুভ বিকাল" : h < 20 ? "শুভ সন্ধ্যা" : "শুভ রাত্রি";
  return name ? `${part}, ${name}` : part;
}

/* ---------- storage ---------- */

export function loadList(store) {
  try { const d = JSON.parse(store.getItem(LS_LIST) || "null"); if (d && Array.isArray(d.items) && d.seen && typeof d.seen === "object") return d; } catch { /* unreadable: start over */ }
  return { items: [], seen: {} };
}
export function saveList(store, data) { try { store.setItem(LS_LIST, JSON.stringify(data)); } catch { /* storage full or blocked */ } }

export function unreadCount(data) { return data.items.filter((n) => !n.read).length; }

/** add new messages; drops old ones and keeps the list short */
export function addItems(data, items, now = Date.now()) {
  for (const n of items) {
    if (data.seen[n.id]) continue;
    data.seen[n.id] = now;
    data.items.unshift({ ...n, at: now, read: false });
  }
  data.items = data.items.filter((n) => now - n.at < KEEP_DAYS * DAY).slice(0, KEEP);
  for (const [k, t] of Object.entries(data.seen)) if (now - t > 90 * DAY) delete data.seen[k];
  return data;
}

export const hasOff = (state, kind) => (state.settings?.notifOff || []).includes(kind);

export function markAllRead(data) { for (const n of data.items) n.read = true; return data; }

/* ---------- usage clock ---------- */

/** add active seconds to today's total; returns today's minutes */
export function addUsage(store, secs, now = Date.now()) {
  const today = dayKey(now);
  let u = { days: {} };
  try { const x = JSON.parse(store.getItem(LS_USE) || "null"); if (x && x.days) u = x; } catch { /* start over */ }
  u.days[today] = (u.days[today] || 0) + secs;
  for (const k of Object.keys(u.days)) if (k < addDays(today, -14)) delete u.days[k];
  try { store.setItem(LS_USE, JSON.stringify(u)); } catch { /* ignore */ }
  return Math.floor(u.days[today] / 60);
}
export function usageToday(store, now = Date.now()) {
  try { const x = JSON.parse(store.getItem(LS_USE) || "null"); return Math.floor(((x && x.days && x.days[dayKey(now)]) || 0) / 60); } catch { return 0; }
}

/* ---------- rules ---------- */

function weekKey(now) { const d = new Date(now); const j = new Date(d.getFullYear(), 0, 1); return `${d.getFullYear()}w${Math.floor(((d - j) / DAY + j.getDay()) / 7)}`; }

function readStreak(state, now) {
  const days = new Set();
  for (const list of Object.values(state.reads || {})) for (const ts of list) days.add(dayKey(ts));
  let n = 0, k = dayKey(now);
  if (!days.has(k)) return 0;                   // only announce while today has a read
  while (days.has(k)) { n++; k = addDays(k, -1); }
  return n;
}

/**
 * New messages for this moment. `data` is the stored list (used to apply the daily cap and to skip what was already sent).
 * @param {{now?:number, name?:string, usageMins?:number}} ctx
 */
export function evaluate(state, data, ctx = {}) {
  const now = ctx.now ?? Date.now(), name = ctx.name || "";
  const off = new Set(state.settings?.notifOff || []);
  const today = dayKey(now), hour = new Date(now).getHours();
  const out = [];
  const push = (kind, key, title, text, go) => { if (!off.has(kind) && !data.seen[key] && !out.some((o) => o.id === key)) out.push({ id: key, kind, title, text, go }); };

  // usage: a calm note at 30 minutes, 1 hour and 2 hours of use in a day
  const used = ctx.usageMins ?? 0;
  for (const m of USAGE_STEPS) {
    if (used < m) continue;
    const t = fmtMins(m, toBn);
    push("usage", `usage:${today}:${m}`, `আজ ${t} হলো`,
      m === 30 ? `${hi(name)}আজ ${t} অ্যাপে আছেন। পড়ার গতি ভালো থাকুক।`
        : m === 60 ? `${hi(name)}এক ঘণ্টা পার হলো। পানি খেয়ে একটু বিরতি নিতে পারেন।`
        : `${hi(name)}দুই ঘণ্টা হয়ে গেছে। চোখ আর কাঁধকে বিশ্রাম দিন, তারপর ফিরুন।`, null);
  }

  // content messages, most important first, at most DAILY_CAP new ones per day
  const sentToday = data.items.filter((n) => n.kind !== "usage" && dayKey(n.at) === today).length;
  const room = Math.max(0, DAILY_CAP - sentToday);
  const content = [];
  const add = (...a) => content.push(a);

  const cds = sortedCountdowns(state, now).up.slice(0, 3);
  for (const c of cds) {
    const r = remaining(c, now);
    if (!r) continue;
    const dl = r.days + (r.hours || r.mins || r.secs ? 1 : 0);     // calendar days to go, today = 0 when already inside the day
    const left = Math.ceil(r.ms / DAY);
    if ([30, 14, 7, 3, 1].includes(left)) add("countdown", `cd:${c.id}:${left}`, `${c.title}: ${toBn(left)} দিন বাকি`, `${hi(name)}"${c.title}"-এর আর ${toBn(left)} দিন। সময়টা কাজে লাগান।`, "tools/countdown");
    else if (left === 0 && r.ms >= 0) add("countdown", `cd:${c.id}:0`, `${c.title}: আজই`, `${hi(name)}আজ "${c.title}"। শুভকামনা।`, "tools/countdown");
    void dl;
  }

  const due = dueNow(state, now);
  if (due.length && hour >= 7) {
    const late = due.filter((t) => t.due < today).length;
    add("tasks", `tasks:${today}`, `আজ ${toBn(due.length)}টা কাজ`, `${hi(name)}আজ ${toBn(due.length)}টা কাজ বাকি${late ? `, এর মধ্যে ${toBn(late)}টা দেরি হয়ে গেছে` : ""}।`, "tools/tasks");
  }

  for (const r of L.activeRoutines(state)) {
    if (r.follow === false) continue;
    const p = L.paceInfo(state, r);
    if ((p.status === "behind" || p.status === "overdue") && p.diffDays <= -3) {
      add("study", `behind:${r.id}:${weekKey(now)}`, `${r.name}: পিছিয়ে আছেন`, `${hi(name)}"${r.name}" রুটিনে প্রায় ${toBn(Math.abs(p.diffDays))} দিন পিছিয়ে। আজ একটু বেশি পড়ে ধরে ফেলুন।`, "home");
    }
  }

  const hasPlan = L.activeRoutines(state).some((r) => r.follow !== false);
  const readToday = Object.values(state.reads || {}).some((l) => l.some((ts) => dayKey(ts) === today));
  if (hasPlan && !readToday && hour >= 19) add("study", `idle:${today}`, "আজ এখনো পড়া হয়নি", `${hi(name)}আজ এখনো কিছু পড়েননি। অন্তত একটা টপিক শেষ করে দিন।`, "today");

  const streak = readStreak(state, now);
  if (STREAKS.includes(streak)) add("study", `streak:${streak}`, `${toBn(streak)} দিন টানা`, `${hi(name)}টানা ${toBn(streak)} দিন পড়েছেন। এই ধারা ধরে রাখুন।`, "analysis");

  if (state.routines.length && L.activeRoutines(state).length) {
    const since = state.settings?.lastBackupAt ?? state.createdAt;
    const hasData = Object.keys(state.reads || {}).length > 0 || (state.attempts || []).length > 0;
    if (hasData && now - since > 7 * DAY) add("backup", `backup:${weekKey(now)}`, "ব্যাকআপ নেওয়া হয়নি", "৭ দিনের বেশি হলো ব্যাকআপ নেওয়া হয়নি। লগইন না থাকলে ডেটা শুধু এই ফোনে আছে।", "settings");
  }

  for (const c of content) { if (out.filter((o) => o.kind !== "usage").length >= room) break; push(...c); }
  void featuredCountdown;
  return out;
}
