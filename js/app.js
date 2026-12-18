import * as L from "./logic.js";
import * as S from "./store.js";
import { h, clear, toast, openModal, confirmModal, sparkline, logo, icon, ring, getTheme, setTheme, nextTheme, THEME_LABEL, applyTheme } from "./ui.js";
import { openResultForm } from "./forms.js";
import { subjectInfo, BLUEPRINT } from "./blueprint.js";
import * as D from "./dash.js";
import * as H from "./heat.js";
import { searchAll, searchEverything, normalize } from "./search.js";
import { HOLIDAYS } from "./holidays.js";
import * as Cloud from "./cloud.js";
import * as N from "./notify.js";
import { toolsScreen, todayToolsCard, studyTimeCard, widgetNode, WIDGETS, DEFAULT_WIDGETS, TOOL_NAME } from "./tools.js";
import { bookScreen } from "./book.js";
import { clockNode } from "./cal.js";
import { studyByDay, totalDue, fmtMins } from "./tools-data.js";

const { toBn, pctText, formatMarks, fmtDate, dayKey } = L;
const PACK_URL = "data/important-topics.json";
const BUILTIN_ID = "important-topics";
// Ready-made routines shipped with the app. Adding one later is a single tap in Settings.
const PACKS = [
  { id: "important-topics", url: PACK_URL, label: "গুরুত্বপূর্ণ টপিকের রুটিন (২৫টা পরীক্ষা)" },
  { id: "full-100-days", url: "data/full-100-days.json", label: "১০০ দিনের পূর্ণাঙ্গ সিলেবাসের রুটিন (৪৩টা পরীক্ষা)" },
  { id: "micro-140-days", url: "data/micro-140-days.json", label: "১৪০ দিনের মাইক্রো রুটিন (৬০টা কুইজ + মিক্সড/রিভিশন, ১০০টা পরীক্ষা)" },
  { id: "course-prelim-written", url: "data/course-prelim-written.json", label: "প্রিলি ও লিখিত কোর্স প্ল্যান (১৪৮টা লেকচার)", aliases: ["uttoron-51-pioneer"] },
];

let state;
let SYLLABUS = null;
let saveFailed = false;
const ui = { tool: "glance", open: {}, examQ: "", ana: "overview", heat: { metric: "overall", subject: null, micro: null }, routineId: "all", subject: "all", examFilter: "all", list: "unread", more: {}, examsView: "routine", testType: "all" };

/* ======================= helpers ======================= */

const root = () => document.getElementById("app");
const now = () => Date.now();
const appApi = { state: () => state, commit: (fn) => commit(fn), tagWrong: (e, a) => tagWrongModal(e, a), tagWrongTest: (t) => tagWrongTestModal(t) };

function persist() {
  const ok = S.saveState(state);
  if (!ok && !saveFailed) {
    saveFailed = true;
    toast("ডাটা সংরক্ষণ করা যাচ্ছে না। প্রাইভেট মোডে থাকলে বা জায়গা ভরে গেলে এমন হয়।");
  }
  if (ok) saveFailed = false;
  Cloud.schedule();
}

function commit(fn) {
  const y = window.scrollY;
  fn();
  persist();
  render();
  window.scrollTo(0, y);
}

/** What the tools page needs from the app: state, save helpers and navigation. */
function toolsCtx(extra = {}) {
  return { state, ui, commit, render, go, save: () => { persist(); }, ...extra };
}

function activeRoutines() { return L.activeRoutines(state); }

function selectedRoutines() {
  const act = activeRoutines();
  if (ui.routineId !== "all") {
    const r = act.find((x) => x.id === ui.routineId);
    if (r) return [r];
    ui.routineId = "all";
  }
  return act;
}

function subjectName(routine, id) {
  const s = routine && (routine.subjects || []).find((x) => x.id === id);
  if (s) return s.name;
  const bp = subjectInfo(id);
  if (bp) return bp.name;
  return id === "other" || !id ? "অন্যান্য" : id;
}

function buildIndex() {
  const idx = new Map();
  for (const e of state.exams) {
    if (e.deletedAt) continue;
    for (const t of e.topics) idx.set(t.id, { exam: e, topic: t });
  }
  return idx;
}

function rel(ts) {
  const d = L.daysBetweenKeys(dayKey(ts), dayKey(now()));
  if (d <= 0) return "আজ";
  if (d === 1) return "গতকাল";
  return `${toBn(d)} দিন আগে`;
}

function routineById(id) { return state.routines.find((r) => r.id === id); }

function paceChip(p, r) {
  if (r && r.follow === false && p.status !== "done") return h("span", { class: "pill" }, "নিজের মতো পড়ছেন");
  switch (p.status) {
    case "ahead": return h("span", { class: "pill green" }, `${toBn(p.diffDays)} দিন এগিয়ে`);
    case "behind": return h("span", { class: "pill red" }, `${toBn(-p.diffDays)} দিন পিছিয়ে`);
    case "done": return h("span", { class: "pill green" }, "লক্ষ্য পূরণ");
    case "overdue": return h("span", { class: "pill red" }, "সময় শেষ, কিছু বাকি");
    default: return h("span", { class: "pill accent" }, "ঠিক গতিতে");
  }
}

function downloadFile(name, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ======================= routing ======================= */

function route() {
  const hash = location.hash.replace(/^#/, "");
  if (hash.startsWith("exam/")) {
    let id = "";
    try { id = decodeURIComponent(hash.slice(5)); } catch { /* a mangled link: fall through to the exams list */ }
    return { tab: "exams", examId: id || null };
  }
  if (hash === "print") return { tab: "print", examId: null };
  if (hash === "tools" || hash.startsWith("tools/")) return { tab: "tools", tool: hash.slice(6) || "home", examId: null };
  if (["home", "today", "exams", "analysis", "settings"].includes(hash)) return { tab: hash, examId: null };
  return { tab: "home", examId: null };
}

function go(hash) {
  if (location.hash === "#" + hash) render();
  else location.hash = hash;
}

/* ======================= render shell ======================= */

function gateScreen() {
  const file = h("input", { type: "file", accept: "application/json,.json", style: "display:none", on: { change: async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (f && await restoreFromFile(f)) Cloud.continueLocal();
  } } });
  const msg = h("p", { class: "gate-msg small", role: "status" });
  let off = null, stop = false;
  off = Cloud.onStatus((st) => {
    const btn = document.querySelector(".gbtn");
    if (!btn) { if (document.querySelector(".gate") == null && off) off(); return; }
    btn.disabled = st.status === "syncing";
    btn.querySelector("span").textContent = st.status === "syncing" ? "অপেক্ষা করুন…" : "Google দিয়ে লগইন";
    msg.textContent = st.error || "";
    msg.classList.toggle("cloud-err", !!st.error);
  });
  void stop;
  const steps = h("div", { class: "gate-steps", "aria-hidden": "true" }, ...[1, 2, 3, 4, 5].map((n) => h("i", { style: `--n:${n}` })));
  const point = (t, d) => h("li", null, h("b", null, t), h("span", null, d));
  return h("main", { class: "gate" },
    h("section", { class: "gate-side" },
      h("div", { class: "gate-brand" }, logo(44), h("span", null, BRAND.name)),
      h("h1", { class: "gate-head" }, BRAND.tagline),
      h("ul", { class: "gate-points" },
        point("আজকের পড়া", "রুটিন ধরে প্রতিদিনের তালিকা"),
        point("দুর্বল জায়গা", "পরীক্ষার ফল আর পড়া মিলিয়ে হিটম্যাপ"),
        point("সব ডিভাইসে এক", "লগইন করলে ফোন আর কম্পিউটারে একই ডেটা")),
      steps),
    h("section", { class: "gate-main" },
      h("div", { class: "gate-card" },
        h("h2", { class: "gate-title" }, "শুরু করুন"),
        h("p", { class: "small muted gate-sub" }, "BCS প্রস্তুতির পড়া, পরীক্ষা আর অগ্রগতি এক জায়গায়।"),
        h("button", { class: "gate-btn gbtn", type: "button", on: { click: () => Cloud.signIn() } },
          h("img", { src: "icons/google.svg", alt: "", width: "20", height: "20" }), h("span", null, "Google দিয়ে লগইন")),
        msg,
        h("div", { class: "gate-or" }, h("span", null, "অথবা")),
        h("button", { class: "btn gate-btn", type: "button", on: { click: () => Cloud.continueLocal() } }, "লগইন ছাড়া চালান"),
        h("p", { class: "tiny muted gate-note" }, "ডেটা শুধু এই ডিভাইসে থাকবে। পরে চাইলে লগইন করা যাবে।"),
        h("button", { class: "linkbtn", type: "button", on: { click: () => file.click() } }, "ব্যাকআপ ফাইল থেকে শুরু করুন"),
        file),
      h("a", { class: "tiny muted gate-priv", href: "privacy.html" }, "গোপনীয়তা নীতি")));
}

function render() {
  const r = route();
  const app = root();
  clear(app);
  if (!Cloud.access()) { app.append(gateScreen()); return; }
  if (!state.routines.length && !state.settings.seeded) {
    app.append(h("div", { class: "empty" }, "রুটিন লোড হচ্ছে…"));
    return;
  }
  if (S.seedTools(state)) persist();
  if (r.tab === "print") { app.append(bookScreen({ ui, go })); window.scrollTo(0, 0); return; }
  const page = h("main", { class: "page page-" + (r.examId ? "exam" : r.tab) });
  if (r.examId) {
    const exam = state.exams.find((e) => e.id === r.examId && !e.deletedAt);
    if (exam) page.append(examScreen(exam));
    else { go("exams"); return; }
  } else if (r.tab === "home") page.append(homeScreen());
  else if (r.tab === "today") page.append(todayScreen());
  else if (r.tab === "exams") page.append(examsScreen());
  else if (r.tab === "analysis") page.append(analysisScreen());
  else if (r.tab === "tools") page.append(toolsScreen(toolsCtx({ tool: r.tool })));
  else page.append(settingsScreen());
  app.append(brandBar(), page, tabbar(r.examId ? "exams" : r.tab === "today" ? "home" : r.tab));
  runNotify();
}

/* ======================= NOTIFICATIONS ======================= */

let notif = N.loadList(localStorage);
let lastInput = Date.now();

function myName() { return N.personName(state, Cloud.status().name); }

/** Look for new messages. Cheap, runs on render, every minute and when the app comes back to the front. */
function runNotify() {
  if (!state || !Cloud.access()) return;
  const items = N.evaluate(state, notif, { now: now(), name: myName(), usageMins: N.usageToday(localStorage, now()) });
  try {
    const t = JSON.parse(localStorage.getItem("sopanika-timer") || "null");
    if (t && t.mode === "focus" && t.pausedLeft == null && (t.done || t.endAt <= Date.now()) && !notif.seen["timer:" + t.startedAt] && !N.hasOff(state, "study")) {
      items.push({ id: "timer:" + t.startedAt, kind: "study", title: "টাইমার শেষ", text: `${myName() ? myName() + ", " : ""}${toBn(t.planned)} মিনিটের সেশন শেষ। জমা করতে সরঞ্জামের টাইমার খুলুন।`, go: "tools/timer" });
    }
  } catch { /* unreadable timer */ }
  if (items.length) { N.addItems(notif, items, now()); N.saveList(localStorage, notif); }
  paintBadge();
}

function paintBadge() {
  const n = N.unreadCount(notif);
  document.querySelectorAll(".bell-badge").forEach((b) => { b.textContent = n > 9 ? "৯+" : toBn(n); b.hidden = n === 0; });
}

/** Count only time the app is really in use: in front, and touched in the last 90 seconds. */
function startUsageClock() {
  const touch = () => { lastInput = Date.now(); };
  for (const ev of ["pointerdown", "keydown", "scroll", "touchstart"]) window.addEventListener(ev, touch, { passive: true, capture: true });
  setInterval(() => {
    if (document.hidden || !Cloud.access() || Date.now() - lastInput > 90000) return;
    N.addUsage(localStorage, 15, now());
    runNotify();
  }, 15000);
}

function bellBtn(compact) {
  const badge = h("span", { class: "bell-badge", hidden: true }, "");
  const b = h("button", { class: "theme-btn bell-btn", type: "button", title: "বার্তা", "aria-label": "বার্তা", on: { click: openNotifs } }, icon("bell"), compact ? null : "বার্তা", badge);
  queueMicrotask(paintBadge);
  return b;
}

function openNotifs() {
  runNotify();
  const list = notif.items.slice();
  openModal((close) => {
    const body = list.length
      ? h("div", { class: "nlist" }, list.map((n) => h("button", { class: "nitem" + (n.read ? "" : " unread"), type: "button", on: { click: () => { close(); if (n.go) go(n.go); } } },
        h("b", null, n.title), h("span", { class: "small" }, n.text),
        h("span", { class: "tiny muted" }, new Date(n.at).toLocaleString("bn-BD", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })))))
      : h("p", { class: "empty" }, "এখন কোনো নতুন বার্তা নেই। দরকারি কিছু হলে এখানে জানানো হবে।");
    N.markAllRead(notif); N.saveList(localStorage, notif); paintBadge();
    return h("div", null, h("div", { class: "spread" }, h("h2", null, "বার্তা"),
      list.length ? h("button", { class: "btn small", type: "button", on: { click: () => { notif.items = []; N.saveList(localStorage, notif); close(); } } }, "সব মুছুন") : null),
      body, h("p", { class: "tiny muted", style: "margin-top:10px" }, "কোন বার্তা আসবে তা সেটিংসে বদলানো যায়। দিনে অল্প কয়েকটার বেশি আসে না।"));
  });
}

const BRAND = { name: "সোপানিকা", tagline: "ধাপে ধাপে প্রস্তুতি" };

/** Slim header on phones. On wider screens the same brand sits at the top of the side rail. */
function searchBtn(compact) {
  return h("button", { class: "theme-btn search-btn", type: "button", title: "খুঁজুন ( / )", "aria-label": "খুঁজুন", on: { click: openSearch } },
    icon("search"), compact ? null : "খুঁজুন");
}

function openSearch() {
  const input = h("input", { class: "input", type: "text", inputMode: "search", placeholder: "খুঁজুন: টপিক, শব্দ, নোট, কাজ, সেটিং…", "aria-label": "খুঁজুন", autocomplete: "off", enterKeyHint: "search" });
  const out = h("div", { class: "search-out", role: "listbox" });
  let close = () => {};
  const expanded = new Set();
  const open = (to) => {
    close();
    if (typeof to === "string") go(to);
    else if (to.routine) { ui.routineId = to.routine; go("home"); }
    else if (to.node) { ui.heat.subject = to.subject; ui.heat.micro = to.node; ui.ana = "overview"; go("analysis"); }
  };
  const row = (it) => h("button", { class: "search-row", type: "button", role: "option", on: { click: () => open(it.to) } },
    h("span", { class: "sr-main" }, it.title), it.sub ? h("span", { class: "tiny muted" }, it.sub) : null,
    it.read !== undefined ? h("span", { class: "pill" }, it.read ? `${toBn(it.read)} বার` : "পড়া হয়নি") : it.tag ? h("span", { class: "pill" }, it.tag) : null);
  const draw = () => {
    clear(out);
    const q = input.value;
    if (!q.trim()) { out.append(h("p", { class: "small muted" }, "পরীক্ষা, টপিক, ফ্ল্যাশকার্ডের শব্দ, নোট, কাজ বা সেটিং খুঁজুন। একাধিক শব্দ দিলে সবগুলো থাকা ফল আসবে।")); return; }
    const r = searchEverything(state, SYLLABUS, q, { holidays: HOLIDAYS });
    if (!r.total) { out.append(h("p", { class: "small muted" }, "কিছু পাওয়া যায়নি। ছোট বা অন্য শব্দ দিয়ে দেখুন।")); return; }
    out.append(h("p", { class: "tiny muted" }, `${toBn(r.total)}টা ফল`), ...r.sections.map((s) => {
      const all = expanded.has(s.id), items = all ? s.items : s.items.slice(0, 5);
      return h("section", null, h("div", { class: "search-h" }, `${s.title} · ${toBn(s.items.length)}`), ...items.map(row),
        s.items.length > 5 ? h("button", { class: "btn small ghost", type: "button", on: { click: () => { all ? expanded.delete(s.id) : expanded.add(s.id); draw(); } } }, all ? "কম দেখান" : `আরও ${toBn(s.items.length - 5)}টা দেখান`) : null);
    }));
  };
  input.addEventListener("input", draw);
  close = openModal((c) => { close = c; return h("div", { class: "search-box" }, input, out); });
  draw();
  setTimeout(() => input.focus(), 30);
}

function brandBar() {
  return h("header", { class: "brandbar" }, h("button", { class: "brand-link", type: "button", "aria-label": BRAND.name + " — হোমে যান", on: { click: () => go("home") } }, logo(26), h("span", { class: "brand-name" }, BRAND.name)), searchBtn(true), bellBtn(true));
}

function tabbar(current) {
  const tabs = [["home", "হোম"], ["exams", "পরীক্ষা"], ["tools", TOOL_NAME], ["analysis", "বিশ্লেষণ"], ["settings", "সেটিংস"]];
  return h("nav", { class: "tabbar", "aria-label": "প্রধান মেনু" },
    h("button", { class: "rail-brand brand-link", type: "button", "aria-label": BRAND.name + " — হোমে যান", on: { click: () => go("home") } }, logo(40), h("div", null, h("div", { class: "brand-name" }, BRAND.name), h("div", { class: "brand-tag" }, BRAND.tagline))),
    h("div", { class: "rail-actions" }, searchBtn(true), bellBtn(true)),
    h("div", { class: "tabbar-in" },
      tabs.map(([id, label]) =>
        h("button", { class: "tab", type: "button", "aria-current": id === current ? "page" : null, on: { click: () => go(id) } },
          icon(id), h("span", { class: "tab-label" }, label)))));
}

function routineChips() {
  const act = activeRoutines();
  if (act.length < 2) return null;
  const items = [["all", "সব"], ...act.map((r) => [r.id, r.name])];
  return h("div", { class: "chips", role: "group", "aria-label": "রুটিন বাছুন" },
    items.map(([id, name]) =>
      h("button", { class: "chip-btn", type: "button", "aria-pressed": ui.routineId === id ? "true" : "false",
        on: { click: () => { ui.routineId = id; render(); } } }, name)));
}

function pageHead(title, extra) {
  return h("div", { class: "topbar" }, h("h1", null, title), extra || null);
}

function noRoutineCard() {
  return h("div", { class: "card empty" },
    h("p", null, "কোনো সক্রিয় রুটিন নেই।"),
    h("p", { class: "small" }, "সেটিংস থেকে রুটিন যোগ করুন বা আর্কাইভ করাটা ফিরিয়ে আনুন।"),
    h("div", { style: "margin-top:12px" }, h("button", { class: "btn primary", type: "button", on: { click: () => go("settings") } }, "সেটিংসে যান")));
}

/* ======================= HOME ======================= */

function homeCard(r, idx) {
  const pace = L.paceInfo(state, r);
  const frac = pace.totalUnits ? pace.doneUnits / pace.totalUnits : 0;
  const endKey = L.addDays(r.startDate, Math.max(0, pace.days - 1));
  const leftDays = Math.max(0, pace.days - pace.elapsed);
  const timeFrac = Math.min(1, (pace.elapsed + 1) / pace.days);
  const card = h("div", { class: "card home-card" });
  card.append(h("div", { class: "spread" }, h("h2", { style: "margin:0" }, r.name), paceChip(pace, r)));
  const ringWrap = h("div", { class: "ring-wrap" },
    ring(frac, 132, `অগ্রগতি ${pctText(frac)}`),
    h("div", { class: "ring-mid" }, h("div", { class: "ring-pct" }, pctText(frac)), h("div", { class: "tiny muted" }, `${toBn(pace.doneUnits)} / ${toBn(pace.totalUnits)} পড়া`)));
  const count = h("div", { class: "countdown" },
    pace.status === "overdue"
      ? [h("div", { class: "cd-num red-t" }, toBn(pace.remainingUnits)), h("div", { class: "small" }, `টা পড়া বাকি, ${toBn(pace.days)} দিন পার`)]
      : pace.status === "done"
        ? [h("div", { class: "cd-num" }, "✓"), h("div", { class: "small" }, "লক্ষ্য পূরণ হয়েছে")]
        : [h("div", { class: "cd-num" }, toBn(leftDays)), h("div", { class: "small" }, `দিন বাকি · শেষ ${fmtDate(endKey)}`)],
    h("div", { class: "tiny muted", style: "margin-top:6px" }, `দিন ${toBn(Math.min(pace.elapsed + 1, pace.days))} / ${toBn(pace.days)}`),
    h("div", { class: "timebar", role: "img", "aria-label": "সময় বনাম অগ্রগতি" },
      h("i", { class: "t", style: `width:${timeFrac * 100}%` }), h("i", { class: "p", style: `width:${frac * 100}%` })),
    h("div", { class: "tiny muted" }, "ওপরে সময়, নিচে পড়ার অগ্রগতি"));
  card.append(h("div", { class: "home-hero" }, ringWrap, count));
  if (r.follow === false) card.append(h("p", { class: "tiny muted" }, "এই রুটিন অনুসরণ করা হচ্ছে না, তাই আজকের তালিকা নেই।"));
  return card;
}

const WD = ["র", "সো", "ম", "বু", "বৃ", "শু", "শ"];   // Sun..Sat initials

/** Planned topics of the day (all followed routines): how many exist and how many were read today. */
function todayTotals(rs) {
  const idx = buildIndex();
  const k = dayKey(now());
  let goal = 0, done = 0;
  for (const r of rs) {
    if (r.follow === false) continue;
    S.ensureToday(state, r);
    const live = state.today[r.id].ids.filter((id) => idx.has(id));
    goal += live.length;
    done += live.filter((id) => (state.reads[id] || []).some((ts) => dayKey(ts) === k)).length;
  }
  return { goal, done };
}

/** Last 7 days as dots: filled when anything was read that day. */
function weekDots() {
  const days = new Set();
  for (const l of Object.values(state.reads)) for (const ts of l) days.add(dayKey(ts));
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const ts = now() - i * L.DAY;
    out.push({ on: days.has(dayKey(ts)), today: i === 0, wd: WD[new Date(ts).getDay()] });
  }
  return out;
}

/** Distinct topics read on each of the last 7 days, oldest first. */
function weekBars() {
  const per = new Map();
  for (const [tid, l] of Object.entries(state.reads)) for (const ts of l) { const k = dayKey(ts); if (!per.has(k)) per.set(k, new Set()); per.get(k).add(tid); }
  const out = [];
  for (let i = 6; i >= 0; i--) { const ts = now() - i * L.DAY; out.push({ n: (per.get(dayKey(ts)) || new Set()).size, today: i === 0, wd: WD[new Date(ts).getDay()] }); }
  return out;
}

/** Days in a row (ending today, or yesterday if nothing is read yet today) with at least one read. */
function readStreakDays() {
  const days = new Set();
  for (const l of Object.values(state.reads)) for (const ts of l) days.add(dayKey(ts));
  let k = dayKey(now()), n = 0;
  if (!days.has(k)) k = L.addDays(k, -1);
  while (days.has(k)) { n++; k = L.addDays(k, -1); }
  return n;
}

function todayHero(rs) {
  const { goal, done } = todayTotals(rs);
  const bars = weekBars(), max = Math.max(3, ...bars.map((b) => b.n));
  const finished = goal > 0 && done >= goal;
  const frac = goal ? Math.min(1, done / goal) : 0;
  return h("section", { class: "hero2" },
    clockNode(),
    h("div", { class: "hero2-main" },
      h("span", { class: "hring" }, ring(frac, 84, `আজকের অগ্রগতি ${pctText(frac)}`), h("b", null, toBn(done), h("small", null, `/${toBn(goal)}`))),
      h("div", { class: "hero2-txt" },
        h("div", { class: "hero2-k" }, "আজকের লক্ষ্য"),
        h("div", { class: "hero2-s" }, !goal ? "আজকের জন্য কিছু নেই" : finished ? "আজকের পড়া শেষ" : `আরও ${toBn(goal - done)}টা বাকি`))),
    h("button", { class: "btn gold hero2-cta", type: "button", on: { click: () => go("today") } }, finished ? "তালিকা দেখুন" : "পড়া শুরু করুন"),
    h("div", { class: "stairs", role: "img", "aria-label": `গত ৭ দিনে ${toBn(bars.filter((b) => b.n).length)} দিন পড়েছেন` },
      bars.map((b, i) => h("div", { class: "stair" + (b.today ? " today" : "") + (b.n ? "" : " empty") }, h("i", { style: `height:${b.n ? Math.max(30, Math.round((b.n / max) * 100)) : 16 + i * 6}%` }), h("b", null, b.wd)))));
}

function widgetsSection() {
  const ids = (state.settings.homeWidgets || DEFAULT_WIDGETS).filter((id) => WIDGETS.some(([w]) => w === id));
  const ctx = toolsCtx();
  return h("section", { class: "widgets" },
    h("div", { class: "wsec-head" }, h("h2", null, "উইজেট"), h("button", { class: "icon-btn sm", type: "button", "aria-label": ids.length ? "উইজেট সাজান" : "উইজেট যোগ", on: { click: editWidgets } }, icon(ids.length ? "settings" : "plus", 17))),
    ids.length ? h("div", { class: "wgrid" }, ids.map((id) => widgetNode(ctx, id))) : h("p", { class: "small muted" }, "সরঞ্জাম থেকে কাজ, কাউন্টডাউন, কার্ড রিভিউ ইত্যাদি এখানে রাখতে পারেন।"));
}

function editWidgets() {
  const on = (state.settings.homeWidgets || DEFAULT_WIDGETS).filter((id) => WIDGETS.some(([w]) => w === id));
  let order = [...on, ...WIDGETS.map(([id]) => id).filter((id) => !on.includes(id))];
  const checked = new Set(on);
  openModal((close) => {
    const list = h("div", { class: "wedit" });
    const paint = () => {
      clear(list);
      order.forEach((id, i) => {
        const label = WIDGETS.find(([w]) => w === id)[1];
        const cb = h("input", { type: "checkbox", checked: checked.has(id), on: { change: () => { cb.checked ? checked.add(id) : checked.delete(id); } } });
        const mv = (d) => { const j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; paint(); };
        list.append(h("div", { class: "trow" }, h("label", { class: "check-row grow", style: "margin:0" }, cb, label),
          h("button", { class: "btn ghost small", type: "button", "aria-label": "উপরে", disabled: i === 0, on: { click: () => mv(-1) } }, "↑"),
          h("button", { class: "btn ghost small", type: "button", "aria-label": "নিচে", disabled: i === order.length - 1, on: { click: () => mv(1) } }, "↓")));
      });
    };
    paint();
    return h("div", null, h("h2", null, "হোমের উইজেট"), h("p", { class: "small muted" }, "টিক দিন, ওঠানামা করিয়ে সাজান। সরঞ্জামের যেকোনো কিছু এখানে রাখা যায়।"), list,
      h("div", { class: "modal-actions" }, h("button", { class: "btn primary", type: "button", on: { click: () => { close(); commit(() => { state.settings.homeWidgets = order.filter((id) => checked.has(id)); }); } } }, "সংরক্ষণ")));
  });
}

/** One line per routine when several are shown at once; tap to open it in full. */
function homeRow(r) {
  const pace = L.paceInfo(state, r);
  const frac = pace.totalUnits ? pace.doneUnits / pace.totalUnits : 0;
  const leftDays = Math.max(0, pace.days - pace.elapsed);
  const timeFrac = Math.min(1, (pace.elapsed + 1) / pace.days);
  const idx = buildIndex();
  let todayLine = "অনুসরণ করছেন না";
  if (r.follow !== false) {
    S.ensureToday(state, r);
    const live = state.today[r.id].ids.filter((id) => idx.has(id));
    const k = dayKey(now());
    todayLine = `আজ ${toBn(live.filter((id) => (state.reads[id] || []).some((ts) => dayKey(ts) === k)).length)}/${toBn(live.length)}`;
  }
  return h("button", { class: "hrow", type: "button", on: { click: () => { ui.routineId = r.id; render(); } } },
    h("span", { class: "mring" }, ring(frac, 58, `অগ্রগতি ${pctText(frac)}`), h("b", null, pctText(frac))),
    h("span", { class: "hr-main" },
      h("span", { class: "hr-top" }, h("span", { class: "hr-name" }, r.name), paceChip(pace, r)),
      h("span", { class: "hr-meta" }, pace.status === "done" ? "লক্ষ্য পূরণ হয়েছে" : pace.status === "overdue" ? `${toBn(pace.remainingUnits)}টা পড়া বাকি, সময় পার` : `${toBn(leftDays)} দিন বাকি · দিন ${toBn(Math.min(pace.elapsed + 1, pace.days))}/${toBn(pace.days)}`, " · ", todayLine),
      h("span", { class: "timebar", role: "img", "aria-label": "সময় বনাম অগ্রগতি" }, h("i", { class: "t", style: `width:${timeFrac * 100}%` }), h("i", { class: "p", style: `width:${frac * 100}%` }))));
}

function homeScreen() {
  const wrap = h("div", { class: "page-home" });
  wrap.append(h("div", { class: "hello" },
    h("div", null, h("h1", { class: "hello-hi" }, N.greeting(myName(), now())),
      h("div", { class: "dateline small muted" }, new Date(now()).toLocaleDateString("bn-BD", { weekday: "long", day: "numeric", month: "long" }) + (state.settings.goalText ? " · " + state.settings.goalText : "")))));
  if (S.needsBackup(state)) {
    wrap.append(h("div", { class: "banner" },
      h("div", null, "৭ দিনের বেশি হলো ব্যাকআপ নেওয়া হয়নি।"),
      h("div", { style: "margin-top:8px" }, h("button", { class: "btn primary", type: "button", on: { click: doExport } }, "এখনই ব্যাকআপ নিন"))));
  }
  const chips = routineChips();
  if (chips) wrap.append(chips);
  const rs = selectedRoutines();
  if (!rs.length) { wrap.append(noRoutineCard()); return wrap; }
  const idx = buildIndex();
  const side = h("div", { class: "col" });
  const main = h("div", { class: "col" });
  main.append(todayHero(rs), widgetsSection());
  if (rs.length === 1) main.append(homeCard(rs[0], idx));
  else main.append(h("div", { class: "hlist" }, rs.map((r) => homeRow(r))));
  const ins = L.insights(state).slice(0, 2);
  if (ins.length) side.append(h("section", { class: "card home-ins" }, h("h2", null, "এখন সবচেয়ে জরুরি"),
    ins.map((x) => h("p", { class: "ins-line" }, x.text)),
    h("button", { class: "btn small", type: "button", style: "margin-top:8px", on: { click: () => go("analysis") } }, "সব বিশ্লেষণ")));
  wrap.append(h("div", { class: "home-split" }, main, side));
  return wrap;
}

/* ======================= TODAY ======================= */

function todayScreen() {
  const wrap = h("div", { class: "page-today" });
  wrap.append(pageHead("আজকের পড়া", h("button", { class: "btn primary", type: "button", on: { click: () => openResultForm(appApi, {}) } }, "+ ফল জমা")));
  if (S.needsBackup(state)) {
    wrap.append(h("div", { class: "banner" },
      h("div", null, "৭ দিনের বেশি হলো ব্যাকআপ নেওয়া হয়নি। ব্রাউজারের ডাটা মুছে গেলে সব হারাবে।"),
      h("div", { style: "margin-top:8px" }, h("button", { class: "btn primary", type: "button", on: { click: doExport } }, "এখনই ব্যাকআপ নিন"))));
  }
  const chips = routineChips();
  if (chips) wrap.append(chips);
  const rs = selectedRoutines();
  if (!rs.length) { wrap.append(noRoutineCard()); return wrap; }

  const idx = buildIndex();
  let planChanged = false;
  const main = h("div", { class: "col" }), side = h("div", { class: "col" });
  const followed = rs.filter((r) => r.follow !== false);
  for (const r of followed) {
    const before = state.today[r.id]?.key;
    S.ensureToday(state, r);
    if (state.today[r.id].key !== before) planChanged = true;
  }
  if (planChanged) S.saveState(state);

  if (followed.length > 1) main.append(todayOverview(followed, idx));
  // with several routines only the first unfinished one is open; the rest are one line each
  const firstOpen = followed.find((r) => { const t = todayStats(r, idx); return t.done < t.goal; });
  for (const r of rs) {
    if (r.follow === false) { main.append(freeRoutineCard(r)); continue; }
    main.append(rs.length === 1 ? todayCard(r, idx) : fold("t:" + r.id, todayHead(r, idx), () => todayBody(r, idx), firstOpen === r, "tfold"));
  }

  const tbu = rs.flatMap((r) => L.takenButUnread(state, r).map((x) => ({ ...x, routine: r })));
  if (tbu.length) side.append(takenUnreadCard(tbu, rs.length > 1));
  side.append(rs.length === 1 ? weeklyCard(rs[0], false) : weeklyAll(rs));
  const tc = todayToolsCard(toolsCtx());
  if (tc) side.prepend(tc);
  wrap.append(h("div", { class: "split" }, main, side));
  return wrap;
}

/** How much of today's list of one routine is done. */
function todayStats(r, idx) {
  const live = state.today[r.id].ids.filter((id) => idx.has(id));
  const k = dayKey(now());
  const readNow = new Set(live.filter((id) => (state.reads[id] || []).some((ts) => dayKey(ts) === k)));
  return { live, goal: live.length, done: readNow.size, readNow, extra: Math.max(0, S.readsToday(state, r) - readNow.size) };
}

/** Several routines: the total for today, then each routine below. */
function todayOverview(followed, idx) {
  let goal = 0, done = 0;
  for (const r of followed) { const t = todayStats(r, idx); goal += t.goal; done += t.done; }
  return h("section", { class: "card hero" },
    h("div", { class: "hero-top" },
      h("div", null,
        h("div", { class: "hero-k" }, `আজ, ${toBn(followed.length)}টা রুটিন মিলিয়ে`),
        h("div", { class: "hero-n" }, toBn(done), h("span", null, ` / ${toBn(goal)} টা`)),
        h("div", { class: "small muted" }, goal && done >= goal ? "সব তালিকা শেষ" : `আরও ${toBn(Math.max(0, goal - done))}টা বাকি`))),
    goal ? h("div", { class: "bar", style: "margin-top:12px" }, h("i", { class: "a", style: `width:${Math.min(100, (done / goal) * 100)}%` })) : null);
}

/** Folded header of one routine's today list: name, done/total, pace, bar. */
function todayHead(r, idx) {
  const t = todayStats(r, idx);
  const pace = L.paceInfo(state, r);
  return h("span", { class: "xsum" },
    h("span", { class: "tf-top" }, h("span", { class: "xtitle" }, r.name), h("span", { class: "tf-n" }, `${toBn(t.done)}/${toBn(t.goal)}`)),
    h("span", { class: "xmeta" }, t.goal && t.done >= t.goal ? "আজকের তালিকা শেষ" : `আজ ${toBn(t.goal)}টা · ${pace.status === "overdue" ? "সময় পার" : toBn(Math.max(0, pace.days - pace.elapsed)) + " দিন বাকি"}`),
    h("span", { class: "bar thin" }, h("i", { class: "a", style: `width:${t.goal ? Math.min(100, (t.done / t.goal) * 100) : 0}%` })));
}

/** A routine the person is not following: no daily list, no nagging. Reading is still tracked. */
function freeRoutineCard(r) {
  const prog = L.routineProgress(state, r);
  const today = S.readsToday(state, r);
  return h("div", { class: "card" },
    h("div", { class: "spread" },
      h("div", null, h("div", { class: "small muted" }, r.name), h("div", { class: "small" }, "অনুসরণ করছেন না, নিজের মতো পড়ছেন")),
      h("button", { class: "btn", type: "button", on: { click: () => commit(() => S.updateRoutine(state, r.id, { follow: true })) } }, "অনুসরণ শুরু")),
    h("p", { class: "tiny muted", style: "margin-top:8px" },
      `মোট ${toBn(prog.doneUnits)}/${toBn(prog.totalUnits)} পড়া হয়েছে${today ? `, আজ ${toBn(today)}টা` : ""}। “পরীক্ষা” ট্যাব থেকে যেকোনো টপিক পড়লে এখানে জমা হবে।`));
}

/** Single routine: the big number on top, then the same body. */
function todayCard(r, idx) {
  const t = todayStats(r, idx);
  const pace = L.paceInfo(state, r);
  const card = h("div", { class: "card" });
  card.append(h("div", { class: "spread" },
    h("div", null,
      h("div", { class: "big" }, `${toBn(Math.min(t.done, 999))}`, h("span", { class: "muted", style: "font-size:18px;font-weight:500" }, ` / ${toBn(t.goal)} টা`)),
      h("div", { class: "small muted" }, pace.status === "done" ? "লক্ষ্য পূরণ হয়েছে, হালকা রিভিশন" : `দিন ${toBn(Math.min(pace.elapsed + 1, pace.days))} / ${toBn(pace.days)}`)),
    paceChip(pace)));
  card.append(todayBody(r, idx));
  return card;
}

function todayBody(r, idx) {
  const plan = state.today[r.id];
  const pace = L.paceInfo(state, r);
  const ctx = L.buildCtx(state, r);
  const { live, goal, done: doneToday, readNow, extra: extraToday } = todayStats(r, idx);
  const todayK = dayKey(now());
  const card = h("div", { class: "tbody" });
  // one bubble per planned topic, filled in as it is read (like shading an OMR sheet)
  card.append(goal && goal <= 48
    ? h("div", { class: "bubbles", role: "img", "aria-label": `${doneToday}/${goal}` }, live.map((id) => h("i", { class: readNow.has(id) ? "on" : "" })))
    : h("div", { class: "bar", style: "margin-top:10px" }, h("i", { class: "a", style: `width:${goal ? Math.min(100, (doneToday / goal) * 100) : 0}%` })));
  if (extraToday > 0) card.append(h("div", { class: "tiny muted", style: "margin-top:4px" }, `তালিকার বাইরে আরও ${toBn(extraToday)}টা পড়েছেন, এগুলোও মোট হিসাবে ধরা হয়েছে।`));

  if (pace.heavy) {
    card.append(h("div", { class: "banner", style: "margin:10px 0 0" },
      `সময়সীমা অনুযায়ী দিনে ${toBn(pace.quota)}টা পড়তে হবে, এটা কঠিন হতে পারে। চাইলে সেটিংসে দিন বাড়াতে বা লক্ষ্য পড়ার সংখ্যা কমাতে পারেন।`));
  }
  if (pace.status === "overdue") {
    card.append(h("div", { class: "banner red", style: "margin:10px 0 0" },
      `নির্ধারিত ${toBn(pace.days)} দিন পার হয়ে গেছে, ${toBn(pace.remainingUnits)}টা পড়া বাকি। সেটিংসে দিন বাড়ালে নতুন হিসাব হবে।`));
  }
  if (pace.status !== "done") {
    const endKey = L.addDays(r.startDate, Math.max(0, pace.days - 1));
    const leftDays = Math.max(0, pace.days - pace.elapsed);
    const sc = L.scheduleOf(state, r);
    card.append(h("details", { class: "tdet" },
      h("summary", null, `বাকি ${toBn(pace.remainingUnits)}টা · ${toBn(leftDays)} দিন · দিনে গড়ে ${toBn(pace.quota)}টা`),
      h("div", { class: "tiny muted", style: "padding:6px 0 2px" },
        h("div", null, `শেষ হওয়ার তারিখ ${fmtDate(endKey)}`),
        pace.projectedKey && pace.status !== "done" ? h("div", null, `শেষ ৭ দিনের গতিতে শেষ হবে ${fmtDate(pace.projectedKey)}`) : null,
        sc && sc.warn.length ? h("div", null, sc.warn.join(" ")) : null)));
  }
  const byExam = r.planBy !== "smart";
  const list = h("ul", { class: "rows", style: "margin-top:6px" });
  let lastExam = null;
  for (const id of plan.ids) {
    const info = idx.get(id);
    if (!info) continue;
    if (byExam && info.exam.id !== lastExam) {
      lastExam = info.exam.id;
      const n = plan.ids.filter((x) => idx.get(x)?.exam.id === lastExam).length;
      list.append(h("li", { class: "exam-head" }, h("span", null, info.exam.name), h("span", { class: "muted tiny" }, `${subjectName(r, info.exam.subject)} · ${toBn(n)}টা`)));
    }
    const sc = L.scoreTopic(ctx, info.exam, info.topic);
    const lr = sc.lastRead;
    list.append(todayRow(r, info, sc, lr != null && dayKey(lr) === todayK, byExam));
  }
  card.append(list);
  if (!plan.ids.length) card.append(h("div", { class: "empty" }, "আজকের জন্য কিছু নেই।"));

  if (doneToday >= goal && goal > 0) {
    card.append(h("div", { class: "row", style: "margin-top:10px;justify-content:space-between" },
      h("span", { class: "small muted" }, "আজকের তালিকা শেষ।"),
      h("button", { class: "btn", type: "button", on: { click: () => commit(() => {
        plan.ids.push(...L.pickToday(state, r, 5, plan.ids));
      }) } }, "আরও ৫টা নিন")));
  }
  return card;
}

function todayRow(r, info, sc, done, byExam) {
  const { exam, topic } = info;
  const target = r.targetReads;
  const subtitle = byExam ? null : `${exam.name} · ${subjectName(r, exam.subject)}`;
  const reasons = sc.reasons.slice(0, 2).map((x) => h("span", { class: "pill" + (x.includes("ভুল") || x.includes("তবু") ? " red" : x === "অপঠিত" ? " yellow" : "") }, x));
  return h("li", { class: "trow" + (done ? " done" : "") },
    h("button", { class: "check" + (done ? " on" : ""), type: "button", "aria-label": done ? "পড়া ফিরিয়ে নিন" : "পড়লাম",
      on: { click: () => commit(() => { if (done) S.undoRead(state, topic.id); else S.markRead(state, topic.id); }) } }, done ? "✓" : ""),
    h("div", { class: "grow" },
      h("div", { class: "tname" }, topic.grp ? h("span", { class: "grp" }, topic.grp) : null, topic.name),
      subtitle ? h("div", { class: "tsub" }, subtitle) : null,
      done ? null : h("div", { class: "reasons" }, reasons)),
    h("div", { class: "cnt " + L.topicStatus(sc.count, target), title: `${toBn(sc.count)} বার পড়া` }, toBn(sc.count)),
    done ? null : h("button", { class: "btn ghost tiny", type: "button", on: { click: () => commit(() => S.skipToday(state, r, topic.id)) } }, "বাদ"));
}

function takenUnreadCard(list, multi) {
  const open = ui.more.tbu;
  const shown = open ? list : list.slice(0, 6);
  const card = h("div", { class: "card" },
    h("h2", null, `পরীক্ষা দেওয়া হয়ে গেছে, তবু অপঠিত (${toBn(list.length)})`),
    h("p", { class: "small muted" }, "প্রশ্ন কেমন আসে তা দেখে ফেলেছেন, কিন্তু এই অংশগুলো একবারও পড়া হয়নি। রিভিশনে এগুলো আগে সারুন।"));
  const ul = h("ul", { class: "rows", style: "margin-top:6px" });
  for (const x of shown) {
    ul.append(h("li", { class: "trow" },
      h("div", { class: "grow" },
        h("div", { class: "tname" }, x.topic.grp ? h("span", { class: "grp" }, x.topic.grp) : null, x.topic.name),
        h("div", { class: "tsub" }, `${[x.exam.name, L.marksText(x.exam), multi ? x.routine.name : ""].filter(Boolean).join(" · ")}`)),
      h("button", { class: "plus", type: "button", "aria-label": "পড়লাম", on: { click: () => commit(() => S.markRead(state, x.topic.id)) } }, "+১")));
  }
  card.append(ul);
  if (list.length > 6) {
    card.append(h("button", { class: "btn ghost", type: "button", on: { click: () => { ui.more.tbu = !open; render(); } } },
      open ? "কম দেখান" : `সব ${toBn(list.length)}টা দেখুন`));
  }
  return card;
}

/** Several routines: one card, one line per routine, then the topics that need attention most. */
function weeklyAll(rs) {
  const ws = rs.map((r) => ({ r, w: L.weeklySummary(state, r) }));
  const card = h("div", { class: "card" }, h("h2", null, "গত ৭ দিন"));
  card.append(h("div", { class: "wk-table" },
    h("span", { class: "wk-h" }, ""), h("span", { class: "wk-h" }, "পড়া"), h("span", { class: "wk-h" }, "দিন"), h("span", { class: "wk-h" }, "পরীক্ষা"),
    ws.flatMap(({ r, w }) => [h("span", { class: "wk-n" }, r.name), h("span", null, toBn(w.reads)), h("span", null, `${toBn(w.readDays)}/৭`), h("span", null, toBn(w.attempts))])));
  const weak = [];
  for (let i = 0; i < 4; i++) for (const { w } of ws) if (w.weakest[i]) weak.push(w.weakest[i]);
  if (weak.length) {
    card.append(h("h3", null, "এখন সবচেয়ে বেশি দরকার"));
    card.append(h("ul", { class: "rows" }, weak.slice(0, 6).map((x) =>
      h("li", { class: "trow" }, h("div", { class: "grow" },
        h("div", { class: "tname" }, x.topic.name),
        h("div", { class: "tsub" }, `${x.exam.name} · ${x.reasons.slice(0, 2).join(", ") || "রিভিশন"}`))))));
  }
  return card;
}

function weeklyCard(r, showName) {
  const w = L.weeklySummary(state, r);
  const card = h("div", { class: "card" }, h("h2", null, `গত ৭ দিন${showName ? " · " + r.name : ""}`));
  const kv = h("div", { class: "kv" },
    h("span", null, "মোট পড়া"), h("span", null, `${toBn(w.reads)} বার`),
    h("span", null, "যত দিন পড়েছেন"), h("span", null, `${toBn(w.readDays)} / ৭`),
    h("span", null, "পরীক্ষা দিয়েছেন"), h("span", null, `${toBn(w.attempts)} টা`));
  if (w.avgPct != null) {
    let trend = "";
    if (w.prevAvgPct != null) {
      const d = Math.round((w.avgPct - w.prevAvgPct) * 100);
      trend = d === 0 ? " (আগের সপ্তাহের মতোই)" : d > 0 ? ` (আগের সপ্তাহের চেয়ে ${toBn(d)}% বেশি)` : ` (আগের সপ্তাহের চেয়ে ${toBn(-d)}% কম)`;
    }
    kv.append(h("span", null, "গড় স্কোর"), h("span", null, pctText(w.avgPct) + trend));
  }
  card.append(kv);
  if (w.weakest.length) {
    card.append(h("h3", null, "এখন সবচেয়ে বেশি দরকার"));
    card.append(h("ul", { class: "rows" }, w.weakest.map((x) =>
      h("li", { class: "trow" }, h("div", { class: "grow" },
        h("div", { class: "tname" }, x.topic.name),
        h("div", { class: "tsub" }, `${x.exam.name} · ${x.reasons.slice(0, 2).join(", ") || "রিভিশন"}`))))));
  }
  return card;
}

/* ======================= EXAMS ======================= */

const seg = (items, cur, on, label) => h("div", { class: "seg", role: "tablist", "aria-label": label },
  items.map(([id, text]) => h("button", { type: "button", role: "tab", "aria-selected": cur === id ? "true" : "false", on: { click: () => on(id) } }, text)));

/** A folded group whose open/closed choice survives re-renders (kept in ui.open for the session). */
function fold(key, summary, body, defaultOpen, cls = "xfold") {
  const open = key in ui.open ? ui.open[key] : defaultOpen;
  const d = h("details", { class: cls, open }, h("summary", null, summary), h("div", { class: "xbody" }));
  let filled = false;
  const fill = () => { if (!filled) { filled = true; d.lastChild.append(body()); } };
  if (open) fill();
  d.addEventListener("toggle", () => { ui.open[key] = d.open; if (d.open) fill(); });
  return d;
}

function examsScreen() {
  const wrap = h("div", { class: "page-exams" });
  wrap.append(pageHead("পরীক্ষা", h("div", { class: "row" },
    h("button", { class: "btn", type: "button", on: { click: () => openResultForm(appApi, {}) } }, "+ ফল"),
    h("button", { class: "btn primary", type: "button", on: { click: () => examFormModal() } }, "+ নতুন"))));
  wrap.append(seg([["routine", "রুটিনের পরীক্ষা"], ["tests", `টেস্টের ফল (${toBn(state.tests.length)})`]], ui.examsView, (id) => { ui.examsView = id; render(); }, "পরীক্ষার ধরন"));
  if (ui.examsView === "tests") { wrap.append(testsView()); return wrap; }
  const chips = routineChips();
  if (chips) wrap.append(chips);
  const rs = selectedRoutines();
  if (!rs.length) { wrap.append(noRoutineCard()); return wrap; }

  const subjects = new Map();
  for (const r of rs) for (const s of r.subjects || []) subjects.set(s.id, s.name);
  if (state.exams.some((e) => !e.deletedAt && e.subject === "other")) subjects.set("other", "অন্যান্য");
  if (ui.subject !== "all" && !subjects.has(ui.subject)) ui.subject = "all";

  const q = h("input", { class: "input xsearch", type: "text", inputMode: "search", placeholder: "পরীক্ষার নাম খুঁজুন", value: ui.examQ || "", "aria-label": "পরীক্ষার নাম খুঁজুন",
    on: { input: () => { ui.examQ = q.value; paint(); } } });
  const subj = h("select", { class: "input", "aria-label": "বিষয়", on: { change: (e) => { ui.subject = e.target.value; render(); } } },
    h("option", { value: "all", selected: ui.subject === "all" }, "সব বিষয়"),
    [...subjects].map(([id, name]) => h("option", { value: id, selected: ui.subject === id }, name)));
  wrap.append(h("div", { class: "xfilters" }, q, subj));
  wrap.append(h("div", { class: "chips" }, [["all", "সব"], ["unread", "পড়া বাকি"], ["notaken", "পরীক্ষা বাকি"], ["alert", "সতর্কতা"]].map(([id, label]) =>
    h("button", { class: "chip-btn", type: "button", "aria-pressed": ui.examFilter === id ? "true" : "false", on: { click: () => { ui.examFilter = id; render(); } } }, label))));

  const box = h("div", { class: "xlist" });
  wrap.append(box);

  function paint() {
    clear(box);
    const query = normalize(ui.examQ || "");
    const filtering = ui.examFilter !== "all" || ui.subject !== "all" || !!query;
    const groups = [];   // { r, subjects: [{ id, name, exams }] }
    for (const r of rs) {
      const by = new Map();
      for (const e of L.routineExams(state, r.id)) {
        if (ui.subject !== "all" && e.subject !== ui.subject) continue;
        if (query && !normalize(e.name).includes(query)) continue;
        const st = L.examStats(state, e, r.targetReads);
        if (ui.examFilter === "alert" && !st.alert) continue;
        if (ui.examFilter === "unread" && !(st.unread > 0)) continue;
        if (ui.examFilter === "notaken" && st.attempted) continue;
        const l = by.get(e.subject) || []; l.push(e); by.set(e.subject, l);
      }
      const order = [...(r.subjects || []).map((x) => x.id), "other"];
      const names = new Map([...(r.subjects || []).map((x) => [x.id, x.name]), ["other", "অন্যান্য"]]);
      const subs = [...by.keys()].sort((x, y) => (order.indexOf(x) < 0 ? 99 : order.indexOf(x)) - (order.indexOf(y) < 0 ? 99 : order.indexOf(y)))
        .map((id) => ({ id, name: names.get(id) || "অন্যান্য", exams: by.get(id) }));
      if (subs.length) groups.push({ r, subs });
    }
    if (!groups.length) { box.append(h("div", { class: "empty" }, filtering ? "এই ফিল্টারে কোনো পরীক্ষা নেই।" : "এখনো কোনো পরীক্ষা নেই।")); return; }
    const subjectFolds = (r, subs, soloGroup) => h("div", { class: "xgroups" }, subs.map((g) =>
      fold(`${r.id}:${g.id}`, foldSummary(g.name, r, g.exams), () => h("div", { class: "xrows" }, g.exams.map((e) => examRow(r, e, g.name))),
        filtering || (soloGroup && subs.length === 1))));
    if (groups.length === 1) { box.append(subjectFolds(groups[0].r, groups[0].subs, true)); return; }
    for (const { r, subs } of groups)
      box.append(fold(`r:${r.id}`, foldSummary(r.name, r, subs.flatMap((g) => g.exams), true), () => subjectFolds(r, subs, false), filtering, "xfold top"));
  }
  paint();
  return wrap;
}

function foldSummary(title, r, exams, isRoutine) {
  let read = 0, total = 0, taken = 0;
  const sum = { good: 0, partial: 0, unread: 0, total: 0 };
  for (const e of exams) {
    const st = L.examStats(state, e, r.targetReads);
    read += st.read1; total += st.total; if (st.attempted) taken++;
    sum.good += st.good; sum.partial += st.partial; sum.unread += st.unread; sum.total += st.total;
  }
  return h("span", { class: "xsum" },
    h("span", { class: "xtitle" }, title),
    h("span", { class: "xmeta" }, `${toBn(exams.length)}টা পরীক্ষা · ${toBn(read)}/${toBn(total)} টপিক পড়া${taken ? ` · ${toBn(taken)}টা দেওয়া` : ""}`),
    segBar(sum, true));
}

function examRow(r, e, groupName) {
  const st = L.examStats(state, e, r.targetReads);
  const atts = L.examAttempts(state, e.id);
  const last = atts.length ? L.attemptResult(atts[atts.length - 1]) : null;
  const tone = st.total && st.good === st.total ? "g" : st.read1 > 0 ? "y" : "r";
  const name = / — /.test(e.name) && /^লেকচার/.test(e.name.split(" — ").slice(1).join(" — ")) ? e.name.split(" — ").slice(1).join(" — ") : e.name;
  const bits = [`${toBn(st.read1)}/${toBn(st.total)} পড়া`];
  const mk = L.marksText(e); if (mk) bits.push(mk);
  bits.push(atts.length ? `পরীক্ষা ${toBn(atts.length)} বার${last && last.pct != null ? ": " + pctText(last.pct) : ""}` : "পরীক্ষা বাকি");
  void groupName;
  return h("button", { class: "xrow", type: "button", on: { click: () => go("exam/" + encodeURIComponent(e.id)) } },
    h("i", { class: "xdot " + tone, "aria-hidden": "true" }),
    h("span", { class: "xmain" }, h("span", { class: "xname" }, name), h("span", { class: "xsub" }, bits.join(" · ")),
      st.alert ? h("span", { class: "xwarn" }, `পরীক্ষা দিয়েছেন, ${toBn(st.unread)}টা টপিক অপঠিত`) : null),
    h("span", { class: "xgo", "aria-hidden": "true" }, "›"));
}

function segBar(st, thin) {
  const t = st.total || 1;
  return h("div", { class: "bar" + (thin ? " thin" : "") },
    h("i", { class: "g", style: `width:${(st.good / t) * 100}%` }),
    h("i", { class: "y", style: `width:${(st.partial / t) * 100}%` }),
    h("i", { class: "r", style: `width:${(st.unread / t) * 100}%` }));
}

/* ======================= EXAM DETAIL ======================= */

function examScreen(exam) {
  const r = routineById(exam.routineId);
  const wrap = h("div");
  wrap.append(h("div", { class: "topbar" },
    h("button", { class: "back", type: "button", on: { click: () => go("exams") } }, "← পিছনে"),
    h("h1", null, exam.name)));
  const target = r.targetReads;
  const st = L.examStats(state, exam, target);

  const sum = h("div", { class: "card" },
    h("div", { class: "spread" },
      h("div", { class: "small muted" }, `${subjectName(r, exam.subject)} · ${r.name}`),
      h("span", { class: "marks" }, L.marksText(exam))),
    h("div", { style: "margin:10px 0 8px" }, segBar(st)),
    h("div", { class: "row wrap small" },
      h("span", null, `${toBn(st.read1)}/${toBn(st.total)} পড়া`),
      st.unread ? h("span", { class: "pill red" }, `${toBn(st.unread)} অপঠিত`) : null,
      st.partial ? h("span", { class: "pill yellow" }, `${toBn(st.partial)} কম পড়া`) : null,
      st.good ? h("span", { class: "pill green" }, `${toBn(st.good)} লক্ষ্য পূরণ`) : null),
    st.alert ? h("div", { class: "alert" }, `পরীক্ষা দিয়েছেন, কিন্তু ${toBn(st.unread)}টা টপিক অপঠিত`) : null,
    exam.note ? h("p", { class: "tiny muted", style: "margin-top:8px" }, exam.note) : null,
    h("p", { class: "tiny muted", style: "margin-top:8px" }, `লাল = অপঠিত · হলুদ = ${toBn(target)} বারের কম · সবুজ = ${toBn(target)}+ বার`),
    h("div", { class: "row wrap", style: "margin-top:12px" },
      h("button", { class: "btn primary", type: "button", on: { click: () => attemptModal(exam) } }, "পরীক্ষা দিলাম"),
      h("button", { class: "btn", type: "button", on: { click: () => readAll(exam) } }, "পুরো পরীক্ষা পড়া শেষ")));
  wrap.append(sum);
  wrap.append(verdictCard(exam, r));

  const ctx = L.buildCtx(state, r);
  const list = h("ul", { class: "rows" });
  const effT = L.effTopics(state, exam), homeIdx = buildIndex();
  if (exam.covers && exam.covers.length) wrap.append(h("div", { class: "card small" }, exam.kind === "revision" ? "রিভিশন পরীক্ষা — এর আগের কয়েকটা পরীক্ষার এই টপিকগুলো থেকে:" : "মিক্সড পরীক্ষা — আগের পরীক্ষাগুলোর এই টপিকগুলো থেকে:"));
  for (const t of effT) {
    const sc = L.scoreTopic(ctx, (homeIdx.get(t.id) || {}).exam || exam, t);
    list.append(h("li", { class: "trow" },
      h("div", { class: "cnt " + sc.status, title: `${toBn(sc.count)} বার` }, toBn(sc.count)),
      h("div", { class: "grow" },
        h("div", { class: "tname" }, t.grp ? h("span", { class: "grp" }, t.grp) : null, t.name),
        h("div", { class: "tsub" }, sc.lastRead ? `শেষ পড়া: ${rel(sc.lastRead)}` : "একবারও পড়া হয়নি"),
        topicPill(sc.tv)),
      sc.count ? h("button", { class: "minus", type: "button", "aria-label": "একবার কমান", on: { click: () => commit(() => S.undoRead(state, t.id)) } }, "−") : null,
      h("button", { class: "plus", type: "button", "aria-label": "পড়লাম", on: { click: () => commit(() => S.markRead(state, t.id)) } }, "+১")));
  }
  wrap.append(h("div", { class: "card" }, h("h2", null, `টপিক (${toBn(effT.length)})`), list));

  wrap.append(attemptsCard(exam));

  wrap.append(h("div", { class: "card" },
    h("div", { class: "row wrap" },
      h("button", { class: "btn", type: "button", on: { click: () => examFormModal(exam) } }, "সম্পাদনা"),
      h("button", { class: "btn danger", type: "button", on: { click: async () => {
        const ok = await confirmModal({ title: "পরীক্ষাটা মুছবেন?", text: "এটা ট্র্যাশে যাবে, ৩০ দিন পর্যন্ত সেটিংস থেকে ফেরানো যাবে।", okLabel: "মুছুন", danger: true });
        if (!ok) return;
        commit(() => S.deleteExam(state, exam.id));
        go("exams");
        toast("পরীক্ষা ট্র্যাশে গেছে", { label: "ফেরান", run: () => commit(() => S.restoreExam(state, exam.id)) });
      } } }, "মুছে ফেলুন"))));
  return wrap;
}

function verdictBadge(v, bare) {
  const info = L.VERDICT_INFO[v.kind];
  const extra = v.tentative ? " · ১ বারের ফল" : "";
  return h("div", { style: bare ? null : "margin-top:8px" }, h("span", { class: "pill " + info.tone }, info.label + extra));
}

function topicPill(tv) {
  if (!["sure", "maybe", "practice"].includes(tv.key)) return null;
  const hint = tv.key === "sure" ? "ভুল ট্যাগ করেছেন, তারপর আর পড়া হয়নি" : tv.key === "maybe" ? "কম পড়া, আর পরীক্ষাও ভালো যায়নি" : "পড়া হয়েছে, কিন্তু স্কোর কম";
  return h("div", { class: "reasons" }, h("span", { class: "pill " + tv.tone, title: hint }, tv.label));
}

function verdictCard(exam, r) {
  const v = L.examVerdict(state, exam, r);
  const info = L.VERDICT_INFO[v.kind];
  const T = L.verdictThresholds(state);
  const card = h("div", { class: "card" });
  card.append(h("div", { class: "spread" },
    h("h2", { style: "margin:0" }, "সামগ্রিক রায়"),
    h("span", { class: "pill " + info.tone }, info.label)));
  card.append(h("p", { class: "small", style: "margin-top:8px" }, info.advice));
  if (v.tentative) card.append(h("p", { class: "tiny muted", style: "margin-top:4px" }, "মাত্র ১ বার পরীক্ষা দেওয়া হয়েছে, তাই রায়টা নিশ্চিত নয়। আরেকবার দিলে পাকা হবে।"));
  const trendText = v.trend === "up" ? "↑ উন্নতি হচ্ছে" : v.trend === "down" ? "↓ নামছে" : v.trend === "flat" ? "→ প্রায় একই" : "—";
  const kv = h("div", { class: "kv", style: "margin-top:10px" },
    h("span", null, "পরীক্ষা দিয়েছেন"), h("span", null, `${toBn(v.n)} বার`),
    h("span", null, v.scored > 3 ? "গড় স্কোর (শেষ ৩ বার)" : "গড় স্কোর"), h("span", null, pctText(v.recent)));
  if (v.recent != null && v.negMissing) kv.append(h("span", { class: "muted" }, "নেগেটিভ মার্কিং"), h("span", { class: "muted" }, "কিছু পরীক্ষায় যোগ হয়নি"));
  if (v.accuracy != null) kv.append(h("span", null, "নির্ভুলতা (সঠিক ÷ উত্তর দেওয়া)"), h("span", null, pctText(v.accuracy)));
  kv.append(h("span", null, "স্কোরের ধারা"), h("span", null, trendText),
    h("span", null, `পড়ার অবস্থা (${toBn(Math.round(T.read * 100))}%+ হলে বেশি)`), h("span", null, pctText(v.depth)));
  card.append(kv);
  return card;
}

function readAll(exam) {
  const stamp = now();
  commit(() => S.readWholeExam(state, exam.id, stamp));
  toast(`${toBn(L.effTopics(state, exam).length)}টা টপিকে একবার করে যোগ হলো`, {
    label: "ফেরান",
    run: () => commit(() => {
      for (const t of L.effTopics(state, exam)) {
        const l = state.reads[t.id];
        if (!l) continue;
        const i = l.lastIndexOf(stamp);
        if (i >= 0) l.splice(i, 1);
        if (!l.length) delete state.reads[t.id];
      }
    }),
  });
}

function attemptsCard(exam) {
  const atts = L.examAttempts(state, exam.id).slice().reverse();
  const card = h("div", { class: "card" }, h("h2", null, `পরীক্ষার হিসাব (${toBn(atts.length)})`));
  if (!atts.length) {
    card.append(h("p", { class: "small muted" }, "এখনো পরীক্ষা দেওয়া হয়নি। উপরের বাটনে নম্বর দিলেই (১০ সেকেন্ড) এখানে জমা হবে।"));
    return card;
  }
  const pcts = atts.slice().reverse().map((a) => L.attemptResult(a).pct).filter((p) => p != null);
  if (pcts.length > 1) card.append(sparkline(pcts));
  const ul = h("ul", { class: "rows" });
  for (const a of atts) {
    const res = L.attemptResult(a);
    const tagged = (a.wrongTopicIds || []).length;
    ul.append(h("li", { class: "trow", style: "align-items:flex-start" },
      h("div", { class: "grow" },
        h("div", { class: "row wrap" },
          h("strong", null, `${formatMarks(res.score)}${res.outOf ? " / " + formatMarks(res.outOf) : ""}`),
          res.outOf ? null : h("span", { class: "tiny muted" }, "মোট দেওয়া হয়নি"),
          res.pct != null ? h("span", { class: "pill " + (res.pct >= 0.7 ? "green" : res.pct >= 0.5 ? "yellow" : "red") }, pctText(res.pct)) : null,
          h("span", { class: "tiny muted" }, fmtDate(dayKey(a.at)))),
        h("div", { class: "tsub" }, `দেওয়ার সময় ${toBn(a.snap?.read ?? 0)}/${toBn(a.snap?.total ?? L.effTopics(state, exam).length)} টপিক পড়া ছিল`),
        extrasLine(a),
        h("div", { class: "reasons" },
          res.outOf ? null : h("button", { class: "pill yellow", type: "button", style: "border:0;cursor:pointer", on: { click: () => attemptModal(exam, a) } }, "মোট যোগ করুন"),
          res.hasCounts && res.negApplied
            ? h("span", { class: "pill accent" }, `নেগেটিভসহ নেট (সঠিক ${toBn(a.right)}, ভুল ${toBn(a.wrong)})`)
            : h("button", { class: "pill", type: "button", style: "border:0;cursor:pointer", on: { click: () => attemptModal(exam, a) } },
              res.hasCounts ? "নেগেটিভ মার্কিং ছাড়া · যোগ করুন" : "নেগেটিভ মার্কিং যোগ করুন"),
          h("button", { class: "pill" + (tagged ? " red" : ""), type: "button", style: "border:0;cursor:pointer", on: { click: () => tagWrongModal(exam, a) } },
            tagged ? `ভুল টপিক: ${toBn(tagged)}টা` : "ভুল টপিক বাছুন (ঐচ্ছিক)"))),
      h("div", { class: "row" },
        h("button", { class: "btn ghost tiny", type: "button", on: { click: () => attemptModal(exam, a) } }, "সম্পাদনা"),
        h("button", { class: "btn ghost tiny", type: "button", style: "color:var(--red)", on: { click: async () => {
          if (await confirmModal({ title: "এই পরীক্ষার হিসাব মুছবেন?", okLabel: "মুছুন", danger: true })) commit(() => S.deleteAttempt(state, a.id));
        } } }, "মুছুন"))));
  }
  card.append(ul);
  return card;
}

/* ---------- modals: attempt / wrong topics / exam form ---------- */

function attemptModal(exam, existing) {
  return openResultForm(appApi, { exam, attempt: existing || null });
}

/** One quiet line of the optional details (cut-off, rank, time, accuracy) for a result. */
function resultExtras(a) {
  const m = L.resultMeta(a);
  const out = [];
  if (m.cutMargin != null) out.push(`কাট অফ ${formatMarks(a.cutoff)} (${m.cutMargin >= 0 ? "+" : "−"}${formatMarks(Math.abs(m.cutMargin))})`);
  if (a.rank != null) out.push(a.examinees ? `র‍্যাংক ${toBn(a.rank)}/${toBn(a.examinees)} (সেরা ${toBn(Math.max(1, Math.round(m.topPct * 100)))}%)` : `র‍্যাংক ${toBn(a.rank)}`);
  if (a.timeMin) out.push(`সময় ${toBn(a.timeMin)} মিনিট${m.secPerQ ? ` (প্রশ্নপ্রতি ~${toBn(Math.round(m.secPerQ))} সেকেন্ড)` : ""}`);
  if (m.accuracy != null) out.push(`নির্ভুলতা ${pctText(m.accuracy)}`);
  if (a.bySubject) out.push(`বিষয়ভিত্তিক নম্বর: ${toBn(Object.keys(a.bySubject).length)}টা বিষয়`);
  return out;
}
function extrasLine(a) {
  const x = resultExtras(a);
  return x.length ? h("div", { class: "tsub" }, x.join(" · ")) : null;
}

function courseLectures(t) {
  return (t.lectureIds || []).map((id) => state.exams.find((e) => e.id === id)).filter((e) => e && !e.deletedAt);
}

function testTitle(t) {
  if (t.type === "course") {
    const ls = courseLectures(t);
    return t.courseKind === "daily" && ls[0] ? `${L.COURSE_LABEL.daily} · ${ls[0].name}` : `${L.COURSE_LABEL[t.courseKind] || "কোর্সের পরীক্ষা"} · ${toBn(ls.length)}টা লেকচার`;
  }
  if (t.type === "model") return "সাপ্তাহিক মডেল টেস্ট";
  if (t.type === "subject") return `${subjectName(null, t.subject)} · বিষয়ভিত্তিক টেস্ট`;
  return t.name || "অন্য চাকরির পরীক্ষা";
}

function testsView() {
  const wrap = h("div");
  const all = L.allTests(state).slice().reverse();
  const types = [["all", "সব"], ["model", "মডেল টেস্ট"], ["subject", "বিষয়ভিত্তিক"], ["course", "কোর্সের"], ["other", "অন্য চাকরির"]];
  wrap.append(h("div", { class: "chips" }, types.map(([id, label]) => {
    const n = id === "all" ? all.length : all.filter((t) => t.type === id).length;
    return h("button", { class: "chip-btn", type: "button", "aria-pressed": ui.testType === id ? "true" : "false", on: { click: () => { ui.testType = id; render(); } } }, `${label} (${toBn(n)})`);
  })));
  const list = ui.testType === "all" ? all : all.filter((t) => t.type === ui.testType);
  if (!list.length) {
    wrap.append(h("div", { class: "card empty" },
      h("p", null, "এখনো কোনো টেস্টের ফল জমা হয়নি।"),
      h("p", { class: "small" }, "সাপ্তাহিক মডেল টেস্ট, বিষয়ভিত্তিক টেস্ট, কোর্সের পরীক্ষা (কুইজ, সাপ্তাহিক, রিটেন) বা অন্য চাকরির পরীক্ষার ফল “+ ফল” দিয়ে জমা দিন। শুধু প্রাপ্ত নম্বর দিলেই চলবে।")));
    return wrap;
  }
  const ul = h("ul", { class: "rows" });
  for (const t of list) {
    const m = L.resultMeta(t);
    ul.append(h("li", { class: "trow", style: "align-items:flex-start" },
      h("div", { class: "grow" },
        h("div", { class: "tname" }, testTitle(t)),
        h("div", { class: "row wrap" },
          h("strong", null, `${formatMarks(m.score)}${m.outOf ? " / " + formatMarks(m.outOf) : ""}`),
          m.pct != null ? h("span", { class: "pill " + (m.pct >= 0.7 ? "green" : m.pct >= 0.5 ? "yellow" : "red") }, pctText(m.pct)) : h("span", { class: "tiny muted" }, "মোট দেওয়া হয়নি"),
          h("span", { class: "tiny muted" }, fmtDate(dayKey(t.at)))),
        extrasLine(t),
        t.type === "course" && t.courseKind !== "daily" ? h("div", { class: "tsub" }, courseLectures(t).slice(0, 4).map((e) => e.name).join(" · ") + (courseLectures(t).length > 4 ? ` · আরও ${toBn(courseLectures(t).length - 4)}টা` : "")) : null,
        t.type === "course" && t.courseKind !== "written"
          ? h("div", { class: "reasons" }, h("button", { class: "pill" + ((t.wrongTopicIds || []).length ? " red" : ""), type: "button", style: "border:0;cursor:pointer", on: { click: () => tagWrongTestModal(t) } }, (t.wrongTopicIds || []).length ? `ভুল টপিক: ${toBn(t.wrongTopicIds.length)}টা` : "ভুল টপিক বাছুন"))
          : null,
        t.type === "other" ? h("div", { class: "tsub" }, "BCS প্রস্তুতির হিসাবে ধরা হয় না, আলাদা দেখানো হয়") : null,
        m.outOf ? null : h("div", { class: "reasons" }, h("button", { class: "pill yellow", type: "button", style: "border:0;cursor:pointer", on: { click: () => openResultForm(appApi, { test: t }) } }, "মোট যোগ করুন"))),
      h("div", { class: "row" },
        h("button", { class: "btn ghost tiny", type: "button", on: { click: () => openResultForm(appApi, { test: t }) } }, "সম্পাদনা"),
        h("button", { class: "btn ghost tiny", type: "button", style: "color:var(--red)", on: { click: () => {
          let gone = null;
          commit(() => { gone = S.deleteTest(state, t.id); });
          toast("মুছে গেছে", { label: "ফেরান", run: () => commit(() => S.restoreTest(state, gone)) });
        } } }, "মুছুন"))));
  }
  wrap.append(h("div", { class: "card" }, ul));
  return wrap;
}

function tagWrongModal(exam, attempt) {
  const picked = new Set(attempt.wrongTopicIds || []);
  return openModal((close) => h("div", null,
    h("h2", null, "কোন টপিক থেকে ভুল হয়েছে?"),
    h("p", { class: "small muted" }, "ঐচ্ছিক। বাছলে ওই টপিকগুলো আজকের তালিকায় আগে আসবে, আর পড়লে নিজে থেকে সরে যাবে।"),
    h("div", { class: "pick" }, L.effTopics(state, exam).map((t) => {
      const cb = h("input", { type: "checkbox", checked: picked.has(t.id), on: { change: (e) => { if (e.target.checked) picked.add(t.id); else picked.delete(t.id); } } });
      return h("label", null, cb, t.name);
    })),
    h("div", { class: "modal-actions" },
      h("button", { class: "btn", type: "button", on: { click: close } }, "বাতিল"),
      h("button", { class: "btn primary", type: "button", on: { click: () => { commit(() => S.updateAttempt(state, attempt.id, { wrongTopicIds: [...picked] })); close(); } } }, "সংরক্ষণ"))));
}

function tagWrongTestModal(test) {
  const picked = new Set(test.wrongTopicIds || []);
  const groups = courseLectures(test).map((e) => ({ e, topics: L.effTopics(state, e) })).filter((g) => g.topics.length);
  return openModal((close) => h("div", null,
    h("h2", null, "কোন টপিক থেকে ভুল হয়েছে?"),
    h("p", { class: "small muted" }, "ঐচ্ছিক। বাছলে ওই টপিকগুলো আজকের তালিকায় আগে আসবে, আর হিটম্যাপে দুর্বল দেখাবে।"),
    groups.map((g) => h("div", null,
      groups.length > 1 ? h("div", { class: "form-grp" }, g.e.name) : null,
      h("div", { class: "pick" }, g.topics.map((t) => h("label", null,
        h("input", { type: "checkbox", checked: picked.has(t.id), on: { change: (ev) => { if (ev.target.checked) picked.add(t.id); else picked.delete(t.id); } } }), t.name))))),
    h("div", { class: "modal-actions" },
      h("button", { class: "btn", type: "button", on: { click: close } }, "বাতিল"),
      h("button", { class: "btn primary", type: "button", on: { click: () => { commit(() => S.setTestWrong(state, test.id, [...picked])); close(); } } }, "সংরক্ষণ"))));
}

function examFormModal(exam) {
  const routines = activeRoutines();
  if (!routines.length) { toast("আগে একটা রুটিন যোগ করুন"); return; }
  const err = h("div", { class: "err", role: "alert" });
  const text = h("textarea", { class: "input", placeholder: "প্রথম লাইনে পরীক্ষার নাম\nনম্বর: ৫ (ঐচ্ছিক)\nতারপর প্রতি লাইনে একটা টপিক" });
  if (exam) text.value = [exam.name, exam.marksKnown === false ? null : `নম্বর: ${exam.marks}`, ...exam.topics.map((t) => t.name)].filter((x) => x != null).join("\n");
  const preselected = ui.routineId !== "all" && routines.some((r) => r.id === ui.routineId) ? ui.routineId : (exam ? exam.routineId : routines[0].id);
  const rsel = h("select", { class: "input" }, routines.map((r) => h("option", { value: r.id, selected: r.id === preselected }, r.name)));
  const ssel = h("select", { class: "input" });
  const fillSubjects = () => {
    clear(ssel);
    const r = routineById(rsel.value);
    const subs = [...(r.subjects || []), { id: "other", name: "অন্যান্য" }];
    for (const s of subs) ssel.append(h("option", { value: s.id }, s.name));
  };
  fillSubjects();
  rsel.addEventListener("change", fillSubjects);
  return openModal((close) => h("form", { on: { submit: (ev) => {
    ev.preventDefault();
    const parsed = L.parseExamText(text.value);
    if (parsed.error) { err.textContent = parsed.error; return; }
    if (exam) {
      commit(() => S.editExam(state, exam.id, parsed));
      toast("সংরক্ষণ হলো");
    } else {
      let created;
      commit(() => { created = S.addExam(state, rsel.value, parsed, ssel.value); });
      toast(`"${created.name}" যোগ হলো (${toBn(created.topics.length)}টা টপিক)`);
    }
    close();
  } } },
    h("h2", null, exam ? "পরীক্ষা সম্পাদনা" : "নতুন পরীক্ষা"),
    h("p", { class: "small muted" }, exam
      ? "টপিকের নাম হুবহু একই থাকলে তার পড়ার হিসাব থেকে যাবে। নাম বদলালে ওই টপিক নতুন হিসেবে ধরা হবে।"
      : "পেস্ট করুন: প্রথম লাইন নাম, ঐচ্ছিক “নম্বর: ৫” লাইন, বাকি প্রতি লাইনে একটা টপিক।"),
    exam ? null : h("div", { class: "inline" }, h("label", { class: "field" }, "রুটিন", rsel), h("label", { class: "field" }, "বিষয়", ssel)),
    h("label", { class: "field" }, "নাম, নম্বর ও টপিক", text), err,
    h("div", { class: "modal-actions" },
      h("button", { class: "btn", type: "button", on: { click: close } }, "বাতিল"),
      h("button", { class: "btn primary", type: "submit" }, "সংরক্ষণ"))));
}

/* ======================= ANALYSIS ======================= */

const ANA_TABS = [["overview", "এক নজরে"], ["read", "পড়া"], ["exam", "পরীক্ষা"]];

/** Four headline numbers: where am I, in colour first. */
function heroStrip(rs) {
  const est = L.prelimEstimate(state);
  const paces = rs.filter((r) => r.follow !== false).map((r) => L.paceInfo(state, r));
  const doneU = paces.reduce((a, p) => a + p.doneUnits, 0), totU = paces.reduce((a, p) => a + p.totalUnits, 0);
  const frac = totU ? doneU / totU : 0;
  const behind = paces.filter((p) => p.status === "behind" || p.status === "overdue").length;
  const heat = SYLLABUS ? H.heatTree(state, SYLLABUS, BLUEPRINT).coverage : null;
  const exams = L.liveAttempts(state).length + (state.tests || []).length;
  const tile = (cls, big, label, sub, extra) => h("div", { class: "kpi " + cls }, extra || null,
    h("div", { class: "kpi-main" }, h("div", { class: "kpi-big" }, big), h("div", { class: "kpi-label" }, label), sub ? h("div", { class: "tiny muted" }, sub) : null));
  const estTile = est
    ? tile(est.confidence === "high" ? "green" : est.confidence === "medium" ? "yellow" : "red", `${toBn(Math.round(est.low))}–${toBn(Math.round(est.high))}`, "প্রিলিতে সম্ভাব্য নম্বর", "২০০-র মধ্যে")
    : tile("none", "—", "প্রিলিতে সম্ভাব্য নম্বর", "একটা মডেল টেস্ট দিন");
  const progTile = tile(behind ? "yellow" : "green", pctText(frac), "রুটিনের অগ্রগতি", behind ? `${toBn(behind)}টা রুটিন পিছিয়ে` : "গতি ঠিক আছে", ring(frac, 44, "অগ্রগতি"));
  const readTile = heat ? tile(heat.started ? "none" : "red", `${toBn(heat.started)}/${toBn(heat.total)}`, "সিলেবাসের অংশে পড়া শুরু", heat.planned < heat.total ? `${toBn(heat.total - heat.planned)}টা অংশ কোনো রুটিনে নেই` : "সব অংশ কোনো না কোনো রুটিনে আছে") : null;
  const examTile = tile("none", toBn(exams), "পরীক্ষার ফল জমা", exams ? "রুটিন, মডেল, কোর্স সব মিলিয়ে" : "এখনো কোনোটা নেই");
  return h("div", { class: "kpis" }, estTile, progTile, readTile, examTile);
}

/** One card holding several per-routine cards, each folded: keeps the page short, nothing is removed. */
function foldCard(title, items) {
  const card = h("div", { class: "card" }, h("h2", null, title));
  items.forEach(([name, inner], i) => card.append(h("details", { class: "fold", open: i === 0 },
    h("summary", null, name), h("div", { class: "fold-in" }, inner))));
  return card;
}

function analysisScreen() {
  const wrap = h("div");
  wrap.append(pageHead("বিশ্লেষণ"));
  const chips = routineChips();
  if (chips) wrap.append(chips);
  const rs = selectedRoutines();
  if (!rs.length) { wrap.append(noRoutineCard()); return wrap; }

  wrap.append(heroStrip(rs));
  wrap.append(h("div", { class: "chips ana-tabs", role: "tablist", "aria-label": "বিশ্লেষণের অংশ" },
    ANA_TABS.map(([id, label]) => h("button", { class: "chip-btn", type: "button", role: "tab", "aria-selected": ui.ana === id ? "true" : "false", "aria-pressed": ui.ana === id ? "true" : "false",
      on: { click: () => { ui.ana = id; render(); } } }, label))));

  const grid = h("div", { class: "masonry" });
  // one card failing must not blank the whole page
  const add = (c) => { if (c) grid.append(c); };
  const safe = (title, fn) => { try { return fn(); } catch (e) { console.error(title, e); return h("div", { class: "card" }, h("h2", null, title), h("p", { class: "small muted" }, "এই অংশ এখন দেখানো যাচ্ছে না। ডেটা ঠিক আছে, পেইজ রিফ্রেশ করে দেখুন।")); } };
  if (ui.ana === "overview") {
    const left = h("div", { class: "col-stack" });
    for (const [t, f] of [["সম্ভাব্য নম্বর", () => D.estimateCard(state)], ["প্রতিযোগিতা", () => D.competitionCard(state)]]) { const c = safe(t, f); if (c) left.append(c); }
    add(left);
    add(safe("অন্তর্দৃষ্টি", () => D.insightsCard(state)));
    if (SYLLABUS) { const hm = safe("সিলেবাসের হিটম্যাপ", () => D.heatmapCard(state, SYLLABUS, ui.heat, render)); hm.classList.add("wide"); add(hm); }
  } else if (ui.ana === "read") {
    for (const r of rs) add(safe("প্রস্তুতি", () => readinessCard(r, rs.length > 1)));
    if (rs.length > 1) add(safe("গতি", () => foldCard("গতি: রুটিন অনুযায়ী", rs.map((r) => [r.name, D.paceCard(state, r)]))));
    else add(safe("গতি", () => D.paceCard(state, rs[0])));
    add(safe("ফানেল", () => D.funnelCard(state, rs)));
    add(safe("কার্যকলাপ", () => D.activityCard(state, rs)));
    add(safe("পড়ার সময়", () => studyTimeCard(state)));
    if (activeRoutines().length > 1) add(safe("রুটিনের তুলনা", () => compareCard(activeRoutines())));
    if (rs.length > 1) add(safe("বিষয় অনুযায়ী", () => foldCard("বিষয় অনুযায়ী: রুটিন অনুযায়ী", rs.map((r) => [r.name, subjectCard(r, true)]))));
    else add(safe("বিষয় অনুযায়ী", () => subjectCard(rs[0], false)));
    add(safe("তালিকা", () => listsCard(rs)));
  } else {
    add(safe("সব ফলের হিসাব", () => D.sourcesCard(state)));
    add(safe("মডেল টেস্টের ধারা", () => D.modelTrendCard(state)));
    add(safe("বিষয়ের মানচিত্র", () => D.subjectMapCard(state)));
    add(safe("মনোযোগের তালিকা", () => attentionCard(rs)));
    add(safe("হারানো নম্বর", () => D.lossCard(state)));
    add(safe("অন্যান্য", () => D.otherCard(state)));
  }
  wrap.append(grid);
  return wrap;
}

function attentionCard(rs) {
  const multi = rs.length > 1;
  const rows = rs.flatMap((r) => L.attentionList(state, r).map((x) => ({ ...x, routine: r })));
  rows.sort((a, b) => b.urgency - a.urgency);
  const card = h("div", { class: "card" },
    h("div", { class: "spread" }, h("h2", { style: "margin:0" }, "আগে কোন পরীক্ষায় মনোযোগ দিন"),
      h("button", { class: "btn ghost", type: "button", on: { click: verdictModal } }, "কীভাবে ঠিক হয়")));
  if (!rows.length) {
    card.append(h("p", { class: "small muted", style: "margin-top:8px" }, "পরীক্ষা দিলে এখানে পরীক্ষাভিত্তিক রায় আসবে। স্কোর, কতবার পরীক্ষা দিয়েছেন আর টপিক কতবার পড়া, তিনটা মিলিয়ে।"));
    return card;
  }
  const ul = h("ul", { class: "rows", style: "margin-top:6px" });
  for (const x of rows.slice(0, 6)) {
    const info = L.VERDICT_INFO[x.v.kind];
    ul.append(h("li", { class: "trow" },
      h("div", { class: "grow" },
        h("div", { class: "tname" }, x.exam.name, L.marksText(x.exam) ? h("span", { class: "muted small" }, ` · ${L.marksText(x.exam)}`) : null),
        h("div", { class: "tsub" }, `${subjectName(x.routine, x.exam.subject)}${multi ? " · " + x.routine.name : ""} · স্কোর ${pctText(x.v.recent)} · পড়া ${pctText(x.v.depth)}`),
        h("div", { class: "reasons" }, h("span", { class: "pill " + info.tone }, info.label + (x.v.tentative ? " · ১ বারের ফল" : "")))),
      h("button", { class: "btn", type: "button", on: { click: () => go("exam/" + encodeURIComponent(x.exam.id)) } }, "খুলুন")));
  }
  card.append(ul);
  if (rows.length > 6) card.append(h("p", { class: "tiny muted" }, `আরও ${toBn(rows.length - 6)}টা পরীক্ষা তালিকার বাইরে আছে।`));
  return card;
}

function verdictModal() {
  const T = L.verdictThresholds(state);
  const hi = toBn(Math.round(T.good * 100)), lo = toBn(Math.round(T.weak * 100)), rd = toBn(Math.round(T.read * 100));
  const row = (k, text) => h("tr", null, h("td", null, h("span", { class: "pill " + L.VERDICT_INFO[k].tone }, L.VERDICT_INFO[k].label)), h("td", { style: "text-align:left" }, text));
  return openModal((close) => h("div", null,
    h("h2", null, "পরীক্ষার রায় কীভাবে ঠিক হয়"),
    h("p", { class: "small muted" }, `তিনটা জিনিস মেলানো হয়: কতবার পরীক্ষা দিয়েছেন, শেষ ৩ বারের গড় স্কোর (নেগেটিভসহ নেট থাকলে সেটাই), আর টপিক কতটা পড়া (লক্ষ্যের তুলনায় ${rd}%+ হলে “পড়া বেশি”)।`),
    h("table", { class: "cmp", style: "margin-top:10px" }, h("tbody", null,
      row("good", `স্কোর ${hi}%+ এবং পড়া বেশি`),
      row("hollow", `স্কোর ${hi}%+ কিন্তু পড়া কম`),
      row("method", `স্কোর ${lo}%-এর নিচে কিন্তু পড়া বেশি`),
      row("weak", `স্কোর ${lo}%-এর নিচে এবং পড়া কম`),
      row("mid", `স্কোর ${lo}% থেকে ${hi}%`))),
    h("ul", { class: "small muted", style: "padding-left:18px;margin-top:10px" },
      h("li", null, "মাত্র ১ বারের ফলে রায়ের পাশে “১ বারের ফল” লেখা থাকে, কারণ সেটা নিশ্চিত নয়।"),
      h("li", null, "টপিকের আলাদা স্কোর নেই। তাই টপিকে “নিশ্চিত দুর্বল” শুধু আপনি ভুল ট্যাগ করলে, আর “সম্ভাব্য দুর্বল” হলো কম পড়া টপিক যার পরীক্ষা দুর্বল বা ফাঁপা-ভালো।"),
      h("li", null, "সীমাগুলো সেটিংস থেকে বদলানো যায়।")),
    h("div", { class: "modal-actions" }, h("button", { class: "btn primary", type: "button", on: { click: close } }, "বুঝেছি"))));
}

function readinessCard(r, named) {
  const rd = L.routineReadiness(state, r);
  const pace = L.paceInfo(state, r);
  const card = h("div", { class: "card" });
  card.append(h("div", { class: "spread" },
    h("div", null,
      h("div", { class: "small muted" }, named ? `${r.name}-এ প্রস্তুতি` : "প্রস্তুতির স্তর"),
      h("div", { class: "big" }, pctText(rd.value))),
    paceChip(pace, r)));
  card.append(h("div", { class: "bar", style: "margin:10px 0 8px" }, h("i", { class: "a", style: `width:${rd.value * 100}%` })));
  const exs = L.routineExams(state, r.id);
  const known = exs.length && exs.every((e) => e.marksKnown !== false);
  card.append(h("div", { class: "small" }, known
    ? `আনুমানিক ${formatMarks(rd.coveredMarks)} / ${formatMarks(rd.totalMarks)} নম্বরের টপিক কভার হয়েছে`
    : `${toBn(Math.round(rd.coveredMarks * 10) / 10)} / ${toBn(exs.length)} পরীক্ষার টপিক কভার হয়েছে (সমতুল্য)`));
  if (rd.approx) card.append(h("div", { class: "tiny muted", style: "margin-top:4px" }, "এটা আনুমানিক। এখনো বেশি পরীক্ষার স্কোর জমা হয়নি, তাই শুধু পড়ার হিসাবে বের করা।"));
  card.append(h("div", { class: "tiny muted", style: "margin-top:4px" }, `এটা শুধু “${r.name}” রুটিনের হিসাব, পুরো প্রিলির প্রস্তুতি নয়।`));
  card.append(h("button", { class: "btn ghost", type: "button", on: { click: () => readinessModal(r, rd) } }, "হিসাব কীভাবে হলো"));
  return card;
}

function readinessModal(r, rd) {
  const W = L.READINESS_WEIGHTS;
  const exams = L.routineExams(state, r.id);
  let depth = 0, marks = 0, perfMarks = 0, perfSum = 0;
  for (const e of exams) {
    const x = L.examReadiness(state, e, r.targetReads);
    depth += e.marks * x.depth; marks += e.marks;
    if (x.hasPerf) { perfMarks += e.marks; perfSum += e.marks * x.perf; }
  }
  return openModal((close) => h("div", null,
    h("h2", null, "প্রস্তুতির স্তর কীভাবে হিসাব হয়"),
    h("p", { class: "small muted" }, "প্রতিটা পরীক্ষার কভার নম্বর দিয়ে ওজন করা হয়, তাই বেশি নম্বরের পরীক্ষা বেশি প্রভাব ফেলে।"),
    h("div", { class: "kv", style: "margin-top:10px" },
      h("span", null, `কভারেজ (ওজন ${toBn(W.coverage * 100)}%)`), h("span", null, pctText(rd.coverage)),
      h("span", null, `গভীরতা (ওজন ${toBn(W.depth * 100)}%)`), h("span", null, pctText(marks ? depth / marks : 0)),
      h("span", null, `সাম্প্রতিক স্কোর (ওজন ${toBn(W.perf * 100)}%)`), h("span", null, perfMarks ? pctText(perfSum / perfMarks) : "ডাটা নেই"),
      h("span", null, "স্কোর আছে এমন পরীক্ষার নম্বর"), h("span", null, `${formatMarks(perfMarks)} / ${formatMarks(marks)}`)),
    h("ul", { class: "small muted", style: "padding-left:18px;margin-top:10px" },
      h("li", null, "কভারেজ: কত টপিক অন্তত একবার পড়া।"),
      h("li", null, `গভীরতা: লক্ষ্য (${toBn(r.targetReads)} বার) এর তুলনায় কতটা পড়া হয়েছে।`),
      h("li", null, "স্কোর: প্রতি পরীক্ষার শেষ ৩টা স্কোরের গড়। কোনো পরীক্ষার স্কোর না থাকলে ওই পরীক্ষায় শুধু পড়ার হিসাব ধরা হয়।")),
    h("div", { class: "modal-actions" }, h("button", { class: "btn primary", type: "button", on: { click: close } }, "বুঝেছি"))));
}

function compareCard(rs) {
  const rows = rs.map((r) => ({ r, rd: L.routineReadiness(state, r), pace: L.paceInfo(state, r), subj: L.subjectSummary(state, r) }));
  const avgScore = (r) => {
    const v = L.routineExams(state, r.id).map((e) => {
      const a = L.latestAttempt(state, e.id);
      return a ? L.attemptResult(a).pct : null;
    }).filter((x) => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  // one block per routine: works with any number of routines and any screen width
  const stat = (label, val) => h("div", { class: "cmp-stat" }, h("span", { class: "tiny muted" }, label), h("b", null, val));
  const list = h("div", { class: "cmp-list" }, rows.map((x) => h("div", { class: "cmp-item" },
    h("div", { class: "cmp-name" }, x.r.name),
    h("div", { class: "cmp-stats" },
      stat("কভারেজ", pctText(x.rd.coverage)), stat("প্রস্তুতি", pctText(x.rd.value)), stat("গড় স্কোর", pctText(avgScore(x.r))),
      h("div", { class: "cmp-stat" }, h("span", { class: "tiny muted" }, "অগ্রগতি"), paceChip(x.pace, x.r))))));
  return h("div", { class: "card" }, h("h2", null, "রুটিনের তুলনা"),
    h("p", { class: "small muted" }, "একই টপিক দুই রুটিনে থাকলে প্রতিটা আলাদা গোনা হয়।"), list);
}

function subjectCard(r, named) {
  const rows = L.subjectSummary(state, r);
  const card = h("div", { class: "card" }, h("h2", null, `বিষয় অনুযায়ী${named ? " · " + r.name : ""}`));
  if (!rows.length) { card.append(h("p", { class: "muted small" }, "কোনো পরীক্ষা নেই।")); return card; }
  rows.sort((a, b) => a.coverage - b.coverage);
  for (const x of rows) {
    card.append(h("div", { style: "margin:10px 0" },
      h("div", { class: "spread small" },
        h("span", null, subjectName(r, x.subject)),
        h("span", { class: "muted" }, `${toBn(x.read1)}/${toBn(x.topics)} · স্কোর ${pctText(x.avgPct)}`)),
      h("div", { class: "bar thin", style: "margin-top:4px" }, h("i", { class: "a", style: `width:${x.coverage * 100}%` }))));
  }
  card.append(h("p", { class: "tiny muted" }, "সবচেয়ে পিছিয়ে থাকা বিষয় ওপরে।"));
  return card;
}

function listsCard(rs) {
  const rows = { unread: [], partial: [], taken: [], wrong: [] };
  const multi = rs.length > 1;
  for (const r of rs) {
    const ranked = L.rankedTopics(state, r);
    const tbuIds = new Set(L.takenButUnread(state, r).map((x) => x.topic.id));
    for (const x of ranked) {
      const item = { ...x, routine: r };
      if (x.count === 0) rows.unread.push(item);
      else if (x.count < r.targetReads) rows.partial.push(item);
      if (tbuIds.has(x.topic.id)) rows.taken.push(item);
      if (x.wrongFlag) rows.wrong.push(item);
    }
  }
  const tabs = [["unread", "অপঠিত"], ["partial", "কম পড়া"], ["taken", "দেওয়া, তবু অপঠিত"], ["wrong", "ভুল ধরা"]];
  const card = h("div", { class: "card" }, h("h2", null, "টপিকের তালিকা"));
  card.append(h("div", { class: "chips", style: "padding-top:0" }, tabs.map(([id, label]) =>
    h("button", { class: "chip-btn", type: "button", "aria-pressed": ui.list === id ? "true" : "false", on: { click: () => { ui.list = id; render(); } } },
      `${label} (${toBn(rows[id].length)})`))));
  const list = rows[ui.list];
  const cap = ui.more["list-" + ui.list] ? 400 : 40;
  if (!list.length) card.append(h("div", { class: "empty small" }, "এই তালিকা এখন ফাঁকা।"));
  const ul = h("ul", { class: "rows list-scroll" });
  for (const x of list.slice(0, cap)) {
    ul.append(h("li", { class: "trow" },
      h("div", { class: "cnt " + x.status }, toBn(x.count)),
      h("div", { class: "grow" },
        h("div", { class: "tname" }, x.topic.name),
        h("div", { class: "tsub" }, `${x.exam.name} · ${subjectName(x.routine, x.exam.subject)}${multi ? " · " + x.routine.name : ""}`)),
      h("button", { class: "plus", type: "button", "aria-label": "পড়লাম", on: { click: () => commit(() => S.markRead(state, x.topic.id)) } }, "+১")));
  }
  card.append(ul);
  if (list.length > cap) card.append(h("button", { class: "btn ghost", type: "button", on: { click: () => { ui.more["list-" + ui.list] = true; render(); } } }, `আরও ${toBn(list.length - cap)}টা দেখুন`));
  return card;
}

/* ======================= SETTINGS ======================= */

function settingsScreen() {
  const wrap = h("div", { class: "set" });
  wrap.append(pageHead("সেটিংস"));
  const cols = h("div", { class: "set-cols" });
  const left = h("div", { class: "set-col" }), right = h("div", { class: "set-col" });
  cols.append(left, right);
  wrap.append(cols);

  left.append(sect("প্রোফাইল"), profileCard());

  // ---- routines: one compact row each, the edit form opens inside the row
  const rc = h("section", { class: "card set-card" },
    h("div", { class: "spread" },
      h("div", null, cardHead("today", "আমার রুটিন", state.routines.length ? "ট্যাপ করে বদলান" : "এখনো কোনো রুটিন নেই")),
      h("button", { class: "btn primary", type: "button", on: { click: () => addRoutineModal() } }, "+ যোগ করুন")),
    h("div", { class: "rlist" }, state.routines.map((r) => routineRow(r))));
  left.append(rc);

  // ---- look
  left.append(sect("অ্যাপ"), h("section", { class: "card set-card" },
    cardHead("sun", "চেহারা"),
    seg([["auto", h("span", { class: "seg-i" }, icon("auto", 16), "স্বয়ংক্রিয়")], ["light", h("span", { class: "seg-i" }, icon("sun", 16), "দিন")], ["dark", h("span", { class: "seg-i" }, icon("moon", 16), "রাত")]], getTheme(), (id) => { setTheme(id); render(); }, "থিম"),
    h("p", { class: "tiny muted", style: "margin-top:8px" }, "স্বয়ংক্রিয়: ফোনের সেটিং অনুযায়ী")));

  left.append(notifPrefsCard());

  // ---- rules
  right.append(sect("পড়ার নিয়ম"), rulesCard());

  // ---- data (account, sync and backup now live in the profile card)
  const trash = trashCard(); if (trash) right.append(trash);
  right.append(aboutCard());
  return wrap;
}

/** Settings helpers: group label, and a card heading with a tinted icon. */
const sect = (t) => h("h3", { class: "set-sect" }, t);
const cardHead = (ic, title, sub) => h("div", { class: "card-head" }, h("span", { class: "ch-ic", "aria-hidden": "true" }, icon(ic, 18)), h("div", null, h("h2", null, title), sub ? h("p", { class: "tiny muted" }, sub) : null));

function profileCard() {
  const st = state.settings;
  const g = Cloud.status().name || "";
  const name = h("input", { class: "input", value: st.name || "", maxLength: 40, placeholder: g ? `যেমন ${g.split(/\s+/)[0]}` : "আপনার নাম", "aria-label": "আপনার নাম" });
  const goal = h("input", { class: "input", value: st.goalText || "", maxLength: 80, placeholder: "যেমন: ৪৭তম বিসিএস (প্রিলি)", "aria-label": "লক্ষ্য" });
  const shown = N.personName(state, g);
  const save = () => { commit(() => { st.name = name.value.trim().slice(0, 40); st.goalText = goal.value.trim().slice(0, 80); }); };
  const avatar = h("div", { class: "avatar", "aria-hidden": "true" }, (shown || "স").slice(0, 1));
  return h("section", { class: "card set-card profile" },
    h("div", { class: "prof-head" }, avatar, h("div", { class: "prof-who" }, h("b", null, shown || "আপনার নাম"), h("span", { class: "small muted" }, st.goalText || "লক্ষ্য যোগ করুন"))),
    h("div", { class: "inline", style: "margin-top:12px" }, h("label", { class: "field" }, "নাম", name), h("label", { class: "field" }, "লক্ষ্য", goal)),
    h("div", { class: "row", style: "margin-top:10px" }, h("button", { class: "btn primary", type: "button", on: { click: () => { save(); toast("সংরক্ষিত"); } } }, "সংরক্ষণ")),
    h("div", { class: "acct-h" }, icon("cloud", 16), "অ্যাকাউন্ট ও সিঙ্ক"), cloudCard(),
    backupCard());
}

function notifPrefsCard() {
  const off = new Set(state.settings.notifOff || []);
  const row = (kind, hint) => {
    const cb = h("input", { type: "checkbox", checked: !off.has(kind), on: { change: () => commit(() => {
      const s = new Set(state.settings.notifOff || []); cb.checked ? s.delete(kind) : s.add(kind); state.settings.notifOff = [...s];
    }) } });
    return h("label", { class: "check-row nrow" }, cb, h("span", null, h("b", null, N.KINDS[kind]), h("span", { class: "tiny muted", style: "display:block" }, hint)));
  };
  return h("section", { class: "card set-card" }, cardHead("bell", "বার্তা", "ঘণ্টা আইকনে আসে, দিনে ৩টার বেশি নয়"),
    row("usage", "দিনে ৩০ মিনিট, ১ ঘণ্টা আর ২ ঘণ্টা ব্যবহার হলে"),
    row("tasks", "আজ বা দেরি হয়ে যাওয়া কাজ থাকলে"),
    row("countdown", "৩০, ১৪, ৭, ৩, ১ দিন বাকি থাকলে"),
    row("study", "পিছিয়ে পড়লে, আজ না পড়লে, টানা দিনের মাইলফলকে"),
    row("backup", "৭ দিনের বেশি ব্যাকআপ না নিলে"),
    h("p", { class: "tiny muted", style: "margin-top:10px" }, `আজ এই ডিভাইসে প্রায় ${toBn(N.usageToday(localStorage, now()))} মিনিট`));
}

function rulesCard() {
  const st = state.settings;
  const weak = h("input", { class: "input", type: "number", min: "1", max: "100", value: st.weakPct });
  const rev = h("input", { class: "input", type: "number", min: "1", max: "60", value: st.revisionDays });
  const good = h("input", { class: "input", type: "number", min: "2", max: "100", value: st.goodPct ?? 70 });
  const readHigh = h("input", { class: "input", type: "number", min: "1", max: "100", value: st.readHighPct ?? 80 });
  const heatT = h("input", { class: "input", type: "number", min: "1", max: "10", value: st.heatTarget ?? 2 });
  const target = h("input", { class: "input", type: "number", min: "1", max: "200", inputMode: "numeric", placeholder: "যেমন ১৪০", value: st.targetScore ?? "" });
  return h("section", { class: "card set-card" },
    h("details", { class: "set-more" },
      h("summary", null, h("span", { class: "ch-ic", "aria-hidden": "true" }, icon("analysis", 18)), h("span", { class: "grow" }, h("strong", null, "মূল্যায়নের নিয়ম"), h("span", { class: "small muted", style: "display:block" }, "স্কোর, রিভিশন, লক্ষ্য নম্বর"))),
      h("div", { class: "set-form" },
        h("div", { class: "form-grp" }, "স্কোর"),
        h("div", { class: "inline" },
          h("label", { class: "field" }, "কত শতাংশের নিচে কম", weak),
          h("label", { class: "field" }, "কত শতাংশ হলে ভালো", good)),
        h("div", { class: "form-grp" }, "পড়া ও রিভিশন"),
        h("div", { class: "inline" },
          h("label", { class: "field" }, "কত দিন পরে রিভিশন", rev),
          h("label", { class: "field" }, "কত শতাংশে “পড়া বেশি”", readHigh)),
        h("label", { class: "field" }, "হিটম্যাপে কতবার পড়লে “ভালো পড়া”", heatT),
        h("div", { class: "form-grp" }, "লক্ষ্য"),
        h("label", { class: "field" }, "প্রিলিতে লক্ষ্য নম্বর (২০০-র মধ্যে, ঐচ্ছিক)", target),
        h("div", { class: "modal-actions" }, h("button", { class: "btn primary", type: "button", on: { click: () => {
          commit(() => {
            st.weakPct = Math.min(100, Math.max(1, Number(weak.value) || 50));
            st.revisionDays = Math.min(60, Math.max(1, Number(rev.value) || 7));
            st.heatTarget = Math.min(10, Math.max(1, Math.round(Number(heatT.value)) || 2));
            st.goodPct = Math.min(100, Math.max(st.weakPct + 1, Number(good.value) || 70));
            st.readHighPct = Math.min(100, Math.max(1, Number(readHigh.value) || 80));
            st.targetScore = target.value === "" ? null : Math.min(200, Math.max(1, Number(target.value) || 0)) || null;
            state.today = {};
          });
          toast("সংরক্ষণ হলো");
        } } }, "সংরক্ষণ")))));
}

function routineRow(r) {
  const pace = L.paceInfo(state, r);
  const status = r.archived ? ["আর্কাইভ", ""] : r.follow === false ? ["অনুসরণ বন্ধ", ""] : pace.overdue ? ["সময় পেরিয়েছে", "red"] : ["চলছে", "green"];
  const key = "rr:" + r.id;
  const d = h("details", { class: "rrow", open: !!ui.open[key] },
    h("summary", null,
      h("span", { class: "rr-main" },
        h("span", { class: "rr-name" }, r.name),
        h("span", { class: "rr-meta" }, `${toBn(pace.exams)}টা পরীক্ষা · ${toBn(pace.topics)}টা টপিক · ${toBn(r.days)} দিন`)),
      h("span", { class: "pill " + status[1] }, status[0]),
      h("span", { class: "rr-chev", "aria-hidden": "true" }, "›")),
    h("div", { class: "set-form" }, routineEditor(r)));
  d.addEventListener("toggle", () => { ui.open[key] = d.open; });
  return d;
}

function routineEditor(r) {
  const prog = L.routineProgress(state, r);
  const name = h("input", { class: "input", value: r.name });
  const days = h("input", { class: "input", type: "number", min: "1", max: "1000", inputMode: "numeric", value: r.days });
  const start = h("input", { class: "input", type: "date", value: r.startDate });
  const target = h("select", { class: "input" }, [1, 2, 3, 4, 5].map((n) => h("option", { value: n, selected: n === r.targetReads }, `${toBn(n)} বার`)));
  const planBy = h("select", { class: "input" },
    h("option", { value: "exam", selected: r.planBy !== "smart" }, "পরীক্ষা ধরে (একটা একটা করে পরীক্ষার সব টপিক)"),
    h("option", { value: "smart", selected: r.planBy === "smart" }, "স্মার্ট (দুর্বল ও ভুল টপিক আগে, মিশিয়ে)"));
  const followBox = h("input", { type: "checkbox", checked: r.follow !== false });
  const endNote = h("div", { class: "tiny muted", style: "margin-top:4px" });
  const upd = () => {
    const n = Math.max(1, Number(days.value) || 1);
    const total = prog.totalUnits - prog.doneUnits;
    endNote.textContent = start.value ? `শেষ হবে ${fmtDate(L.addDays(start.value, n - 1))} · দিনে প্রায় ${toBn(Math.ceil(total / n))}টা পড়া` : "";
  };
  days.addEventListener("input", upd); start.addEventListener("input", upd); upd();
  return h("div", null,
    h("label", { class: "field" }, "নাম", name),
    h("div", { class: "form-grp" }, "সময়"),
    h("div", { class: "inline" },
      h("label", { class: "field" }, "কত দিনে শেষ করবেন", days),
      h("label", { class: "field" }, "শুরুর তারিখ", start)),
    h("div", { class: "row wrap", style: "margin:-2px 0 4px" }, [30, 50, 80, 100, 150, 200].map((n) =>
      h("button", { class: "btn small", type: "button", on: { click: () => { days.value = n; upd(); } } }, `${toBn(n)} দিন`))),
    endNote,
    h("div", { class: "form-grp" }, "পড়ার লক্ষ্য"),
    h("label", { class: "field" }, "প্রতিটা টপিক কতবার পড়লে “ভালো”", target),
    h("label", { class: "field" }, "আজকের তালিকা কীভাবে সাজবে", planBy),
    h("label", { class: "check-row" }, followBox, "এই রুটিন অনুসরণ করছি"),
    h("p", { class: "tiny muted" }, "বন্ধ করলে আজকের তালিকা ও “পিছিয়ে” মনে করানো আসবে না। পড়া ও বিশ্লেষণ আগের মতোই চলবে।"),
    h("div", { class: "row wrap", style: "margin-top:14px" },
      h("button", { class: "btn primary", type: "button", on: { click: () => {
        if (!start.value) { toast("শুরুর তারিখ দিন"); return; }
        commit(() => S.updateRoutine(state, r.id, { name: name.value, days: Number(days.value), startDate: start.value, targetReads: Number(target.value), planBy: planBy.value, follow: followBox.checked }));
        toast("সংরক্ষণ হলো");
      } } }, "সংরক্ষণ"),
      h("button", { class: "btn", type: "button", on: { click: () => commit(() => S.updateRoutine(state, r.id, { archived: !r.archived })) } }, r.archived ? "সক্রিয় করুন" : "আর্কাইভ"),
      h("button", { class: "btn", type: "button", on: { click: async () => {
        if (await confirmModal({ title: "নতুন রাউন্ডের কপি বানাবেন?", text: "একই পরীক্ষা ও টপিক থাকবে, কিন্তু পড়া ও স্কোর শূন্য থেকে শুরু হবে। এটার ডাটা অক্ষত থাকবে।", okLabel: "কপি করুন" })) {
          commit(() => S.duplicateRoutine(state, r.id));
          toast("কপি তৈরি হয়েছে");
        }
      } } }, "কপি (নতুন রাউন্ড)")),
    h("div", { class: "danger-zone" },
      h("button", { class: "btn danger ghost", type: "button", on: { click: async () => {
        if (await confirmModal({ title: `“${r.name}” মুছবেন?`, text: "এর সব পরীক্ষা, পড়া ও স্কোর চিরতরে চলে যাবে। আগে ব্যাকআপ নিয়ে রাখুন।", okLabel: "মুছুন", danger: true })) {
          commit(() => S.deleteRoutine(state, r.id));
        }
      } } }, "এই রুটিন মুছুন")));
}

/** Add a routine: ready-made ones first, then blank, then a file. */
function addRoutineModal() {
  const todo = PACKS.filter((p) => !state.routines.some((r) => r.packId === p.id || (p.aliases || []).includes(r.packId)));
  return openModal((close) => {
    const name = h("input", { class: "input", placeholder: "যেমন: ১০ দিনের ক্র্যাশ কোর্স" });
    const days = h("input", { class: "input", type: "number", min: "1", inputMode: "numeric", value: "30" });
    const file = h("input", { type: "file", accept: "application/json,.json", style: "display:none", on: { change: async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (f) await restoreFromFile(f);
  } } });
    return h("div", null,
      h("h2", null, "নতুন রুটিন"),
      h("div", { class: "form-grp" }, "তৈরি রুটিন"),
      todo.length
        ? h("div", { class: "packs" }, todo.map((p) => h("div", { class: "pack" },
          h("div", { class: "pack-t" }, p.label),
          h("button", { class: "btn primary", type: "button", on: { click: async (ev) => {
            ev.target.disabled = true;
            try {
              const pack = await (await fetch(p.url, { cache: "no-cache" })).json();
              const res = S.addPack(state, pack);
              if (res.error) { toast(res.error); ev.target.disabled = false; return; }
              ui.routineId = res.routine.id;
              close(); persist(); render(); toast(`“${res.routine.name}” যোগ হলো। আগের রুটিনের ডাটা যেমন ছিল তেমনই আছে।`);
            } catch { toast("রুটিন লোড করা যায়নি, ইন্টারনেট দেখুন"); ev.target.disabled = false; }
          } } }, "যোগ করুন"))))
        : h("p", { class: "small muted" }, "অ্যাপের সব তৈরি রুটিন আপনার যোগ করা আছে।"),
      h("div", { class: "form-grp" }, "নিজে বানান"),
      h("div", { class: "inline" }, h("label", { class: "field" }, "নাম", name), h("label", { class: "field" }, "কত দিন", days)),
      h("div", { class: "row wrap", style: "margin-top:10px" },
        h("button", { class: "btn", type: "button", on: { click: () => {
          if (!name.value.trim()) { toast("রুটিনের নাম দিন"); return; }
          let r;
          commit(() => { r = S.addRoutine(state, { name: name.value, days: Number(days.value), targetReads: 2 }); });
          ui.routineId = r.id; close();
          toast("রুটিন তৈরি হয়েছে। এবার “পরীক্ষা” ট্যাব থেকে পরীক্ষা যোগ করুন।");
        } } }, "ফাঁকা রুটিন বানান"),
        h("button", { class: "btn", type: "button", on: { click: () => file.click() } }, "ফাইল (JSON) থেকে"), file),
      h("div", { class: "modal-actions" }, h("button", { class: "btn", type: "button", on: { click: close } }, "বন্ধ করুন")));
  });
}

function doExport() {
  commit(() => S.markBackedUp(state));
  const d = dayKey(now());
  downloadFile(`bcs-tracker-backup-${d}.json`, S.exportJSON(state));
  toast("ব্যাকআপ ফাইল নামানো হয়েছে। ফাইলটা Google Drive বা ফোনে নিরাপদ জায়গায় রাখুন।");
}

function cloudCard() {
  const box = h("div", { class: "acct cloud" });
  const when = (t) => { const m = Math.round((now() - t) / 60000); return m < 1 ? "এইমাত্র" : m < 60 ? `${toBn(m)} মিনিট আগে` : `${toBn(Math.round(m / 60))} ঘণ্টা আগে`; };
  const paint = (st) => {
    clear(box);
    if (!st.email) {
      box.append(
        h("p", { class: "small muted" }, "লগইন ছাড়া ডেটা শুধু এই ডিভাইসে থাকে। লগইন করলে সব ডিভাইসে একই ডেটা পাবেন।"),
        h("div", { class: "row wrap", style: "margin-top:10px" }, h("button", { class: "btn primary", type: "button", on: { click: () => Cloud.signIn() } }, "Google দিয়ে লগইন")),
        ...(st.error ? [h("p", { class: "small cloud-err" }, st.error)] : []),
        h("a", { class: "tiny muted", href: "privacy.html", style: "display:block;margin-top:10px" }, "গোপনীয়তা নীতি"));
      return;
    }
    const line = st.status === "syncing" ? "সিঙ্ক চলছে…" : st.status === "ok" ? `সিঙ্ক হয়েছে · ${when(st.at)}` : st.status === "offline" ? "অফলাইন · অনলাইন হলে সিঙ্ক হবে" : "সিঙ্ক হয়নি";
    box.append(
      h("div", { class: "cloud-who" }, h("span", { class: "cloud-dot " + st.status }), h("div", null, h("div", { style: "font-weight:700" }, st.name || st.email || "লগইন করা আছে"), st.name && st.email ? h("div", { class: "tiny muted" }, st.email) : null)),
      h("p", { class: "small", style: "margin:8px 0" }, line),
      st.error ? h("p", { class: "small cloud-err" }, st.error) : null,
      h("div", { class: "row wrap" },
        h("button", { class: "btn", type: "button", on: { click: () => Cloud.syncNow() } }, "এখনই সিঙ্ক"),
        h("button", { class: "btn", type: "button", on: { click: async () => { if (await confirmModal({ title: "লগআউট করবেন?", text: "এই ফোনের ডেটা ফোনেই থাকবে। লগইন পেইজ আবার আসবে, সেখান থেকে লগইন ছাড়াও ঢুকতে পারবেন।", okLabel: "লগআউট" })) Cloud.signOut(); } } }, "লগআউট")),
      h("button", { class: "linkbtn danger", type: "button", style: "margin-top:10px", on: { click: async () => {
        if (st.status !== "ok") { toast("আগে সিঙ্ক শেষ হতে দিন, নইলে নতুন বদল হারাতে পারে।"); return; }
        if (await confirmModal({ title: "ফোন থেকে ডেটা মুছবেন?", text: "লগআউট হয়ে এই ফোনের সব ডেটা মুছে যাবে। আপনার অ্যাকাউন্টে ডেটা থাকবে, লগইন করলে ফিরে পাবেন। যে ফোন অন্য কেউ ব্যবহার করে সেখানে এটা কাজে লাগে।", okLabel: "মুছুন", danger: true })) Cloud.signOut({ wipe: true });
      } } }, "লগআউট করে এই ফোন থেকে ডেটা মুছুন"));
  };
  const off = Cloud.onStatus((st) => { if (!box.isConnected && box.dataset.ready) { off(); return; } paint(st); });
  box.dataset.ready = "1";
  return box;
}

/** Replace the data with a backup file. Returns true when it was restored. */
async function restoreFromFile(f) {
  if (f.size > 12_000_000) { toast("ফাইলটা অনেক বড়, এটা ব্যাকআপ ফাইল নয়।"); return false; }
  const res = S.importJSON(await f.text());
  if (res.error) { toast(res.error); return false; }
  const ok = await confirmModal({
    title: "ব্যাকআপ থেকে ফেরাবেন?",
    text: `এখনকার সব ডাটা এই ফাইলের ডাটা দিয়ে বদলে যাবে (${toBn(res.state.routines.length)}টা রুটিন)। বদলানোর আগে এখনকারটার একটা কপি ব্রাউজারে রাখা হবে।`,
    okLabel: "ফেরান", danger: true,
  });
  if (!ok) return false;
  S.stashPrevious(state);
  state = res.state;
  state.settings.seeded = true;
  S.touchAll(state);               // a restore must beat older copies in the cloud
  persist(); render(); toast("ডাটা ফিরে এসেছে");
  return true;
}

function backupCard() {
  const last = state.settings.lastBackupAt;
  const file = h("input", { type: "file", accept: "application/json,.json", style: "display:none", on: { change: async (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const res = S.importJSON(await f.text());
    if (res.error) { toast(res.error); return; }
    const ok = await confirmModal({
      title: "ব্যাকআপ থেকে ফেরাবেন?",
      text: `এখনকার সব ডাটা এই ফাইলের ডাটা দিয়ে বদলে যাবে (${toBn(res.state.routines.length)}টা রুটিন)। বদলানোর আগে এখনকারটার একটা কপি ব্রাউজারে রাখা হবে।`,
      okLabel: "ফেরান", danger: true,
    });
    if (!ok) return;
    S.stashPrevious(state);
    state = res.state;
    state.settings.seeded = true;
    S.touchAll(state);               // a restore must beat older copies in the cloud
    persist(); render(); toast("ডাটা ফিরে এসেছে");
  } } });
  return h("div", { class: "acct" },
    h("div", { class: "acct-h" }, icon("download", 16), "ব্যাকআপ"),
    h("p", { class: "small", style: "margin:2px 0 10px" }, last ? `শেষ ব্যাকআপ: ${fmtDate(dayKey(last))}` : "এখনো ব্যাকআপ নেওয়া হয়নি"),
    h("div", { class: "row wrap" },
      h("button", { class: "btn primary", type: "button", on: { click: doExport } }, "ব্যাকআপ নিন"),
      h("button", { class: "btn", type: "button", on: { click: () => file.click() } }, "ব্যাকআপ থেকে ফেরান"),
      file));
}

function trashCard() {
  const list = S.trashedExams(state);
  if (!list.length) return null;
  return h("div", { class: "card set-card" },
    cardHead("trash", `ট্র্যাশ (${toBn(list.length)})`, "৩০ দিন পর মুছে যাবে"),
    h("ul", { class: "rows" }, list.map((e) => h("li", { class: "trow" },
      h("div", { class: "grow" }, h("div", { class: "tname" }, e.name), h("div", { class: "tsub" }, `${routineById(e.routineId)?.name || ""} · মুছেছেন ${rel(e.deletedAt)}`)),
      h("button", { class: "btn", type: "button", on: { click: () => commit(() => S.restoreExam(state, e.id)) } }, "ফেরান")))));
}

function aboutCard() {
  const status = h("span", null, "যাচাই করা হচ্ছে…");
  if (navigator.storage?.persisted) {
    navigator.storage.persisted().then((p) => { status.textContent = p ? "হ্যাঁ, ব্রাউজার ডাটা স্থায়ী রাখবে" : "না, ব্রাউজার জায়গা কম পড়লে মুছতে পারে (ব্যাকআপ রাখুন)"; }).catch(() => { status.textContent = "জানা যায়নি"; });
  } else status.textContent = "এই ব্রাউজারে সমর্থন নেই";
  const ver = h("span", null, "যাচাই করা হচ্ছে…");
  (async () => {
    try {
      const mine = ((await caches.keys()).filter((k) => k.startsWith("bcs-tracker-")).sort().pop() || "").replace("bcs-tracker-", "");
      const latest = /VERSION = "(v\d+)"/.exec(await (await fetch("sw.js", { cache: "no-store" })).text())?.[1];
      ver.textContent = `এই ফোনে ${mine || "?"} · সর্বশেষ ${latest || "?"}` + (mine && latest && mine !== latest ? " (নতুন সংস্করণ আছে)" : "");
    } catch { ver.textContent = "জানা গেল না"; }
  })();
  const refresh = async () => {
    try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); } catch { /* reload anyway */ }
    location.reload();
  };
  return h("div", { class: "card set-card" },
    cardHead("info", "অ্যাপ সম্পর্কে"),
    h("p", { class: "small" }, h("strong", null, "স্থায়ী সংরক্ষণ: "), status),
    h("p", { class: "small", style: "margin-top:6px" }, h("strong", null, "অ্যাপের সংস্করণ: "), ver),
    h("div", { style: "margin-top:8px" }, h("button", { class: "btn", type: "button", on: { click: refresh } }, "অ্যাপ হালনাগাদ করুন")),
    h("p", { class: "tiny muted" }, "আপনার ডেটা মোছে না; শুধু ফোনে রাখা অ্যাপের কপি নতুন করে নামায়।"),
    h("p", { class: "tiny muted", style: "margin-top:8px" }, "ফোনে হোম স্ক্রিনে যোগ করলে (ব্রাউজার মেনু → Add to Home screen) অ্যাপের মতো খুলবে, ইন্টারনেট ছাড়াও চলবে।"));
}

/* ======================= boot ======================= */

async function fetchPack() {
  const res = await fetch(PACK_URL, { cache: "no-cache" });
  if (!res.ok) throw new Error("pack " + res.status);
  return res.json();
}

async function loadSyllabus() {
  try {
    const tree = await (await fetch("data/syllabus.json")).json();
    const errs = H.validateSyllabus(tree);
    if (errs.length) { console.warn("syllabus.json:", errs); return; }
    SYLLABUS = tree;
    if (route().tab === "analysis") render();
  } catch { /* offline first run: the heatmap simply does not show */ }
}

async function boot() {
  applyTheme();
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => applyTheme());
  const loaded = S.loadState();
  state = loaded.state;
  if (S.purgeTrash(state)) persist();
  let lastDay = dayKey(now());
const dayCheck = () => { if (dayKey(now()) !== lastDay) { lastDay = dayKey(now()); render(); } };
document.addEventListener("keydown", (e) => {
  const t = e.target, typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
  if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !document.getElementById("modal").open) { e.preventDefault(); openSearch(); }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) dayCheck(); });
setInterval(dayCheck, 60000);
setInterval(runNotify, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { lastInput = Date.now(); runNotify(); } });
startUsageClock();
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); render(); });
  render();
  loadSyllabus();

  if (loaded.recovered) {
    toast("সংরক্ষিত ডাটা পড়া যায়নি। পুরোনো কপি ব্রাউজারে আলাদা রাখা আছে, নতুন করে শুরু হলো।");
  }

  try {
    if (!state.routines.length && !state.settings.seeded) {
      const pack = await fetchPack();
      const res = S.addPack(state, pack);
      if (res.error) throw new Error(res.error);
      state.settings.seeded = true;
      persist();
      render();
    } else {
      for (const p of PACKS.filter((x) => state.routines.some((r) => r.packId === x.id || (x.aliases || []).includes(r.packId)))) {
        const res = await fetch(p.url, { cache: "no-cache" });
        if (res.ok && S.refreshPack(state, await res.json(), p.aliases || [])) { persist(); render(); }
      }
    }
  } catch (e) {
    if (!state.routines.length) {
      clear(root());
      root().append(h("div", { class: "card empty" },
        h("p", null, "রুটিন লোড করা যায়নি।"),
        h("p", { class: "small" }, "ইন্টারনেট চালু আছে কি না দেখে আবার চেষ্টা করুন।"),
        h("div", { style: "margin-top:12px" }, h("button", { class: "btn primary", type: "button", on: { click: () => location.reload() } }, "আবার চেষ্টা"))));
    }
  }

  Cloud.init({ getState: () => state, persist, render, confirm: (text) => confirmModal({ title: "অ্যাকাউন্ট মেলানো", text, okLabel: "মেশান" }) });
  try { navigator.storage?.persist?.(); } catch { /* optional */ }
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

boot();
