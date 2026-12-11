// "সরঞ্জাম" page: small tools that live beside the study tracker. Tasks, countdowns, roadmaps, notes, a study timer.
// All records are plain arrays in the app state (see tools-data.js), so they sync like everything else.

import { h, clear, openModal, toast, ring, icon } from "./ui.js";
import { BLUEPRINT } from "./blueprint.js";
import { toBn, fmtDate, dayKey } from "./logic.js";
import * as T from "./tools-data.js";
import { calendarPanel, scheduleWidget } from "./cal.js";
import { planPanel, planWidget } from "./plan.js";
import { habitPanel, habitWidget } from "./habit.js";
import { dictPanel } from "./dict.js";
import { qaPanel } from "./qa.js";

export const TOOL_TABS = [
  ["glance", "এক নজরে"], ["cal", "ক্যালেন্ডার"], ["plan", "দিনের ছক"], ["tasks", "কাজ"], ["countdown", "কাউন্টডাউন"], ["road", "রোডম্যাপ"], ["notes", "নোট"], ["flash", "ফ্ল্যাশকার্ড"], ["dict", "অভিধান"], ["habit", "অভ্যাস"], ["qa", "প্রশ্ন বিশ্লেষণ"], ["timer", "টাইমার"],
];
export const TOOL_NAME = "সরঞ্জাম";

const TIMER_KEY = "sopanika-timer";
const PRESETS = [15, 25, 45, 60];
const sj = (id) => (BLUEPRINT.find((b) => b.id === id) || {}).short || id || "সাধারণ";

/* ---------- small shared pieces ---------- */

let liveFns = [], liveId = null;
function runLive() { for (const f of liveFns) { try { f(); } catch { /* a detached node */ } } }
function startLive() {
  if (liveId) return;
  // nothing runs while the page is hidden (screen off, other app): the clocks are computed from timestamps, so they catch up on return
  document.addEventListener("visibilitychange", () => { if (!document.hidden && document.querySelector(".page-tools")) runLive(); });
  liveId = setInterval(() => {
    if (!document.querySelector(".page-tools")) { clearInterval(liveId); liveId = null; setWake(false); return; }
    if (!document.hidden) runLive();
  }, 1000);
}

const field = (label, input) => h("label", { class: "field" }, label, input);
const dateText = (k) => (k ? fmtDate(k) : "");

function dueBadge(task, today) {
  if (!task.due) return null;
  const late = !task.done && task.due < today;
  return h("span", { class: "pill " + (late ? "red" : task.due === today ? "accent" : "") }, task.due === today ? "আজ" : dateText(task.due));
}

function readTimer() { try { return JSON.parse(localStorage.getItem(TIMER_KEY) || "null"); } catch { return null; } }
function writeTimer(t) { try { if (t) localStorage.setItem(TIMER_KEY, JSON.stringify(t)); else localStorage.removeItem(TIMER_KEY); } catch { /* private mode */ } }

function beep() {
  try {
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = new C(), o = ctx.createOscillator(), g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15;
    o.start(); o.stop(ctx.currentTime + 0.35);
  } catch { /* no audio */ }
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* unsupported */ }
}

/* ---------- tasks ---------- */

function taskRow(c, t, today) {
  return h("div", { class: "trow" + (t.done ? " done" : "") },
    h("button", { class: "check" + (t.done ? " on" : ""), type: "button", "aria-label": t.done ? "আবার খুলুন" : "সম্পন্ন করুন", on: { click: () => c.commit(() => T.toggleTask(c.state, t.id)) } }, t.done ? "✓" : ""),
    h("button", { class: "trow-main", type: "button", on: { click: () => editTask(c, t) } },
      h("span", { class: "trow-title" }, t.prio ? "★ " : "", t.title), dueBadge(t, today)));
}

function editTask(c, t) {
  openModal((close) => {
    const title = h("input", { class: "input", value: t.title, maxLength: 300 });
    const due = h("input", { class: "input", type: "date", value: t.due || "" });
    const prio = h("input", { type: "checkbox", checked: !!t.prio });
    return h("div", null, h("h2", null, "কাজ সম্পাদনা"),
      field("কী করবেন", title), field("শেষ তারিখ (না দিলেও চলবে)", due),
      h("label", { class: "check-row" }, prio, "জরুরি (★)"),
      h("div", { class: "modal-actions" },
        h("button", { class: "btn danger", type: "button", on: { click: () => { close(); removeWithUndo(c, "tasks", t); } } }, "মুছুন"),
        h("button", { class: "btn primary", type: "button", on: { click: () => {
          const v = title.value.trim(); if (!v) return;
          close(); c.commit(() => { t.title = v.slice(0, 300); t.due = due.value || null; t.prio = prio.checked ? 1 : 0; });
        } } }, "সংরক্ষণ")));
  });
}

function removeWithUndo(c, coll, rec) {
  const i = c.state[coll].findIndex((x) => x.id === rec.id);
  if (i < 0) return;
  const copy = JSON.parse(JSON.stringify(rec));
  c.commit(() => { c.state[coll] = c.state[coll].filter((x) => x.id !== rec.id); });
  toast("মুছে ফেলা হয়েছে", { label: "ফেরান", run: () => c.commit(() => { c.state[coll].push(copy); }) });
}

function tasksPanel(c) {
  const today = dayKey(Date.now()), g = T.groupTasks(c.state);
  const title = h("input", { class: "input", placeholder: "নতুন কাজ লিখুন", maxLength: 300, "aria-label": "নতুন কাজ" });
  const due = h("input", { class: "input", type: "date", "aria-label": "শেষ তারিখ", style: "max-width:160px" });
  const add = () => { const v = title.value.trim(); if (!v) return; c.commit(() => T.addTask(c.state, { title: v, due: due.value || null })); };
  title.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
  const group = (label, list, cls) => list.length ? h("div", { class: "tgroup " + (cls || "") }, h("h3", null, `${label} (${toBn(list.length)})`), ...list.map((t) => taskRow(c, t, today))) : null;
  const open = g.overdue.length + g.today.length + g.upcoming.length + g.undated.length;
  return h("div", { class: "card" },
    h("div", { class: "row wrap add-row" }, h("div", { class: "grow" }, title), due, h("button", { class: "btn primary", type: "button", on: { click: add } }, "যোগ")),
    !open && !g.done.length ? h("p", { class: "empty" }, "এখনো কোনো কাজ নেই। উপরে লিখে যোগ করুন।") : null,
    group("দেরি হয়ে গেছে", g.overdue, "late"), group("আজ", g.today), group("আসছে", g.upcoming), group("তারিখ ছাড়া", g.undated),
    g.done.length ? h("details", { class: "tdone" }, h("summary", null, `সম্পন্ন (${toBn(g.done.length)})`),
      ...g.done.slice(0, 30).map((t) => taskRow(c, t, today)),
      h("button", { class: "btn small", type: "button", on: { click: () => c.commit(() => { c.state.tasks = c.state.tasks.filter((t) => !t.done); }) } }, "সম্পন্নগুলো মুছুন")) : null);
}

/* ---------- countdowns ---------- */

function cdText(c) {
  const r = T.remaining(c);
  if (!r) return { big: "—", small: "" };
  const parts = `${toBn(r.hours)} ঘণ্টা ${toBn(r.mins)} মিনিট ${toBn(r.secs)} সেকেন্ড`;
  return { big: toBn(r.days), unit: r.past ? "দিন আগে" : "দিন বাকি", small: parts, past: r.past };
}

function editCountdown(c, cd) {
  const isNew = !cd;
  openModal((close) => {
    const title = h("input", { class: "input", value: cd?.title || "", maxLength: 300, placeholder: "যেমন: প্রিলি পরীক্ষা, মডেল টেস্ট ১০" });
    const date = h("input", { class: "input", type: "date", value: cd?.date || "" });
    const time = h("input", { class: "input", type: "time", value: cd?.time || "" });
    const pin = h("input", { type: "checkbox", checked: cd ? !!cd.pinned : false });
    const err = h("div", { class: "err", role: "alert" });
    return h("div", null, h("h2", null, isNew ? "নতুন কাউন্টডাউন" : "কাউন্টডাউন সম্পাদনা"),
      field("নাম", title), h("div", { class: "inline" }, field("তারিখ", date), field("সময় (ঐচ্ছিক)", time)),
      h("label", { class: "check-row" }, pin, "আজকের পেইজে দেখান"), err,
      h("div", { class: "modal-actions" },
        !isNew ? h("button", { class: "btn danger", type: "button", on: { click: () => { close(); removeWithUndo(c, "countdowns", cd); } } }, "মুছুন") : null,
        h("button", { class: "btn primary", type: "button", on: { click: () => {
          if (!title.value.trim() || !date.value) { err.textContent = "নাম আর তারিখ দিন।"; return; }
          close();
          c.commit(() => {
            if (isNew) { if (c.state.countdowns.length < T.LIMITS.countdowns) c.state.countdowns.push({ id: "cd-" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3), title: title.value.trim().slice(0, 300), date: date.value, time: time.value || "", pinned: pin.checked, createdAt: Date.now() }); }
            else Object.assign(cd, { title: title.value.trim().slice(0, 300), date: date.value, time: time.value || "", pinned: pin.checked });
          });
        } } }, "সংরক্ষণ")));
  });
}

function countdownCard(c, cd) {
  const big = h("div", { class: "cd-big" }), unit = h("div", { class: "cd-unit" }), small = h("div", { class: "cd-small" });
  const paint = () => { const t = cdText(cd); big.textContent = t.big; unit.textContent = t.unit || ""; small.textContent = t.small; };
  paint(); liveFns.push(paint);
  const when = h("div", { class: "tiny muted" }, dateText(cd.date) + (cd.time ? " · " + toBn(cd.time) : ""));
  return h("div", { class: "card cd-card" },
    h("div", { class: "spread" }, h("h2", null, cd.title),
      h("button", { class: "btn ghost small", type: "button", "aria-label": cd.pinned ? "পিন সরান" : "পিন করুন", title: "আজকের পেইজে দেখান", on: { click: () => c.commit(() => { cd.pinned = !cd.pinned; }) } }, cd.pinned ? "★" : "☆")),
    h("div", { class: "cdt-num" }, big, unit), small, when,
    h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn small", type: "button", on: { click: () => editCountdown(c, cd) } }, "সম্পাদনা")));
}

function countdownPanel(c) {
  const { up, past } = T.sortedCountdowns(c.state);
  return h("div", null,
    h("div", { class: "row", style: "margin-bottom:12px" }, h("button", { class: "btn primary", type: "button", on: { click: () => editCountdown(c, null) } }, "+ নতুন কাউন্টডাউন")),
    !up.length && !past.length ? h("div", { class: "card empty" }, "কোনো কাউন্টডাউন নেই। পরীক্ষা বা মিশনের তারিখ দিয়ে একটা বানান।") : null,
    up.length ? h("div", { class: "masonry" }, ...up.map((x) => countdownCard(c, x))) : null,
    past.length ? h("details", { class: "tdone" }, h("summary", null, `শেষ হয়ে যাওয়া (${toBn(past.length)})`), h("div", { class: "masonry" }, ...past.map((x) => countdownCard(c, x)))) : null);
}

/* ---------- notes ---------- */

function openNote(c, id) {
  let note = id ? c.state.notes.find((n) => n.id === id) : null;
  let timer = null;
  const title = h("input", { class: "input", value: note?.title || "", placeholder: "শিরোনাম", maxLength: 300, "aria-label": "শিরোনাম" });
  const body = h("textarea", { class: "input note-body", placeholder: "এখানে লিখুন…", rows: 12, maxLength: T.LIMITS.noteChars, "aria-label": "নোটের লেখা" });
  body.value = note?.body || "";
  const pin = h("input", { type: "checkbox", checked: !!note?.pinned });
  const status = h("span", { class: "tiny muted" }, "");
  const write = () => {
    if (!note && !title.value.trim() && !body.value.trim()) return;
    note = T.saveNote(c.state, note?.id, { title: title.value, body: body.value, pinned: pin.checked });
    if (note) { c.save(); status.textContent = "সংরক্ষিত"; }
  };
  const later = () => { status.textContent = "লেখা হচ্ছে…"; clearTimeout(timer); timer = setTimeout(write, 500); };
  title.addEventListener("input", later); body.addEventListener("input", later); pin.addEventListener("change", write);
  const dlg = document.getElementById("modal");
  dlg.classList.add("modal-note");   // a note gets (almost) the whole screen
  dlg.addEventListener("close", () => { clearTimeout(timer); write(); dlg.classList.remove("modal-note"); c.render(); }, { once: true });
  openModal((close) => h("div", null, title, body,
    h("div", { class: "spread", style: "margin-top:8px" }, h("label", { class: "check-row", style: "margin:0" }, pin, "উপরে রাখুন"), status),
    h("div", { class: "modal-actions" },
      note ? h("button", { class: "btn danger", type: "button", on: { click: () => { const n = note; clearTimeout(timer); note = null; dlg.addEventListener("close", () => removeWithUndo(c, "notes", n), { once: true }); close(); } } }, "মুছুন") : null,
      h("button", { class: "btn primary", type: "button", on: { click: close } }, "শেষ"))));
  if (!note) title.focus();
}

function notesPanel(c) {
  const q = h("input", { class: "input", type: "search", placeholder: "নোটে খুঁজুন", value: c.ui.noteQ || "", "aria-label": "নোটে খুঁজুন" });
  const list = h("div", { class: "notes" });
  const paint = () => {
    clear(list);
    const ns = T.sortedNotes(c.state, c.ui.noteQ || "");
    if (!ns.length) list.append(h("p", { class: "empty" }, c.ui.noteQ ? "কিছু পাওয়া যায়নি।" : "এখনো কোনো নোট নেই।"));
    for (const n of ns) list.append(h("button", { class: "note-card" + (n.pinned ? " pinned" : ""), type: "button", on: { click: () => openNote(c, n.id) } },
      h("b", null, n.pinned ? icon("pin", 14) : null, " " + (n.title || "শিরোনামহীন")), h("span", { class: "note-prev" }, (n.body || "").slice(0, 140)), h("span", { class: "tiny muted" }, new Date(n.edited || n.createdAt).toLocaleDateString("bn-BD"))));
  };
  q.addEventListener("input", () => { c.ui.noteQ = q.value; paint(); });
  paint();
  return h("div", null, h("div", { class: "row add-row", style: "margin-bottom:12px" }, h("div", { class: "grow" }, q), h("button", { class: "btn primary", type: "button", on: { click: () => openNote(c, null) } }, "+ নতুন নোট")), list);
}

/* ---------- roadmaps ---------- */

function editRoadmap(c, road) {
  const isNew = !road;
  openModal((close) => {
    const title = h("input", { class: "input", value: road?.title || "", maxLength: 300, placeholder: "যেমন: লিখিত প্রস্তুতি, IELTS" });
    const goal = h("input", { class: "input", type: "date", value: road?.goal || "" });
    const err = h("div", { class: "err", role: "alert" });
    return h("div", null, h("h2", null, isNew ? "নতুন রোডম্যাপ" : "রোডম্যাপ সম্পাদনা"),
      field("লক্ষ্যের নাম", title), field("লক্ষ্যের তারিখ (ঐচ্ছিক)", goal), err,
      h("div", { class: "modal-actions" },
        !isNew ? h("button", { class: "btn danger", type: "button", on: { click: () => { close(); removeWithUndo(c, "roadmaps", road); } } }, "মুছুন") : null,
        h("button", { class: "btn primary", type: "button", on: { click: () => {
          if (!title.value.trim()) { err.textContent = "নাম দিন।"; return; }
          close();
          c.commit(() => { if (isNew) { const r = T.addRoadmap(c.state, { title: title.value, goal: goal.value || null }); if (r) c.ui.openRoad = r.id; } else { road.title = title.value.trim().slice(0, 300); road.goal = goal.value || null; } });
        } } }, "সংরক্ষণ")));
  });
}

function roadCard(c, road) {
  const p = T.roadProgress(road), today = dayKey(Date.now());
  const open = c.ui.openRoad === road.id;
  const head = h("button", { class: "road-head", type: "button", "aria-expanded": open ? "true" : "false", on: { click: () => { c.ui.openRoad = open ? null : road.id; c.render(); } } },
    h("div", { class: "grow" }, h("h2", null, road.title),
      h("div", { class: "tiny muted" }, `${toBn(p.done)}/${toBn(p.total)} ধাপ` + (road.goal ? ` · লক্ষ্য ${dateText(road.goal)}` : "") + (p.late ? ` · ${toBn(p.late)}টা পিছিয়ে` : ""))),
    h("div", { class: "road-pct" }, toBn(Math.round(p.frac * 100)) + "%"));
  const bar = h("div", { class: "bar thin" }, h("i", { class: "g", style: `width:${Math.round(p.frac * 100)}%` }));
  const card = h("div", { class: "card road" }, head, bar);
  if (!open) { if (p.next) card.append(h("p", { class: "small muted", style: "margin-top:8px" }, "পরের ধাপ: " + p.next.title)); return card; }

  const line = c.ui.roadView === "line";
  const list = h("div", { class: line ? "steps tl" : "steps" });
  let nowSet = false;
  road.steps.forEach((s, i) => {
    if (line) {
      const late = !s.done && s.date && s.date < today, cur = !s.done && !nowSet; if (cur) nowSet = true;
      list.append(h("div", { class: "tl-item" + (s.done ? " done" : "") + (cur ? " cur" : "") },
        h("button", { class: "tl-node", type: "button", "aria-label": s.done ? "সম্পন্ন, বাতিল করুন" : "ধাপ সম্পন্ন", on: { click: () => c.commit(() => { s.done = !s.done; }) } }, s.done ? "✓" : ""),
        h("button", { class: "tl-body", type: "button", on: { click: () => editStep(c, road, s) } }, h("span", { class: "trow-title" }, s.title), s.date ? h("span", { class: "tiny " + (late ? "late" : "muted") }, dateText(s.date)) : null)));
      return;
    }
    const late = !s.done && s.date && s.date < today;
    list.append(h("div", { class: "trow" + (s.done ? " done" : "") },
      h("button", { class: "check" + (s.done ? " on" : ""), type: "button", "aria-label": "ধাপ সম্পন্ন", on: { click: () => c.commit(() => { s.done = !s.done; }) } }, s.done ? "✓" : String(toBn(i + 1))),
      h("button", { class: "trow-main", type: "button", on: { click: () => editStep(c, road, s) } }, h("span", { class: "trow-title" }, s.title), s.date ? h("span", { class: "pill " + (late ? "red" : "") }, dateText(s.date)) : null),
      h("div", { class: "mv" },
        h("button", { class: "btn ghost small", type: "button", "aria-label": "উপরে", disabled: i === 0, on: { click: () => c.commit(() => T.moveStep(road, s.id, -1)) } }, "↑"),
        h("button", { class: "btn ghost small", type: "button", "aria-label": "নিচে", disabled: i === road.steps.length - 1, on: { click: () => c.commit(() => T.moveStep(road, s.id, 1)) } }, "↓"))));
  });
  const nt = h("input", { class: "input", placeholder: "নতুন ধাপ", maxLength: 300, "aria-label": "নতুন ধাপ" });
  const nd = h("input", { class: "input", type: "date", "aria-label": "ধাপের তারিখ", style: "max-width:160px" });
  const add = () => { if (!nt.value.trim()) return; c.commit(() => T.addStep(road, { title: nt.value, date: nd.value || null })); };
  nt.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
  if (line && road.goal) list.append(h("div", { class: "tl-item goal" }, h("span", { class: "tl-node flag" }, icon("flag", 20)), h("div", { class: "tl-body" }, h("span", { class: "trow-title" }, "লক্ষ্য"), h("span", { class: "tiny muted" }, dateText(road.goal)))));
  card.append(list, h("div", { class: "row wrap add-row", style: "margin-top:10px" }, h("div", { class: "grow" }, nt), nd, h("button", { class: "btn primary", type: "button", on: { click: add } }, "যোগ")),
    h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "btn small", type: "button", on: { click: () => editRoadmap(c, road) } }, "নাম ও তারিখ বদলান")));
  return card;
}

function editStep(c, road, s) {
  openModal((close) => {
    const title = h("input", { class: "input", value: s.title, maxLength: 300 });
    const date = h("input", { class: "input", type: "date", value: s.date || "" });
    return h("div", null, h("h2", null, "ধাপ সম্পাদনা"), field("ধাপ", title), field("তারিখ (ঐচ্ছিক)", date),
      h("div", { class: "modal-actions" },
        h("button", { class: "btn danger", type: "button", on: { click: () => { close(); c.commit(() => { road.steps = road.steps.filter((x) => x.id !== s.id); }); } } }, "মুছুন"),
        h("button", { class: "btn primary", type: "button", on: { click: () => { if (!title.value.trim()) return; close(); c.commit(() => { s.title = title.value.trim().slice(0, 300); s.date = date.value || null; }); } } }, "সংরক্ষণ")));
  });
}

function roadPanel(c) {
  if (!c.ui.roadView) { try { c.ui.roadView = localStorage.getItem("sopanika-roadview") === "line" ? "line" : "list"; } catch { c.ui.roadView = "list"; } }
  const rs = c.state.roadmaps;
  return h("div", null,
    h("div", { class: "spread", style: "margin-bottom:12px" }, h("button", { class: "btn primary", type: "button", on: { click: () => editRoadmap(c, null) } }, "+ নতুন রোডম্যাপ"),
      h("div", { class: "seg seg-sm", role: "group", "aria-label": "দেখার ধরন" }, [["list", "তালিকা"], ["line", "টাইমলাইন"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String((c.ui.roadView || "list") === k), on: { click: () => { c.ui.roadView = k; try { localStorage.setItem("sopanika-roadview", k); } catch { /* ignore */ } c.render(); } } }, l)))),
    rs.length ? h("div", { class: "masonry" }, ...rs.map((r) => roadCard(c, r))) : h("div", { class: "card empty" }, "কোনো রোডম্যাপ নেই। লক্ষ্য ঠিক করে ধাপে ভাগ করে নিন।"));
}

/* ---------- study timer ---------- */

const SVGNS = "http://www.w3.org/2000/svg";
const svg = (name, attrs = {}) => { const e = document.createElementNS(SVGNS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };

/** A watch-like dial: minute ticks, a progress arc, and a small dot that moves once a second. Only attributes change per tick. */
function makeDial(size = 220) {
  const r = size / 2, arcR = r - 16, circ = 2 * Math.PI * arcR;
  const root = svg("svg", { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: "dial", "aria-hidden": "true" });
  root.append(svg("circle", { cx: r, cy: r, r: r - 3, class: "dial-bezel" }));
  for (let i = 0; i < 60; i++) {
    const big = i % 5 === 0, a = (i * 6 * Math.PI) / 180, r1 = r - 8, r2 = r1 - (big ? 9 : 4);
    root.append(svg("line", { x1: r + r1 * Math.sin(a), y1: r - r1 * Math.cos(a), x2: r + r2 * Math.sin(a), y2: r - r2 * Math.cos(a), class: big ? "dial-tick big" : "dial-tick" }));
  }
  root.append(svg("circle", { cx: r, cy: r, r: arcR - 8, class: "dial-face" }));
  const arc = svg("circle", { cx: r, cy: r, r: arcR - 8, class: "dial-arc", "stroke-dasharray": `0 ${2 * Math.PI * (arcR - 8)}`, transform: `rotate(-90 ${r} ${r})` });
  const hand = svg("circle", { cx: r, cy: r - (r - 8), r: 4.5, class: "dial-dot" });
  root.append(arc, hand);
  const c2 = 2 * Math.PI * (arcR - 8);
  return { el: root, set(frac, secs) {
    arc.setAttribute("stroke-dasharray", `${Math.max(0, Math.min(1, frac)) * c2} ${c2}`);
    const a = (secs * 6 * Math.PI) / 180, rr = r - 8;
    hand.setAttribute("cx", r + rr * Math.sin(a)); hand.setAttribute("cy", r - rr * Math.cos(a));
  } };
}

/** Keep the screen on only when the person asks for it (it costs battery); released as soon as the timer stops. */
let wakeSentinel = null;
async function setWake(on) {
  try {
    if (!on) { await wakeSentinel?.release(); wakeSentinel = null; return; }
    if (wakeSentinel || !("wakeLock" in navigator) || document.hidden) return;
    wakeSentinel = await navigator.wakeLock.request("screen");
    wakeSentinel.addEventListener("release", () => { wakeSentinel = null; });
  } catch { wakeSentinel = null; }
}
const awakePref = () => { try { return localStorage.getItem("sopanika-awake") === "1"; } catch { return false; } };

function timerPanel(c) {
  let tm = readTimer();
  const subject = h("select", { class: "input", "aria-label": "বিষয়" }, h("option", { value: "" }, "সাধারণ"), ...BLUEPRINT.map((b) => h("option", { value: b.id }, b.name)));
  subject.value = tm?.subject ?? c.ui.timerSubject ?? "";
  subject.addEventListener("change", () => { c.ui.timerSubject = subject.value; if (tm) { tm.subject = subject.value; writeTimer(tm); } });
  const mins = h("input", { class: "input", type: "number", min: 1, max: 240, value: c.ui.timerMins || 25, "aria-label": "মিনিট", style: "max-width:90px" });

  const dial = makeDial(220);
  const faceEl = h("div", { class: "tm-face" }), subEl = h("div", { class: "tm-sub" });
  const ringBox = h("div", { class: "tm-ring" }, dial.el, h("div", { class: "tm-in" }, faceEl, subEl));
  const ctl = h("div", { class: "row wrap", style: "justify-content:center;margin-top:12px" });

  const left = () => (tm ? (tm.pausedLeft != null ? tm.pausedLeft : Math.max(0, tm.endAt - Date.now())) : 0);
  const mmss = (ms) => { const s = Math.ceil(ms / 1000); return `${toBn(String(Math.floor(s / 60)).padStart(2, "0"))}:${toBn(String(s % 60).padStart(2, "0"))}`; };

  const save = (m, label) => {
    const s = T.addSession(c.state, { mins: m, subject: tm?.subject || "", label });
    if (s) { c.save(); toast(`${toBn(m)} মিনিটের পড়া জমা হয়েছে`); }
    writeTimer(null); tm = null; c.render();
  };

  function drawCtl() {
    clear(ctl);
    const btn = (t, fn, cls = "btn") => h("button", { class: cls, type: "button", on: { click: fn } }, t);
    if (!tm) {
      ctl.append(btn("শুরু করুন", () => { const m = Math.max(1, Math.min(240, Math.round(Number(mins.value)) || 25)); c.ui.timerMins = m; tm = { mode: "focus", planned: m, startedAt: Date.now(), endAt: Date.now() + m * 60000, subject: subject.value }; writeTimer(tm); drawCtl(); tick(); }, "btn primary"));
    } else if (tm.done) {
      ctl.append(btn(`${toBn(tm.planned)} মিনিট জমা করুন`, () => save(tm.planned), "btn primary"), btn("বাদ দিন", () => { writeTimer(null); tm = null; c.render(); }));
    } else if (tm.mode === "break") {
      ctl.append(btn("বিরতি শেষ", () => { writeTimer(null); tm = null; c.render(); }));
    } else {
      if (tm.pausedLeft != null) ctl.append(btn("চালিয়ে যান", () => { tm.endAt = Date.now() + tm.pausedLeft; delete tm.pausedLeft; writeTimer(tm); drawCtl(); tick(); }, "btn primary"));
      else ctl.append(btn("বিরতি", () => { tm.pausedLeft = Math.max(0, tm.endAt - Date.now()); writeTimer(tm); drawCtl(); tick(); }));
      ctl.append(btn("থামিয়ে জমা করুন", () => { const used = Math.round((tm.planned * 60000 - left()) / 60000); if (used >= 1) save(used); else { writeTimer(null); tm = null; c.render(); } }), btn("বাতিল", () => { writeTimer(null); tm = null; c.render(); }, "btn danger"));
    }
  }

  function tick() {
    const total = (tm ? tm.planned : Number(mins.value) || 25) * 60000;
    const l = tm ? left() : total;
    dial.set(tm ? 1 - l / total : 0, tm && tm.pausedLeft == null && !tm.done ? new Date().getSeconds() : 0);
    faceEl.textContent = mmss(l);
    subEl.textContent = !tm ? "প্রস্তুত" : tm.done ? "শেষ!" : tm.mode === "break" ? "বিরতি" : tm.pausedLeft != null ? "থেমে আছে" : sj(tm.subject);
    const running = tm && !tm.done && tm.pausedLeft == null;
    document.title = running ? `${mmss(l)} · সোপানিকা` : "সোপানিকা: BCS প্রস্তুতি ট্র্যাকার, ধাপে ধাপে প্রস্তুতি";
    if (running && l <= 0) {
      setWake(false);
      if (tm.mode === "focus") { tm.done = true; writeTimer(tm); beep(); drawCtl(); }
      else { writeTimer(null); tm = null; beep(); c.render(); }
    }
    setWake(!!running && awakePref());
  }
  if (tm && !tm.done && tm.pausedLeft == null && tm.endAt <= Date.now() && tm.mode === "focus") { tm.done = true; writeTimer(tm); }
  liveFns.push(() => { if (ringBox.isConnected) tick(); });
  drawCtl(); tick();

  const presets = h("div", { class: "chips" }, ...PRESETS.map((m) => h("button", { class: "chip-btn", type: "button", "aria-pressed": String(Number(mins.value) === m), on: { click: () => { if (tm) return; mins.value = m; c.ui.timerMins = m; tick(); presets.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(PRESETS[i] === m))); } } }, `${toBn(m)} মি.`)));

  const days = T.studyByDay(c.state, 1), today = days[0].mins;
  const recent = [...c.state.sessions].sort((a, b) => b.at - a.at).slice(0, 8);
  return h("div", { class: "masonry" },
    h("div", { class: "card tm-card" }, ringBox, ctl,
      !tm ? h("div", { class: "tm-set" }, presets, h("div", { class: "inline" }, field("বিষয়", subject), field("মিনিট", mins))) : h("div", { class: "tm-set" }, field("বিষয়", subject)),
      h("label", { class: "check-row", style: "justify-content:center;margin-top:12px" }, h("input", { type: "checkbox", checked: awakePref(), on: { change: (e) => { try { localStorage.setItem("sopanika-awake", e.target.checked ? "1" : "0"); } catch { /* private mode */ } tick(); } } }), "চলার সময় স্ক্রিন জাগিয়ে রাখুন"),
      h("p", { class: "tiny muted", style: "text-align:center;margin-top:6px" }, "স্ক্রিন বন্ধ হলে বা অন্য অ্যাপে গেলেও সময় ঠিকই চলে, কিন্তু ঘণ্টা বাজে না। আবার খুললে বাকি সময় বা \"শেষ\" দেখাবে। স্ক্রিন জাগিয়ে রাখলে ব্যাটারি বেশি খরচ হয়, তাই বন্ধ রাখা আছে।")),
    h("div", { class: "card" }, h("h2", null, "আজকের পড়া"),
      h("div", { class: "tm-today" }, h("b", null, T.fmtMins(today, toBn)), h("span", { class: "muted small" }, `ধারাবাহিক ${toBn(T.studyStreak(c.state))} দিন (দিনে ২০ মিনিট+)`)),
      recent.length ? h("div", { class: "sess" }, ...recent.map((s) => h("div", { class: "spread small" }, h("span", null, `${sj(s.subject)} · ${T.fmtMins(s.mins, toBn)}`), h("span", { class: "muted tiny" }, new Date(s.at).toLocaleString("bn-BD", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })),
        h("button", { class: "btn ghost small", type: "button", "aria-label": "সেশন মুছুন", on: { click: () => removeWithUndo(c, "sessions", s) } }, "✕")))) : h("p", { class: "small muted" }, "এখনো কোনো সেশন নেই। টাইমার চালিয়ে পড়লে এখানে জমা হবে, বিশ্লেষণেও আসবে।")));
}

/* ---------- flashcards ---------- */

const shuffle = (a) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };

function editDeck(c, deck) {
  const isNew = !deck;
  openModal((close) => {
    const title = h("input", { class: "input", value: deck?.title || "", maxLength: 300, placeholder: "যেমন: ইংরেজি শব্দ, সূত্র, তারিখ" });
    return h("div", null, h("h2", null, isNew ? "নতুন ডেক" : "ডেকের নাম"), field("ডেকের নাম", title),
      h("div", { class: "modal-actions" },
        !isNew ? h("button", { class: "btn danger", type: "button", on: { click: () => { close(); const copy = JSON.parse(JSON.stringify({ d: deck, cards: c.state.cards.filter((x) => x.deck === deck.id) }));
          c.commit(() => T.removeDeck(c.state, deck.id)); c.ui.fs = null;
          toast("ডেক মুছে ফেলা হয়েছে", { label: "ফেরান", run: () => c.commit(() => { c.state.decks.push(copy.d); c.state.cards.push(...copy.cards); }) }); } } }, "ডেক মুছুন") : null,
        h("button", { class: "btn primary", type: "button", on: { click: () => { if (!title.value.trim()) return; close();
          c.commit(() => { if (isNew) { const d = T.addDeck(c.state, title.value); if (d) c.ui.fs = { manage: d.id }; } else deck.title = title.value.trim().slice(0, 300); }); } } }, "সংরক্ষণ")));
  });
}

function startSession(c, deck, mode) {
  const cards = mode === "review" ? T.dueCards(c.state, deck.id) : shuffle(c.state.cards.filter((x) => x.deck === deck.id));
  if (!cards.length) { toast(mode === "review" ? "আজ রিভিউ করার মতো কার্ড নেই" : "ডেকে কোনো কার্ড নেই"); return; }
  c.ui.fs = { mode, deck: deck.id, q: cards.map((x) => x.id), pos: 0, flipped: false, total: cards.length, right: 0, wrong: 0 };
  c.render();
}

function sessionView(c) {
  const fs = c.ui.fs, deck = c.state.decks.find((d) => d.id === fs.deck);
  const wrap = h("div", { class: "card fcs" });
  const exit = () => { c.ui.fs = null; c.render(); };
  const card = fs.q.length > fs.pos ? c.state.cards.find((x) => x.id === fs.q[fs.pos]) : null;
  if (!deck || !card) {
    const bad = fs.wrong, good = fs.right;
    return h("div", { class: "card fcs fc-done" }, h("h2", null, "সেশন শেষ"),
      h("p", null, `${toBn(good)}টা ঠিক, ${toBn(bad)}বার ভুল।`),
      h("div", { class: "row", style: "justify-content:center" }, h("button", { class: "btn primary", type: "button", on: { click: exit } }, "ডেকে ফিরুন")));
  }
  const done = fs.pos, total = fs.q.length;
  wrap.append(h("div", { class: "spread small" }, h("button", { class: "btn ghost small", type: "button", on: { click: exit } }, "‹ বের হন"), h("span", { class: "muted" }, `${deck.title} · ${toBn(Math.min(done + 1, total))}/${toBn(total)}`)),
    h("div", { class: "bar thin", style: "margin:8px 0 14px" }, h("i", { class: "g", style: `width:${Math.round((done / total) * 100)}%` })));
  const face = h("button", { class: "fc-face" + (fs.flipped ? " back" : ""), type: "button", "aria-label": fs.flipped ? "উত্তর" : "প্রশ্ন, উত্তর দেখতে ট্যাপ করুন", on: { click: () => { fs.flipped = !fs.flipped; c.render(); } } },
    h("span", { class: "tiny muted" }, fs.flipped ? "উত্তর" : "প্রশ্ন"), fs.flipped ? backNode(card.back) : h("span", { class: "fc-text" }, card.front));
  wrap.append(face);
  if (!fs.flipped) { wrap.append(h("div", { class: "row", style: "justify-content:center;margin-top:14px" }, h("button", { class: "btn primary", type: "button", on: { click: () => { fs.flipped = true; c.render(); } } }, "উত্তর দেখুন"))); }
  else {
    const next = (g) => {
      if (fs.mode === "review") { T.gradeCard(card, g); if (g === "again") { fs.q.push(card.id); fs.wrong++; } else fs.right++; c.save(); }
      else if (g === "again") { fs.q.push(card.id); fs.wrong++; } else fs.right++;
      fs.pos++; fs.flipped = false; c.render();
    };
    const hint = (g) => { if (fs.mode !== "review") return ""; const t = JSON.parse(JSON.stringify(card)); T.gradeCard(t, g); const dd = Math.round((new Date(t.due) - new Date(dayKey(Date.now()))) / 864e5); return dd <= 0 ? "আজই" : `${toBn(dd)} দিন`; };
    const grades = fs.mode === "review" ? T.GRADES : [T.GRADES[0], T.GRADES[2]];
    wrap.append(h("div", { class: "fc-grades", style: `--n:${grades.length}` }, ...grades.map(([g, label]) => h("button", { class: "btn fc-g fc-" + g, type: "button", on: { click: () => next(g) } }, h("b", null, label), h("span", { class: "tiny" }, hint(g))))));
  }
  return wrap;
}

function manageView(c) {
  const deck = c.state.decks.find((d) => d.id === c.ui.fs.manage);
  if (!deck) { c.ui.fs = null; return flashPanel(c); }
  const cards = c.state.cards.filter((x) => x.deck === deck.id).sort((a, b) => a.createdAt - b.createdAt);
  const f = h("input", { class: "input", placeholder: "সামনের পিঠ (প্রশ্ন)", maxLength: 400, "aria-label": "প্রশ্ন" });
  const b = h("input", { class: "input", placeholder: "পেছনের পিঠ (উত্তর)", maxLength: 400, "aria-label": "উত্তর" });
  const add = () => { if (!f.value.trim() || !b.value.trim()) return; c.commit(() => T.addCard(c.state, deck.id, f.value, b.value)); };
  b.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
  const bulk = h("textarea", { class: "input", rows: 5, placeholder: "প্রতি লাইনে একটা কার্ড: প্রশ্ন | উত্তর\nযেমন:\nEphemeral | ক্ষণস্থায়ী", "aria-label": "একসাথে যোগ" });
  return h("div", null,
    h("div", { class: "row wrap", style: "margin-bottom:12px" }, h("button", { class: "btn", type: "button", on: { click: () => { c.ui.fs = null; c.render(); } } }, "‹ সব ডেক"), h("h2", { style: "margin:0;flex:1" }, deck.title), h("button", { class: "btn small", type: "button", on: { click: () => editDeck(c, deck) } }, "নাম বদলান বা মুছুন")),
    h("div", { class: "card" }, h("h3", null, "কার্ড যোগ করুন"), h("div", { class: "row add-row wrap" }, h("div", { class: "grow" }, f), h("div", { class: "grow" }, b), h("button", { class: "btn primary", type: "button", on: { click: add } }, "যোগ")),
      h("details", { class: "tdone" }, h("summary", null, "একসাথে অনেকগুলো যোগ করুন"), bulk,
        h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn", type: "button", on: { click: () => { const r = T.importCards(c.state, deck.id, bulk.value); c.save(); toast(`${toBn(r.added)}টা যোগ হয়েছে${r.skipped ? `, ${toBn(r.skipped)}টা বাদ` : ""}`); bulk.value = ""; c.render(); } } }, "যোগ করুন"),
          h("button", { class: "btn", type: "button", on: { click: async () => { const txt = cards.map((x) => `${x.front} | ${x.back}`).join("\n"); try { await navigator.clipboard.writeText(txt); toast("কপি হয়েছে"); } catch { bulk.value = txt; toast("নিচের বাক্সে দেওয়া হলো"); } } } }, "সব কপি করুন")))),
    h("div", { class: "card", style: "margin-top:12px" }, h("h3", null, `কার্ড (${toBn(cards.length)})`),
      cards.length ? h("div", null, ...cards.map((x) => h("div", { class: "trow" }, h("button", { class: "trow-main", type: "button", on: { click: () => editCard(c, x) } }, h("span", { class: "trow-title" }, x.front, h("span", { class: "muted" }, "  —  " + x.back.split("\n")[0]))))))
        : h("p", { class: "small muted" }, "এখনো কোনো কার্ড নেই।")));
}

function editCard(c, card) {
  openModal((close) => {
    const f = h("textarea", { class: "input", rows: 3, maxLength: 400 }), b = h("textarea", { class: "input", rows: 3, maxLength: 400 });
    f.value = card.front; b.value = card.back;
    return h("div", null, h("h2", null, "কার্ড সম্পাদনা"), field("সামনের পিঠ", f), field("পেছনের পিঠ", b),
      h("div", { class: "modal-actions" },
        h("button", { class: "btn danger", type: "button", on: { click: () => { close(); removeWithUndo(c, "cards", card); } } }, "মুছুন"),
        h("button", { class: "btn primary", type: "button", on: { click: () => { if (!f.value.trim() || !b.value.trim()) return; close(); c.commit(() => { card.front = f.value.trim().slice(0, 400); card.back = b.value.trim().slice(0, 400); }); } } }, "সংরক্ষণ")));
  });
}

/** Back of a card. Word cards have lines: meaning, "সমার্থক: ...", "বিপরীত: ...", "“sentence”"; anything else is shown as plain text. */
function backNode(text) {
  const lines = String(text).split("\n");
  if (lines.length < 2) return h("span", { class: "fc-text" }, text);
  const [head, ...rest] = lines;
  return h("span", { class: "fc-back" }, h("b", { class: "fc-mean" }, head),
    ...rest.map((l) => { const m = /^(সমার্থক|বিপরীত|সংজ্ঞা):\s*(.*)$/.exec(l); return m ? h("span", { class: "fc-row" }, h("i", { class: m[1] === "সমার্থক" ? "syn" : m[1] === "বিপরীত" ? "ant" : "def" }, m[1]), m[2]) : /^(এসেছে|উদাহরণ|তথ্য|আসতে পারে|“)/.test(l) ? h("em", { class: "fc-ex" }, l) : h("span", { class: "fc-row fc-line" }, l); }));
}

/** Ready-made decks (words that came in BCS, math formulas); nothing is stored until the person taps "যোগ করুন". */
function presetBox(c) {
  const box = h("section", { class: "card", style: "margin-top:12px" }, h("h2", null, "তৈরি ডেক"), h("p", { class: "small muted" }, "লোড হচ্ছে…"));
  import("./deck-data.js").then(({ DECKS }) => {
    box.replaceChildren(h("h2", null, "তৈরি ডেক"), h("p", { class: "tiny muted", style: "margin-bottom:8px" }, "যোগ করলে কার্ডগুলো আপনার ডেকে আসবে ও আপনার একাউন্টে সিঙ্ক হবে। না চাইলে ডেক মুছে ফেলা যায়।"),
      ...DECKS.map((d) => {
        const has = c.state.decks.some((x) => x.id === d.id), old = !has && d.replaces && c.state.decks.some((x) => x.id === d.replaces);
        return h("div", { class: "row", style: "align-items:center;gap:10px;margin-top:8px" },
          h("div", { class: "grow" }, h("b", null, d.title), h("div", { class: "tiny muted" }, old ? d.note + "। আগের সংস্করণ আছে; বদলালে সেটি মুছে নতুনটি আসবে, রিভিউয়ের অগ্রগতি নতুন করে শুরু হবে" : d.note)),
          h("button", { class: "btn" + (has ? " ghost" : " primary"), type: "button", disabled: has, on: { click: () => { c.commit(() => T.addPresetDeck(c.state, d)); } } }, has ? "আছে ✓" : old ? "নতুনে বদলান" : "যোগ করুন"));
      }));
  }).catch(() => box.replaceChildren(h("p", { class: "small muted" }, "তৈরি ডেক লোড হয়নি।")));
  return box;
}

function flashPanel(c) {
  if (c.ui.fs?.q) return sessionView(c);
  if (c.ui.fs?.manage) return manageView(c);
  const decks = c.state.decks;
  const due = T.totalDue(c.state);
  return h("div", null,
    h("div", { class: "row wrap", style: "margin-bottom:12px;align-items:center" }, h("button", { class: "btn primary", type: "button", on: { click: () => editDeck(c, null) } }, "+ নতুন ডেক"),
      h("span", { class: "small muted" }, due ? `আজ ${toBn(due)}টা কার্ড রিভিউ বাকি` : "আজকের রিভিউ শেষ")),
    decks.length ? h("div", { class: "masonry" }, ...decks.map((d) => {
      const st = T.deckStats(c.state, d.id);
      return h("section", { class: "card" }, h("h2", null, d.title),
        h("p", { class: "small muted" }, `${toBn(st.total)}টা কার্ড · ${toBn(st.due)}টা রিভিউ বাকি · ${toBn(st.mature)}টা মুখস্থ`),
        h("div", { class: "bar thin", style: "margin:6px 0 12px" }, h("i", { class: "g", style: `width:${st.total ? Math.round((st.mature / st.total) * 100) : 0}%` })),
        h("div", { class: "row wrap" },
          h("button", { class: "btn primary", type: "button", disabled: !st.due, on: { click: () => startSession(c, d, "review") } }, st.due ? `রিভিউ (${toBn(st.due)})` : "রিভিউ শেষ"),
          h("button", { class: "btn", type: "button", disabled: !st.total, on: { click: () => startSession(c, d, "practice") } }, "প্র্যাকটিস"),
          h("button", { class: "btn ghost", type: "button", on: { click: () => { c.ui.fs = { manage: d.id }; c.render(); } } }, "কার্ড")));
    })) : h("div", { class: "card empty" }, "কোনো ডেক নেই। একটা ডেক বানিয়ে কার্ড যোগ করুন।"),
    presetBox(c),
    h("p", { class: "tiny muted", style: "margin-top:12px" }, "রিভিউ: কার্ড মনে রাখার ওপর ভিত্তি করে পরের দিন ঠিক হয় (১, ৩, ৭, ১৬… দিন)। প্র্যাকটিস: সব কার্ড একবার ঘুরে দেখা, সময়সূচি বদলায় না। অফলাইনেও চলে।"));
}

/* ---------- overview ---------- */

const mini = (c, id, title, ...kids) => h("section", { class: "card mini" }, h("button", { class: "mini-head", type: "button", "aria-label": title + " খুলুন", on: { click: () => c.go("tools/" + id) } }, h("span", { class: "mini-ic", style: tint(id), "aria-hidden": "true" }, icon(id, 14)), h("h2", null, title), h("span", { class: "mini-go", "aria-hidden": "true" }, "›")), ...kids);

/** Small cards for the tools overview and the home page widgets. */
const WIDGET_BUILD = {
  cal(c) { return scheduleWidget(c, mini); },
  habit(c) { return habitWidget(c, mini); },
  plan(c) { return planWidget(c, mini, (f) => liveFns.push(f)); },
  tasks(c) {
    const today = dayKey(Date.now()), due = T.dueNow(c.state);
    return mini(c, "tasks", "আজকের কাজ", due.length ? h("div", null, ...due.slice(0, 4).map((t) => taskRow(c, t, today))) : h("p", { class: "small muted" }, c.state.tasks.some((t) => !t.done) ? "আজ কোনো কাজ বাকি নেই।" : "কোনো কাজ নেই।"));
  },
  countdown(c) {
    const fc = T.featuredCountdown(c.state);
    if (!fc) return mini(c, "countdown", "কাউন্টডাউন", h("p", { class: "small muted" }, "পরীক্ষা বা মিশনের তারিখ দিয়ে উল্টো গণনা শুরু করুন।"));
    const n = h("span", { class: "cd-mini" }, ""), sub = h("span", { class: "tiny muted" }, "");
    const paint = () => { const t = cdText(fc); n.textContent = `${t.big} ${t.unit}`; sub.textContent = t.small; };
    paint(); liveFns.push(paint);
    return mini(c, "countdown", "কাউন্টডাউন", h("div", { class: "cd-mini-row" }, n), h("div", { class: "small" }, fc.title), sub);
  },
  road(c) {
    const road = c.state.roadmaps[0], p = road && T.roadProgress(road);
    return mini(c, "road", "রোডম্যাপ", road ? h("div", null, h("div", { class: "small" }, road.title), h("div", { class: "bar thin", style: "margin:6px 0" }, h("i", { class: "g", style: `width:${Math.round(p.frac * 100)}%` })), p.next ? h("div", { class: "small muted" }, "পরের ধাপ: " + p.next.title) : null) : h("p", { class: "small muted" }, "লক্ষ্য ঠিক করে ধাপে ভাগ করুন।"));
  },
  notes(c) {
    const ns = T.sortedNotes(c.state).slice(0, 3);
    return mini(c, "notes", "নোট", ns.length ? h("div", null, ...ns.map((n) => h("button", { class: "linkrow", type: "button", on: { click: () => openNote(c, n.id) } }, n.title || "শিরোনামহীন"))) : h("p", { class: "small muted" }, "এখনো কোনো নোট নেই।"));
  },
  flash(c) {
    const nd = T.totalDue(c.state);
    return mini(c, "flash", "ফ্ল্যাশকার্ড", h("p", { class: "small muted" }, c.state.cards.length ? (nd ? `আজ ${toBn(nd)}টা কার্ড রিভিউ বাকি` : "আজকের রিভিউ শেষ") : "কার্ড বানিয়ে মুখস্থ করুন।"),
      nd ? h("button", { class: "btn small primary", type: "button", on: { click: () => c.go("tools/flash") } }, "রিভিউ শুরু করুন") : null);
  },
  timer(c) {
    return mini(c, "timer", "টাইমার", h("div", { class: "tm-today" }, h("b", null, T.fmtMins(T.studyByDay(c.state, 1)[0].mins, toBn)), h("span", { class: "muted small" }, "আজ পড়েছেন")));
  },
};
export const WIDGETS = [["cal", "আজকের সূচি"], ["plan", "এখন কী"], ["tasks", "আজকের কাজ"], ["countdown", "কাউন্টডাউন"], ["habit", "অভ্যাস"], ["flash", "ফ্ল্যাশকার্ড রিভিউ"], ["road", "রোডম্যাপ"], ["notes", "নোট"], ["timer", "পড়ার সময়"]];
export const DEFAULT_WIDGETS = ["cal", "tasks", "countdown"];
export function widgetNode(c, id) { const f = WIDGET_BUILD[id]; return f ? f(c) : null; }

function glancePanel(c) {
  return h("div", { class: "masonry" }, ...["cal", "plan", "habit", "tasks", "countdown", "flash", "road", "notes", "timer"].map((id) => WIDGET_BUILD[id](c)));
}

/* ---------- page ---------- */

/** Launcher tiles: [id, emoji, tint]. Names come from TOOL_TABS. */
const TILE = { glance: "#0f766e,#0a4f49", cal: "#3b7bd4,#25509a", plan: "#7466d6,#4d3fae", tasks: "#35a06a,#1f704a", countdown: "#e0932a,#b86d12", road: "#16a0b5,#0b6c80", notes: "#d2a21f,#a07600", flash: "#cc4a85,#963060", timer: "#dc5a47,#aa3a2b", dict: "#8a6a4a,#5c4128", habit: "#6fae3a,#44741c", qa: "#4a86c8,#2b5a8e" };
const tint = (id) => `background:linear-gradient(145deg,${TILE[id]})`;
const toolName = (id) => (TOOL_TABS.find(([x]) => x === id) || [])[1] || id;

/** Visible tools in launcher order: pinned first, hidden ones left out. */
export function launcherTools(settings = {}) {
  const hidden = new Set(settings.toolsHidden || []), pins = (settings.toolsPinned || []).filter((id) => TILE[id]);
  const all = TOOL_TABS.map(([id]) => id).filter((id) => !hidden.has(id));
  return [...pins.filter((id) => all.includes(id)), ...all.filter((id) => !pins.includes(id))];
}

function editTools(c) {
  openModal((close) => {
    const st = c.state.settings, hidden = new Set(st.toolsHidden || []), pins = new Set(st.toolsPinned || []);
    const list = h("div", { class: "tool-edit" });
    const paint = () => list.replaceChildren(...TOOL_TABS.map(([id, label]) => h("div", { class: "te-row" },
      h("span", { class: "te-ic", style: tint(id) }, icon(id, 18)),
      h("span", { class: "grow" }, label),
      h("button", { type: "button", class: "icon-btn" + (pins.has(id) ? " on" : ""), "aria-label": "পিন", "aria-pressed": String(pins.has(id)), on: { click: () => { pins.has(id) ? pins.delete(id) : pins.add(id); paint(); } } }, icon("pin", 18)),
      h("button", { type: "button", class: "icon-btn" + (hidden.has(id) ? "" : " on"), "aria-label": hidden.has(id) ? "দেখান" : "লুকান", "aria-pressed": String(!hidden.has(id)), on: { click: () => { hidden.has(id) ? hidden.delete(id) : hidden.add(id); paint(); } } }, icon(hidden.has(id) ? "eyeoff" : "glance", 18)))));
    paint();
    return h("div", null, h("h2", null, "সাজান"), list, h("div", { class: "modal-actions" },
      h("button", { class: "btn primary", type: "button", on: { click: () => { close(); c.commit(() => { st.toolsHidden = [...hidden]; st.toolsPinned = TOOL_TABS.map(([id]) => id).filter((id) => pins.has(id)); }); } } }, "সংরক্ষণ")));
  });
}

function launcher(c) {
  const ids = launcherTools(c.state.settings), pins = new Set(c.state.settings.toolsPinned || []);
  const tile = (id) => h("button", { class: "app-tile", type: "button", on: { click: () => c.go("tools/" + id) } },
    h("span", { class: "app-ic", style: tint(id) }, icon(id, 30), pins.has(id) ? h("i", { class: "app-pin", "aria-hidden": "true" }, icon("pin", 11)) : null),
    h("span", { class: "app-name" }, toolName(id)));
  const more = h("button", { class: "app-tile", type: "button", on: { click: () => editTools(c) } }, h("span", { class: "app-ic more" }, icon("plus", 28)), h("span", { class: "app-name" }, "সাজান"));
  return h("div", { class: "app-grid" }, ids.map(tile), more);
}

export function toolsScreen(c) {
  liveFns = []; startLive();
  const wrap = h("div", { class: "tools" });
  if (!TOOL_TABS.some(([id]) => id === c.tool)) { wrap.append(h("div", { class: "topbar" }, h("h1", null, TOOL_NAME)), launcher(c)); return wrap; }
  const cur = c.tool;
  wrap.append(h("div", { class: "tool-bar" },
    h("button", { class: "tool-title tool-title-btn", type: "button", "aria-label": toolName(cur) + " — সরঞ্জামের তালিকায় ফিরুন", on: { click: () => { c.ui.fs = null; c.go("tools"); } } }, h("span", { class: "tool-ic", style: tint(cur) }, icon(cur, 17)), toolName(cur))));
  const panels = { glance: glancePanel, cal: calendarPanel, plan: (c) => planPanel(c, (f) => liveFns.push(f)), flash: flashPanel, dict: dictPanel, habit: habitPanel, qa: qaPanel, tasks: tasksPanel, countdown: countdownPanel, road: roadPanel, notes: notesPanel, timer: timerPanel };
  try { wrap.append(panels[cur](c)); } catch (e) { console.error(e); wrap.append(h("div", { class: "card" }, h("p", { class: "small muted" }, "এই অংশ এখন দেখানো যাচ্ছে না। পেইজ রিফ্রেশ করে দেখুন।"))); }
  return wrap;
}

/* ---------- pieces other pages borrow ---------- */

/** Small card for the "আজ" page: today's due tasks and the featured countdown. Null when there is nothing to show. */
export function todayToolsCard(c) {
  const due = T.dueNow(c.state), fc = T.featuredCountdown(c.state);
  if (!due.length && !fc) return null;
  const today = dayKey(Date.now());
  const card = h("section", { class: "card" }, h("div", { class: "spread" }, h("h2", null, "সরঞ্জাম থেকে"), h("button", { class: "btn ghost small", type: "button", on: { click: () => c.go("tools") } }, "খুলুন ›")));
  if (fc) { const r = T.remaining(fc); card.append(h("div", { class: "cd-line" }, h("b", null, fc.title), h("span", { class: "pill accent" }, `${toBn(r.days)} দিন বাকি`))); }
  for (const t of due.slice(0, 5)) card.append(taskRow(c, t, today));
  if (due.length > 5) card.append(h("p", { class: "tiny muted" }, `আরও ${toBn(due.length - 5)}টা কাজ আছে`));
  return card;
}

/** Study time card for the analysis page. */
export function studyTimeCard(state) {
  const sessions = state.sessions || [];
  const card = h("section", { class: "card" }, h("h2", null, "পড়ার সময়"));
  if (!sessions.length) { card.append(h("p", { class: "small muted" }, "সরঞ্জাম পেইজের টাইমারে পড়লে এখানে সময়ের হিসাব আসবে: কোন বিষয়ে কত ঘণ্টা গেল।")); return card; }
  const d14 = T.studyByDay(state, 14), max = Math.max(30, ...d14.map((d) => d.mins));
  const w7 = d14.slice(-7).reduce((a, d) => a + d.mins, 0);
  card.append(h("div", { class: "tm-today" }, h("b", null, `৭ দিনে ${T.fmtMins(w7, toBn)}`), h("span", { class: "muted small" }, `ধারাবাহিক ${toBn(T.studyStreak(state))} দিন`)),
    h("div", { class: "sbars", role: "img", "aria-label": "গত ১৪ দিনের পড়ার সময়" }, ...d14.map((d) => h("i", { style: `height:${Math.max(2, Math.round((d.mins / max) * 100))}%`, title: `${d.key}: ${d.mins} মিনিট` }))));
  const by = T.studyBySubject(state, 30), tot = by.reduce((a, b) => a + b.mins, 0) || 1;
  card.append(h("h3", null, "বিষয় অনুযায়ী (৩০ দিন)"), ...by.slice(0, 8).map((s) => h("div", { class: "spread small" }, h("span", null, sj(s.subject)),
    h("span", { class: "muted" }, `${T.fmtMins(s.mins, toBn)} · ${toBn(Math.round((s.mins / tot) * 100))}%`))));
  return card;
}
