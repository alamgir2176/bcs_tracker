// দিনের ছক (pure): time blocks that split the 24 hours. Blocks: { id, title, start:"HH:MM", end:"HH:MM", icon, day:"all"|"fri" }.
import { uid } from "./logic.js";

export const PLAN_LIMIT = 400;
export const ICONS = ["sun", "utensils", "book", "notes", "droplet", "moon", "cup", "leaf", "bolt", "bed"];
export const STUDY_ICONS = ["book", "notes"];
const LEGACY = { "☀️": "sun", "utensils": "utensils", "book": "book", "notes": "notes", "droplet": "droplet", "moon": "moon", "☕": "cup", "leaf": "leaf", "🏃": "bolt", "bed": "bed" };
/** Icon key for a stored value (older blocks stored an emoji). */
export const iconKey = (v) => (ICONS.includes(v) ? v : LEGACY[v] || "book");

export const toMin = (t) => { const m = /^(\d{2}):(\d{2})$/.exec(t || ""); return m ? Math.min(1439, Number(m[1]) * 60 + Number(m[2])) : null; };
export const fmtClock = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Minutes a block lasts; an end at or before the start means it runs past midnight. */
export function span(b) { const s = toMin(b.start), e = toMin(b.end); if (s == null || e == null) return 0; return e > s ? e - s : e + 1440 - s; }

export function addBlock(state, { title, start, end, icon = "book", day = "all" }) {
  state.plans ||= [];
  const name = String(title || "").trim().slice(0, 120);
  if (!name || toMin(start) == null || toMin(end) == null || toMin(start) === toMin(end) || state.plans.length >= PLAN_LIMIT) return null;
  const b = { id: uid("blk-"), title: name, start, end, icon: iconKey(icon), day: day === "fri" ? "fri" : "all" };
  state.plans.push(b);
  return b;
}

export const blocksOf = (state, day) => (state.plans || []).filter((b) => (b.day || "all") === day).sort((a, b) => toMin(a.start) - toMin(b.start));

/** Which set applies today: Friday uses its own plan when one exists. */
export function activeDay(state, dow) { return dow === 5 && (state.plans || []).some((b) => b.day === "fri") ? "fri" : "all"; }

/** The block running at `min` (minutes since midnight) and the one after it. */
export function nowAndNext(blocks, min) {
  let cur = null;
  for (const b of blocks) {
    const s = toMin(b.start), len = span(b);
    const into = (min - s + 1440) % 1440;
    if (into < len) { cur = { block: b, into, left: len - into, len }; break; }
  }
  const next = blocks.map((b) => ({ b, d: (toMin(b.start) - min + 1440) % 1440 })).filter((x) => x.d > 0 && x.b !== cur?.block).sort((a, z) => a.d - z.d)[0];
  return { cur, next: next ? { block: next.b, inMin: next.d } : null };
}

export function studyMins(blocks) { return blocks.filter((b) => STUDY_ICONS.includes(iconKey(b.icon))).reduce((a, b) => a + span(b), 0); }

export function seedSample(state) {
  state.plans ||= [];
  if (state.plans.length) return 0;
  const rows = [["ঘুম থেকে ওঠা", "06:00", "06:30", "sun"], ["নাস্তা", "06:30", "07:00", "utensils"], ["পড়া", "07:00", "10:00", "book"], ["গোসল ও খাওয়া", "10:00", "11:00", "droplet"], ["পড়া", "11:00", "13:00", "book"], ["বিরতি ও নামাজ", "13:00", "14:30", "moon"], ["রিভিশন ও টেস্ট", "14:30", "17:00", "notes"], ["হাঁটাহাঁটি", "17:00", "18:00", "leaf"], ["পড়া", "19:00", "21:30", "book"], ["ঘুম", "23:00", "06:00", "bed"]];
  rows.forEach(([title, start, end, icon], i) => state.plans.push({ id: "seed-blk-" + i, title, start, end, icon, day: "all" }));
  return rows.length;
}
