// "সরঞ্জাম" page: small tools that live beside the study tracker. Tasks, countdowns, roadmaps, notes, a study timer.
// All records are plain arrays in the app state (see tools-data.js), so they sync like everything else.

import { h, clear, openModal, toast, ring } from "./ui.js";
import { BLUEPRINT } from "./blueprint.js";
import { toBn, fmtDate, dayKey } from "./logic.js";
import * as T from "./tools-data.js";

export const TOOL_TABS = [
  ["glance", "এক নজরে"], ["tasks", "কাজ"], ["countdown", "কাউন্টডাউন"], ["road", "রোডম্যাপ"], ["notes", "নোট"], ["timer", "টাইমার"],
];
export const TOOL_NAME = "সরঞ্জাম";

const TIMER_KEY = "sopanika-timer";
const PRESETS = [15, 25, 45, 60];
const sj = (id) => (BLUEPRINT.find((b) => b.id === id) || {}).short || id || "সাধারণ";

/* ---------- small shared pieces ---------- */

let liveFns = [], liveId = null;
function startLive() {
  if (liveId) return;
  liveId = setInterval(() => {
    if (!document.querySelector(".page-tools")) { clearInterval(liveId); liveId = null; return; }
    for (const f of liveFns) { try { f(); } catch { /* a detached node */ } }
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
  dlg.addEventListener("close", () => { clearTimeout(timer); write(); c.render(); }, { once: true });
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
      h("b", null, (n.pinned ? "📌 " : "") + (n.title || "শিরোনামহীন")), h("span", { class: "note-prev" }, (n.body || "").slice(0, 140)), h("span", { class: "tiny muted" }, new Date(n.edited || n.createdAt).toLocaleDateString("bn-BD"))));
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

  const list = h("div", { class: "steps" });
  road.steps.forEach((s, i) => {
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
  const rs = c.state.roadmaps;
  return h("div", null,
    h("div", { class: "row", style: "margin-bottom:12px" }, h("button", { class: "btn primary", type: "button", on: { click: () => editRoadmap(c, null) } }, "+ নতুন রোডম্যাপ")),
    rs.length ? h("div", { class: "masonry" }, ...rs.map((r) => roadCard(c, r))) : h("div", { class: "card empty" }, "কোনো রোডম্যাপ নেই। লক্ষ্য ঠিক করে ধাপে ভাগ করে নিন।"));
}

/* ---------- study timer ---------- */

function timerPanel(c) {
  let tm = readTimer();
  const subject = h("select", { class: "input", "aria-label": "বিষয়" }, h("option", { value: "" }, "সাধারণ"), ...BLUEPRINT.map((b) => h("option", { value: b.id }, b.name)));
  subject.value = tm?.subject ?? c.ui.timerSubject ?? "";
  subject.addEventListener("change", () => { c.ui.timerSubject = subject.value; if (tm) { tm.subject = subject.value; writeTimer(tm); } });
  const mins = h("input", { class: "input", type: "number", min: 1, max: 240, value: c.ui.timerMins || 25, "aria-label": "মিনিট", style: "max-width:90px" });

  const face = h("div", { class: "tm-face" }), sub = h("div", { class: "tm-sub" });
  const ringBox = h("div", { class: "tm-ring" }, face, sub);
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
    clear(ringBox);
    const total = tm ? (tm.mode === "break" ? tm.planned : tm.planned) * 60000 : (Number(mins.value) || 25) * 60000;
    const l = tm ? left() : total;
    ringBox.append(ring(tm ? 1 - l / total : 0, 190, "টাইমার"));
    const inner = h("div", { class: "tm-in" }, h("div", { class: "tm-face" }, mmss(l)), h("div", { class: "tm-sub" }, !tm ? "প্রস্তুত" : tm.done ? "শেষ!" : tm.mode === "break" ? "বিরতি" : tm.pausedLeft != null ? "থেমে আছে" : sj(tm.subject)));
    ringBox.append(inner);
    document.title = tm && !tm.done && tm.pausedLeft == null ? `${mmss(l)} · সোপানিকা` : "সোপানিকা: BCS প্রস্তুতি ট্র্যাকার, ধাপে ধাপে প্রস্তুতি";
    if (tm && !tm.done && tm.pausedLeft == null && l <= 0) {
      if (tm.mode === "focus") { tm.done = true; writeTimer(tm); beep(); drawCtl(); }
      else { writeTimer(null); tm = null; beep(); c.render(); }
    }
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
      h("p", { class: "tiny muted", style: "text-align:center;margin-top:10px" }, "ট্যাব খোলা না থাকলেও সময় চলে। আবার খুললে বাকি সময় দেখাবে।")),
    h("div", { class: "card" }, h("h2", null, "আজকের পড়া"),
      h("div", { class: "tm-today" }, h("b", null, T.fmtMins(today, toBn)), h("span", { class: "muted small" }, `ধারাবাহিক ${toBn(T.studyStreak(c.state))} দিন (দিনে ২০ মিনিট+)`)),
      recent.length ? h("div", { class: "sess" }, ...recent.map((s) => h("div", { class: "spread small" }, h("span", null, `${sj(s.subject)} · ${T.fmtMins(s.mins, toBn)}`), h("span", { class: "muted tiny" }, new Date(s.at).toLocaleString("bn-BD", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })),
        h("button", { class: "btn ghost small", type: "button", "aria-label": "সেশন মুছুন", on: { click: () => removeWithUndo(c, "sessions", s) } }, "✕")))) : h("p", { class: "small muted" }, "এখনো কোনো সেশন নেই। টাইমার চালিয়ে পড়লে এখানে জমা হবে, বিশ্লেষণেও আসবে।")));
}

/* ---------- overview ---------- */

function glancePanel(c) {
  const today = dayKey(Date.now()), due = T.dueNow(c.state), fc = T.featuredCountdown(c.state);
  const goTo = (id) => c.go("tools/" + id);
  const mini = (id, title, ...kids) => h("section", { class: "card mini" }, h("button", { class: "mini-head", type: "button", on: { click: () => goTo(id) } }, h("h2", null, title), h("span", { class: "muted small" }, "খুলুন ›")), ...kids);
  const cards = [];
  cards.push(mini("tasks", "কাজ", due.length ? h("div", null, ...due.slice(0, 4).map((t) => taskRow(c, t, today))) : h("p", { class: "small muted" }, c.state.tasks.some((t) => !t.done) ? "আজ কোনো কাজ বাকি নেই।" : "কোনো কাজ নেই।")));
  if (fc) { const cdn = cdText(fc), n = h("span", { class: "cd-mini" }, ""); const paint = () => { const t = cdText(fc); n.textContent = `${t.big} ${t.unit}`; }; paint(); liveFns.push(paint); cards.push(mini("countdown", "কাউন্টডাউন", h("div", { class: "cd-mini-row" }, n), h("div", { class: "small muted" }, fc.title))); void cdn; }
  else cards.push(mini("countdown", "কাউন্টডাউন", h("p", { class: "small muted" }, "পরীক্ষা বা মিশনের তারিখ দিয়ে উল্টো গণনা শুরু করুন।")));
  const road = c.state.roadmaps[0];
  cards.push(mini("road", "রোডম্যাপ", road ? h("div", null, h("div", { class: "small" }, road.title), h("div", { class: "bar thin", style: "margin:6px 0" }, h("i", { class: "g", style: `width:${Math.round(T.roadProgress(road).frac * 100)}%` })), T.roadProgress(road).next ? h("div", { class: "small muted" }, "পরের ধাপ: " + T.roadProgress(road).next.title) : null) : h("p", { class: "small muted" }, "লক্ষ্য ঠিক করে ধাপে ভাগ করুন।")));
  const ns = T.sortedNotes(c.state).slice(0, 3);
  cards.push(mini("notes", "নোট", ns.length ? h("div", null, ...ns.map((n) => h("button", { class: "linkrow", type: "button", on: { click: () => openNote(c, n.id) } }, n.title || "শিরোনামহীন"))) : h("p", { class: "small muted" }, "এখনো কোনো নোট নেই।")));
  cards.push(mini("timer", "টাইমার", h("div", { class: "tm-today" }, h("b", null, T.fmtMins(T.studyByDay(c.state, 1)[0].mins, toBn)), h("span", { class: "muted small" }, "আজ পড়েছেন"))));
  return h("div", { class: "masonry" }, ...cards);
}

/* ---------- page ---------- */

export function toolsScreen(c) {
  liveFns = []; startLive();
  const wrap = h("div", { class: "tools" });
  wrap.append(h("div", { class: "topbar" }, h("h1", null, TOOL_NAME)));
  const cur = TOOL_TABS.some(([id]) => id === c.tool) ? c.tool : "glance";
  wrap.append(h("div", { class: "chips ana-tabs", role: "tablist", "aria-label": "সরঞ্জামের তালিকা" },
    TOOL_TABS.map(([id, label]) => h("button", { class: "chip-btn", type: "button", role: "tab", "aria-selected": String(cur === id), "aria-pressed": String(cur === id), on: { click: () => c.go("tools/" + id) } }, label))));
  const panels = { glance: glancePanel, tasks: tasksPanel, countdown: countdownPanel, road: roadPanel, notes: notesPanel, timer: timerPanel };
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
