// Dashboard cards. Pure SVG, no libraries. Every chart answers one question and says so in its title.
import * as L from "./logic.js";
import { h, sparkline } from "./ui.js";
import { PRELIM_TOTAL, BLUEPRINT } from "./blueprint.js";
import { heatTree, METRICS } from "./heat.js";

const { toBn, pctText } = L;
const NS = "http://www.w3.org/2000/svg";

function s(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
const svg = (w, hh, ...kids) => s("svg", { viewBox: `0 0 ${w} ${hh}`, class: "chart", role: "img", preserveAspectRatio: "xMidYMid meet" }, ...kids);
const num = (v) => toBn(Math.round(v));
const TONE = { red: "red", yellow: "yellow", green: "green", accent: "accent" };

function card(title, hint, ...kids) {
  return h("div", { class: "card" }, h("h2", null, title), hint ? h("p", { class: "tiny muted", style: "margin:-4px 0 8px" }, hint) : null, ...kids);
}
function empty(text) { return h("p", { class: "small muted" }, text); }

/* ---------- 1. likely prelim marks ---------- */
export function estimateCard(state) {
  const est = L.prelimEstimate(state);
  if (!est) {
    return card("প্রিলিতে সম্ভাব্য নম্বর", null,
      empty("একটা মডেল টেস্টের ফল দিলেই এখানে ২০০-র মধ্যে আপনার সম্ভাব্য নম্বর দেখা যাবে। সপ্তাহে একটাই যথেষ্ট।"));
  }
  const W = 320, x = (v) => 10 + (v / PRELIM_TOTAL) * (W - 20);
  const g = svg(W, 74,
    s("rect", { x: 10, y: 30, width: W - 20, height: 12, rx: 6, class: "c-track" }),
    s("rect", { x: x(est.low), y: 26, width: Math.max(4, x(est.high) - x(est.low)), height: 20, rx: 10, class: "c-range" }),
    s("circle", { cx: x(est.value), cy: 36, r: 7, class: "c-dot" }),
    s("text", { x: x(est.value), y: 18, "text-anchor": "middle", class: "c-lbl strong" }, num(est.value)),
    ...[0, 50, 100, 150, 200].map((t) => s("text", { x: x(t), y: 64, "text-anchor": t === 0 ? "start" : t === 200 ? "end" : "middle", class: "c-ax" }, toBn(t))),
    est.target != null ? [s("line", { x1: x(est.target), x2: x(est.target), y1: 22, y2: 50, class: "c-target" }), s("text", { x: x(est.target), y: 10, "text-anchor": "middle", class: "c-lbl tgt" }, "লক্ষ্য " + num(est.target))] : null,
    est.cutoff != null ? [s("line", { x1: x(est.cutoff), x2: x(est.cutoff), y1: 22, y2: 50, class: "c-cut" })] : null);
  const conf = { high: ["green", "ভরসাযোগ্য"], medium: ["yellow", "মোটামুটি"], low: ["red", "আন্দাজ মাত্র"] }[est.confidence];
  const why = est.basis === "model"
    ? `শেষ ${toBn(Math.min(3, est.modelN))}টা মডেল টেস্টের গড় থেকে`
    : `${toBn(est.knownSubjects)}টা বিষয়ের ফল থেকে আন্দাজ (মডেল টেস্ট দিলে পাকা হবে)`;
  return card("প্রিলিতে সম্ভাব্য নম্বর", `২০০-র মধ্যে। ${why}।`,
    h("div", { class: "row wrap", style: "align-items:baseline" },
      h("span", { class: "big" }, num(est.low) + "–" + num(est.high)),
      h("span", { class: "pill " + conf[0] }, conf[1])),
    g,
    h("p", { class: "tiny muted" },
      est.cutoff != null ? "লাল দাগ: দেওয়া কাট অফ (২০০-র স্কেলে)। " : "",
      est.target != null ? "" : "সেটিংসে লক্ষ্য নম্বর দিলে এখানে দাগ পড়বে।"));
}

/* ---------- 2. model-test trend ---------- */
export function modelTrendCard(state) {
  const m = L.modelSummary(state);
  if (m.n < 2) return card("মডেল টেস্টের ধারা", null, empty(m.n ? "আরেকটা মডেল টেস্ট দিলে ধারা দেখা যাবে।" : "সাপ্তাহিক ২০০ নম্বরের মডেল টেস্টের ফল দিলে এখানে গ্রাফ আসবে।"));
  const pts = m.list.slice(-10).map((x) => x.m.pct * PRELIM_TOTAL);
  const W = 320, H = 130, pl = 26, pr = 8, pt = 10, pb = 16;
  const est = L.prelimEstimate(state);
  const lines = [est && est.target, m.cutoff200].filter((v) => v != null);
  const lo = Math.max(0, Math.floor((Math.min(...pts, ...lines) - 10) / 10) * 10);
  const hi = Math.min(200, Math.ceil((Math.max(...pts, ...lines) + 10) / 10) * 10);
  const x = (i) => pl + (pts.length === 1 ? 0 : (i / (pts.length - 1)) * (W - pl - pr));
  const y = (v) => pt + (1 - (v - lo) / (hi - lo)) * (H - pt - pb);
  const kids = [lo, (lo + hi) / 2, hi].map((t) => [
    s("line", { x1: pl, x2: W - pr, y1: y(t), y2: y(t), class: "c-grid" }),
    s("text", { x: pl - 4, y: y(t) + 4, "text-anchor": "end", class: "c-ax" }, toBn(Math.round(t)))]);
  if (est && est.target != null) kids.push(s("line", { x1: pl, x2: W - pr, y1: y(est.target), y2: y(est.target), class: "c-target" }), s("text", { x: W - pr, y: y(est.target) - 3, "text-anchor": "end", class: "c-lbl tgt" }, "লক্ষ্য"));
  if (m.cutoff200 != null) kids.push(s("line", { x1: pl, x2: W - pr, y1: y(m.cutoff200), y2: y(m.cutoff200), class: "c-cut" }), s("text", { x: W - pr, y: y(m.cutoff200) - 3, "text-anchor": "end", class: "c-lbl cut" }, "কাট অফ"));
  kids.push(s("polyline", { points: pts.map((v, i) => `${x(i)},${y(v)}`).join(" "), class: "c-line" }));
  pts.forEach((v, i) => kids.push(s("circle", { cx: x(i), cy: y(v), r: i === pts.length - 1 ? 4.5 : 3, class: "c-dot" })));
  kids.push(s("text", { x: x(pts.length - 1), y: y(pts[pts.length - 1]) - 8, "text-anchor": "end", class: "c-lbl strong" }, num(pts[pts.length - 1])));
  return card("মডেল টেস্টের ধারা", "২০০-র স্কেলে, সর্বশেষ ১০টা। ওপরে উঠলে ভালো।", svg(W, H, kids));
}

/* ---------- 3. subject quadrant ---------- */
export function subjectMapCard(state) {
  const T = L.verdictThresholds(state);
  const rows = L.subjectBoard(state).filter((b) => b.pct != null && b.depth != null);
  if (rows.length < 2) return card("বিষয়ের মানচিত্র", null, empty("কয়েকটা বিষয়ের পরীক্ষা দিলে ও পড়া শুরু করলে এখানে মানচিত্র আসবে। মডেল টেস্টে বিষয়ভিত্তিক নম্বর দিলে আরও ভালো হয়।"));
  const W = 320, H = 250, pl = 28, pr = 10, pt = 10, pb = 28;
  const x = (d) => pl + Math.min(1, d) * (W - pl - pr), y = (p) => pt + (1 - p) * (H - pt - pb);
  const kids = [
    s("rect", { x: x(T.read), y: y(1), width: W - pr - x(T.read), height: y(T.good) - y(1), class: "q-good" }),
    s("rect", { x: pl, y: y(1), width: x(T.read) - pl, height: y(T.good) - y(1), class: "q-hollow" }),
    s("rect", { x: x(T.read), y: y(T.weak), width: W - pr - x(T.read), height: y(0) - y(T.weak), class: "q-method" }),
    s("rect", { x: pl, y: y(T.weak), width: x(T.read) - pl, height: y(0) - y(T.weak), class: "q-weak" }),
    s("text", { x: W - pr - 4, y: y(1) + 13, "text-anchor": "end", class: "c-ax" }, "ভালো"),
    s("text", { x: pl + 4, y: y(1) + 13, class: "c-ax" }, "পড়া কম, স্কোর ভালো"),
    s("text", { x: W - pr - 4, y: y(0) - 5, "text-anchor": "end", class: "c-ax" }, "পড়েও স্কোর কম"),
    s("text", { x: pl + 4, y: y(0) - 5, class: "c-ax" }, "দুর্বল"),
    s("line", { x1: pl, x2: pl, y1: pt, y2: H - pb, class: "c-grid" }), s("line", { x1: pl, x2: W - pr, y1: H - pb, y2: H - pb, class: "c-grid" }),
    s("text", { x: (pl + W - pr) / 2, y: H - 8, "text-anchor": "middle", class: "c-ax" }, "পড়ার গভীরতা →"),
    s("text", { x: 10, y: (pt + H - pb) / 2, "text-anchor": "middle", transform: `rotate(-90 10 ${(pt + H - pb) / 2})`, class: "c-ax" }, "স্কোর →"),
  ];
  for (const b of rows) {
    const cls = { good: "b-good", hollow: "b-yellow", method: "b-yellow", weak: "b-red", mid: "b-grey" }[b.quad];
    const r = 5 + (b.marks / 25) * 9;
    const cx = Math.min(W - pr - r, Math.max(pl + r + 1, x(b.depth))), cy = Math.min(H - pb - r, Math.max(pt + r, y(b.pct)));
    kids.push(s("circle", { cx, cy, r, class: "bub " + cls }), s("text", { x: cx, y: cy + 3.5, "text-anchor": "middle", class: "c-bub" }, b.short.length > 4 ? b.short.slice(0, 4) : b.short));
  }
  return card("বিষয়ের মানচিত্র", "বৃত্ত যত বড়, প্রিলিতে নম্বর তত বেশি। নিচের বাঁ দিকের বৃত্ত আগে ধরুন।", svg(W, H, kids));
}

/* ---------- 4. topic funnel ---------- */
export function funnelCard(state, routines) {
  const rows = routines.map((r) => ({ r, f: L.topicFunnel(state, r) })).filter((x) => x.f.total);
  if (!rows.length) return null;
  const card0 = card("টপিক কোথায় আটকে আছে", "মোট থেকে ধাপে ধাপে কতগুলো এগিয়েছে।");
  for (const { r, f } of rows) {
    if (rows.length > 1) card0.append(h("h3", null, r.name));
    const steps = [["মোট টপিক", f.total, "a"], ["অন্তত একবার পড়া", f.read1, "y"], [`${toBn(r.targetReads)} বার পড়া (লক্ষ্য)`, f.target, "g"], ["কোনো সমস্যা নেই", f.solid, "g2"]];
    for (const [label, v, c] of steps) {
      card0.append(h("div", { class: "frow" },
        h("span", { class: "flabel small" }, label),
        h("div", { class: "bar thin" }, h("i", { class: c, style: `width:${(v / f.total) * 100}%` })),
        h("span", { class: "fnum small" }, toBn(v))));
    }
    const lost = f.read1 - f.target;
    if (f.total - f.read1 > 0 || lost > 0) {
      card0.append(h("p", { class: "tiny muted", style: "margin-top:6px" },
        f.total - f.read1 > 0 ? `${toBn(f.total - f.read1)}টা এখনো ছোঁয়াই হয়নি। ` : "",
        lost > 0 ? `${toBn(lost)}টা একবার পড়ে থেমে আছে, রিভিশন লাগবে।` : ""));
    }
  }
  return card0;
}

/* ---------- 5. pace ---------- */
export function paceCard(state, r) {
  const p = L.paceSeries(state, r);
  const label = r.follow === false ? ["", "নিজের মতো পড়ছেন"] : { ahead: ["green", "এগিয়ে"], ok: ["accent", "ঠিক গতিতে"], behind: ["yellow", "পিছিয়ে"], overdue: ["red", "সময় পেরিয়েছে"], done: ["green", "শেষ"] }[p.status] || ["accent", "চলছে"];
  const c = card(`গতি: ${r.name}`, "সবুজ রেখা আপনার আসল পড়া, ধূসর রেখা পরিকল্পনা।");
  if (p.total === 0) { c.append(empty("এই রুটিনে টপিক নেই।")); return c; }
  const W = 320, H = 130, pl = 30, pr = 8, pt = 10, pb = 18;
  const n = Math.max(p.days, p.elapsed, p.projectedIdx || 0, 1);
  const x = (i) => pl + (i / n) * (W - pl - pr), y = (v) => pt + (1 - v / p.total) * (H - pt - pb);
  const kids = [0, p.total / 2, p.total].map((t) => [s("line", { x1: pl, x2: W - pr, y1: y(t), y2: y(t), class: "c-grid" }), s("text", { x: pl - 4, y: y(t) + 4, "text-anchor": "end", class: "c-ax" }, toBn(Math.round(t)))]);
  kids.push(s("polyline", { points: p.planned.map((v, i) => `${x(i)},${y(v)}`).join(" "), class: "c-plan" }));
  if (p.projectedIdx != null && p.projectedIdx > p.elapsed) kids.push(s("line", { x1: x(p.elapsed), y1: y(p.done), x2: x(p.projectedIdx), y2: y(p.total), class: "c-proj" }));
  kids.push(s("polyline", { points: p.actual.map((v, i) => `${x(i)},${y(v)}`).join(" "), class: "c-line" }), s("circle", { cx: x(p.elapsed), cy: y(p.done), r: 4, class: "c-dot" }));
  kids.push(s("text", { x: pl, y: H - 4, class: "c-ax" }, "১ম দিন"), s("text", { x: W - pr, y: H - 4, "text-anchor": "end", class: "c-ax" }, `${toBn(n)}তম দিন`));
  c.append(h("div", { class: "row wrap" }, h("span", { class: "pill " + label[0] }, label[1]), h("span", { class: "small muted" }, `${toBn(p.elapsed + 1)}তম দিন · ${toBn(p.done)}/${toBn(p.total)} পড়া হয়েছে`)), svg(W, H, kids));
  if (p.projectedIdx != null && p.projectedIdx > p.days) c.append(h("p", { class: "tiny muted" }, `এই গতিতে শেষ হবে প্রায় ${toBn(p.projectedIdx)}তম দিনে, পরিকল্পনা ছিল ${toBn(p.days)} দিনের।`));
  return c;
}

/* ---------- 6. where marks go ---------- */
export function lossCard(state) {
  const l = L.lossStats(state);
  if (!l.n || l.answered < 10) return null;
  const tot = l.right + l.wrong + l.skipped;
  const seg = (v, cls) => h("i", { class: cls, style: `width:${(v / tot) * 100}%` });
  const c = card("নম্বর কোথায় যাচ্ছে", `ঠিক/ভুল/স্কিপ দেওয়া ${toBn(l.n)}টা ফল মিলিয়ে।`,
    h("div", { class: "bar" }, seg(l.right, "g"), seg(l.wrong, "r"), seg(l.skipped, "y")),
    h("div", { class: "row wrap tiny", style: "margin-top:6px" },
      h("span", { class: "pill green" }, `ঠিক ${toBn(l.right)}`), h("span", { class: "pill red" }, `ভুল ${toBn(l.wrong)}`), h("span", { class: "pill yellow" }, `স্কিপ ${toBn(l.skipped)}`)),
    h("div", { class: "kv", style: "margin-top:8px" },
      h("span", null, "উত্তর দেওয়াগুলোর নির্ভুলতা"), h("span", null, pctText(l.accuracy)),
      l.negLoss ? [h("span", null, "নেগেটিভে গেছে"), h("span", null, `${L.formatMarks(l.negLoss)} নম্বর`)] : null,
      l.secPerQ != null ? [h("span", null, "প্রশ্নপ্রতি সময়"), h("span", null, `${toBn(Math.round(l.secPerQ))} সেকেন্ড`)] : null));
  c.append(h("p", { class: "tiny muted", style: "margin-top:6px" }, "০.৫ নেগেটিভে দুটো অপশন বাদ দিয়ে এক-তৃতীয়াংশ নিশ্চিত হলেও উত্তর দেওয়া লাভজনক। এক-চতুর্থাংশ নিশ্চিত হলে ছেড়ে দিন।"));
  return c;
}

/* ---------- 7. consistency heat-map ---------- */
export function activityCard(state, routines) {
  const g = L.activityGrid(state, routines);
  const W = 320, cell = 28, gap = 6, left = 4;
  const kids = [];
  const days = ["শ", "র", "সো", "ম", "বু", "বৃ", "শু"];
  const max = Math.max(1, ...g.cols.flat().map((d) => d.reads));
  const lvl = (n) => (n === 0 ? 0 : n <= max / 3 ? 1 : n <= (2 * max) / 3 ? 2 : 3);
  g.cols.forEach((col, ci) => col.forEach((d, ri) => {
    const px = left + 22 + ci * 36, py = ri * 17;
    kids.push(s("rect", { x: px, y: py, width: 22, height: 14, rx: 3, class: d.future ? "hm-f" : "hm-" + lvl(d.reads) }));
    if (d.result) kids.push(s("circle", { cx: px + 11, cy: py + 7, r: 2.6, class: "hm-res" }));
  }));
  days.forEach((t, i) => kids.push(s("text", { x: 0, y: i * 17 + 11, class: "c-ax" }, t)));
  const c = card("নিয়মিততা", "গত ৮ সপ্তাহ, শনি থেকে শুক্র। ঘর যত গাঢ়, তত বেশি টপিক পড়া। ডট মানে ঐ দিন ফল জমা দিয়েছেন।",
    svg(W, 7 * 17, kids),
    h("p", { class: "small" }, `${toBn(g.countedDays)} দিনের মধ্যে ${toBn(g.studyDays)} দিন পড়েছেন।`));
  return c;
}

/* ---------- 8. insights ---------- */
export function insightsCard(state) {
  const list = L.insights(state);
  const c = card("এখন কী করবেন", "আপনার ডেটা থেকে সবচেয়ে জরুরি কয়েকটা কথা।");
  if (!list.length) { c.append(empty("আরও কিছু পড়া ও ফল জমা পড়লে এখানে পরামর্শ আসবে।")); return c; }
  const ul = h("ul", { class: "rows" });
  for (const it of list) ul.append(h("li", { class: "trow ins " + (TONE[it.tone] || "") }, h("span", { class: "dot" }), h("span", { class: "grow small" }, it.text)));
  c.append(ul);
  return c;
}

/* ---------- other-job exams: a separate profile, never mixed into BCS readiness ---------- */
export function otherCard(state) {
  const o = L.otherStats(state);
  if (!o.n) return null;
  const c = card("অন্য চাকরির পরীক্ষার প্রোফাইল", "রিয়েল পরীক্ষায় আপনার কাজ কেমন যাচ্ছে। BCS-এর হিসাবে ধরা হয় না।");
  if (o.pcts.length >= 2) c.append(sparkline(o.pcts));
  const rows = [["পরীক্ষা দিয়েছেন", `${toBn(o.n)} টা`]];
  if (o.avgPct != null) rows.push(["গড় স্কোর", pctText(o.avgPct)], ["সেরা / সর্বশেষ", `${pctText(o.best)} / ${pctText(o.last)}`]);
  if (o.trend != null) rows.push(["শুরুর তুলনায় গতি", (o.trend >= 0 ? "▲ " : "▼ ") + toBn(Math.round(Math.abs(o.trend) * 100)) + " পয়েন্ট"]);
  if (o.accuracy != null) rows.push(["নির্ভুলতা (উত্তর দেওয়াগুলোর)", pctText(o.accuracy)]);
  if (o.secPerQ != null) rows.push(["প্রশ্নপ্রতি সময়", `${toBn(Math.round(o.secPerQ))} সেকেন্ড`]);
  if (o.cutN) rows.push(["আনুমানিক কাট অফের ব্যবধান", (o.cutMargin >= 0 ? "+" : "−") + toBn(Math.round(Math.abs(o.cutMargin) * 100)) + " পয়েন্ট"]);
  c.append(h("div", { class: "kv", style: "margin-top:8px" }, rows.flat().map((t) => h("span", null, t))));
  if (o.vsModel != null) {
    const d = Math.round(o.vsModel * 100);
    c.append(h("p", { class: "tiny muted", style: "margin-top:8px" },
      Math.abs(d) < 3 ? "রিয়েল পরীক্ষার ফল আপনার মডেল টেস্টের কাছাকাছি, অর্থাৎ প্রস্তুতির অনুমান বাস্তবের সাথে মিলছে।"
        : d < 0 ? `রিয়েল পরীক্ষায় স্কোর মডেল টেস্টের চেয়ে ${toBn(-d)} পয়েন্ট কম। চাপে বা সময়ে সমস্যা হচ্ছে কি না দেখুন।`
          : `রিয়েল পরীক্ষায় স্কোর মডেল টেস্টের চেয়ে ${toBn(d)} পয়েন্ট বেশি। ভালো লক্ষণ।`));
  }
  c.append(h("p", { class: "tiny muted" }, "কাট অফ আনুমানিক ও নম্বর কোচিংয়ের উত্তরমালা ধরা হলে এগুলো মোটামুটি ধারণা, সঠিক হিসাব নয়।"));
  return c;
}


/* ---------- standing against the field ---------- */
export function competitionCard(state) {
  const c = L.competition(state);
  const hasResults = L.liveAttempts(state).length + (state.tests || []).length > 0;
  if (!c) {
    if (!hasResults) return null;
    return card("প্রতিযোগিতায় অবস্থান", null, empty("ফল জমার সময় “টিকেছি কি না” জানালে এখানে অবস্থান আসবে।"));
  }
  const tone = { ahead: ["green", "এগিয়ে আছেন"], border: ["yellow", "সীমারেখার কাছে"], behind: ["red", "এখনো পিছিয়ে"], early: ["", "তথ্য কম"] }[c.level];
  const dots = h("div", { class: "bubbles", role: "img", "aria-label": `${c.passes}/${c.n}` }, c.rows.map((r) => h("i", { class: r.passed ? "on" : "miss", title: r.passed ? "টিকেছি" : "টিকিনি" })));
  const conf = { high: "ভরসাযোগ্য", medium: "মোটামুটি", low: "আন্দাজ মাত্র" }[c.confidence];
  const out = card("প্রতিযোগিতায় অবস্থান", `শেষ ${toBn(c.n)}টা ফলে (ভরাট বৃত্ত = টিকেছেন)`,
    h("div", { class: "row wrap", style: "align-items:baseline" },
      h("span", { class: "big" }, `${toBn(c.passes)}/${toBn(c.n)}`),
      h("span", { class: "pill " + tone[0] }, tone[1]),
      h("span", { class: "tiny muted" }, `নির্ভরযোগ্যতা: ${conf}`)),
    dots);
  const lines = [];
  if (c.medianRatio != null) lines.push(c.medianRatio <= 0.6 ? "র‍্যাংক নির্বাচিত অংশের ভেতরে বেশ নিরাপদ জায়গায়।" : c.medianRatio <= 1 ? "র‍্যাংক নির্বাচিত অংশের একেবারে ধারে, সামান্য পিছলালেই বাদ।" : "র‍্যাংক নির্বাচিত অংশের বাইরে।");
  if (c.avgMargin != null) lines.push(`কাট অফের তুলনায় গড় ব্যবধান ${c.avgMargin >= 0 ? "+" : "−"}${toBn(Math.round(Math.abs(c.avgMargin) * 100))} পয়েন্ট।`);
  lines.push(`ভিত্তি: ${c.bases.join(", ")}।`);
  lines.push("কোচিংয়ে নামমাত্র পরীক্ষার্থী বেশি থাকলে কাট অফ নরম হয়, আবার কম থাকলে কঠিন। তাই এটাকে শুধু ধারার সংকেত ধরুন। আসল মাপকাঠি মডেল টেস্টে ২০০-র মধ্যে আপনার নিজের স্কোর।");
  for (const t of lines) out.append(h("p", { class: "tiny muted", style: "margin-top:4px" }, t));
  return out;
}


/* ---------- syllabus heatmap: subject → macro topic → micro topic, all routines merged ---------- */
const HM_WORD = {
  overall: { red: "দুর্বল", yellow: "মাঝামাঝি", green: "ভালো", none: "ডেটা নেই" },
  reads: { red: "পড়া হয়নি", yellow: "আংশিক", green: "লক্ষ্য পূরণ", none: "রুটিনে নেই" },
  score: { red: "ফল দুর্বল", yellow: "মাঝামাঝি", green: "ফল ভালো", none: "পরীক্ষা হয়নি" },
};
const HM_HINT = {
  overall: "পড়া আর পরীক্ষার ফল মিলিয়ে। অনেক দিন না পড়লে রঙ ফিকে হয়।",
  reads: "সব রুটিনের পড়া মিলিয়ে। একই দিনে একই টপিক দুই রুটিনে টিক দিলে একবার ধরা হয়।",
  score: "যে পরীক্ষায় টপিকটা ছিল তার ফল। ভুল-টপিক ট্যাগ করলে আরও কমে। ফলটা পুরো পরীক্ষার, তাই আনুমানিক।",
};

function hmPct(v) { return v == null ? "—" : pctText(v); }

function hmDaysAgo(ts, now) {
  if (!ts) return "কখনও না";
  const d = Math.floor((now - ts) / L.DAY);
  return d <= 0 ? "আজ" : `${toBn(d)} দিন আগে`;
}

/** One micro node = one coloured square. The name lives in the tooltip / aria-label and in the detail panel. */
function hmSquare(cell, metric, big, open, onClick) {
  const st = cell.status[metric];
  const label = `${cell.name}: ${HM_WORD[metric][st]}${cell.value[metric] != null ? ", " + hmPct(cell.value[metric]) : ""}${cell.stale ? " (বাসি)" : ""}`;
  return h("button", { class: `hmq ${st}${cell.stale ? " stale" : ""}${big ? " big" : ""}`, type: "button", title: label, "aria-label": label,
    "aria-pressed": open ? "true" : "false", on: { click: onClick } });
}

function hmDetail(c, now) {
  const rows = [];
  rows.push(h("div", { class: "hmd-row" }, h("b", null, "পড়া"),
    h("span", null, c.inPlan ? `${toBn(c.reads)} দিনে পড়া (লক্ষ্য ${toBn(c.target)}) · শেষ ${hmDaysAgo(c.last, now)}` : "কোনো রুটিনে এই টপিক নেই")));
  if (c.routines.length) rows.push(h("div", { class: "hmd-row" }, h("b", null, "রুটিন অনুযায়ী"),
    h("span", null, c.routines.map((r) => `${r.name}: ${toBn(r.count)} বার`).join(" · "))));
  rows.push(h("div", { class: "hmd-row" }, h("b", null, "পরীক্ষা"),
    h("span", null, c.exams ? `${toBn(c.exams)}টা পরীক্ষায় ছিল · গড় ${hmPct(c.examAvg)}${c.misses ? ` · ${toBn(c.misses)} বার ভুল ট্যাগ` : ""}` : "এখনো কোনো পরীক্ষা নেই")));
  if (c.topics && c.topics.length) {
    const shown = c.topics.slice(0, 8);
    rows.push(h("div", { class: "hmd-row col" }, h("b", null, `রুটিনের টপিক (${toBn(c.topics.length)})`),
      h("ul", { class: "hmd-topics" }, shown.map((t) => h("li", null, h("span", { class: "hmd-c " + (t.count === 0 ? "z" : t.count >= c.target ? "g" : "y") }, toBn(t.count)), h("span", null, t.name))),
        c.topics.length > shown.length ? h("li", { class: "tiny muted" }, `আরও ${toBn(c.topics.length - shown.length)}টা`) : null)));
  }
  if (c.stale) rows.push(h("div", { class: "hmd-row warn" }, h("b", null, "রিভিশন"), h("span", null, "অনেক দিন পড়া হয়নি। আবার একবার দেখে নিন।")));
  return h("div", { class: "hm-detail", role: "region", "aria-label": c.name + " এর বিস্তারিত" }, h("h3", null, c.name), ...rows);
}

/** hs = { metric, subject, micro } kept by the caller; rerender() redraws the page. */
export function heatmapCard(state, tree, hs, rerender, now = Date.now()) {
  const ht = heatTree(state, tree, BLUEPRINT, now);
  const metric = hs.metric || "overall";
  const cov = ht.coverage;
  const wrap = card("সিলেবাসের হিটম্যাপ", `${toBn(cov.started)}/${toBn(cov.total)} টপিকে পড়া শুরু · প্রতিটা ঘর একটা টপিক, ট্যাপ করলে নাম ও বিস্তারিত`);

  wrap.append(h("div", { class: "chips", style: "padding:0 0 8px", role: "group", "aria-label": "কীসের রঙ" },
    METRICS.map((m) => h("button", { class: "chip-btn", type: "button", "aria-pressed": metric === m.id ? "true" : "false",
      on: { click: () => { hs.metric = m.id; rerender(); } } }, m.label))));
  wrap.append(h("div", { class: "hm-legend" },
    ["red", "yellow", "green", "none"].map((k) => h("span", { class: "hm-key" }, h("i", { class: "hmc-sw " + k }), HM_WORD[metric][k])),
    h("span", { class: "hm-key" }, h("i", { class: "hmc-sw stale" }), "বাসি (অনেক দিন পড়া হয়নি)")));
  wrap.append(h("p", { class: "tiny muted", style: "margin:6px 0 10px" }, HM_HINT[metric]));

  const sub = ht.subjects.find((x) => x.id === hs.subject && x.mapped);
  if (!sub) {
    hs.subject = null; hs.micro = null;
    // one-glance summary of the current colouring + the few nodes to start with
    const cells = ht.subjects.flatMap((sj) => sj.macros.flatMap((mac) => mac.micros.map((mi) => ({ mi, sj })))).filter((x) => x.mi.inPlan);
    const cnt = { red: 0, yellow: 0, green: 0, none: 0 };
    for (const x of cells) cnt[x.mi.status[metric]]++;
    const tot = Math.max(1, cells.length);
    wrap.append(h("div", { class: "hm-sum" },
      h("div", { class: "bar" }, ["green", "yellow", "red", "none"].map((k) => h("i", { class: "hs-" + k, style: `width:${(cnt[k] / tot) * 100}%` }))),
      h("div", { class: "row wrap tiny", style: "margin-top:6px" }, ["green", "yellow", "red", "none"].filter((k) => cnt[k]).map((k) => h("span", { class: "hm-key" }, h("i", { class: "hmc-sw " + k }), `${HM_WORD[metric][k]} ${toBn(cnt[k])}`)))));
    const focus = cells.filter((x) => x.mi.value[metric] != null || metric === "reads")
      .sort((a, b) => (a.mi.value[metric] ?? 0) - (b.mi.value[metric] ?? 0) || b.mi.stale - a.mi.stale).slice(0, 5);
    if (focus.length && metric !== "score") {
      wrap.append(h("div", { class: "hm-focus" }, h("div", { class: "small", style: "font-weight:700;margin-bottom:6px" }, "আগে এগুলো ধরুন"),
        focus.map((x) => h("button", { class: "hmf", type: "button", on: { click: () => { hs.subject = x.sj.id; hs.micro = x.mi.id; rerender(); } } },
          h("i", { class: "hmc-sw " + x.mi.status[metric] }), h("span", { class: "hmf-n" }, x.mi.name), h("span", { class: "tiny muted" }, x.sj.short || x.sj.name)))));
    }
    // level 1: every subject as one row — a name tile and all its micro nodes as coloured squares
    for (const sj of ht.subjects) {
      wrap.append(h("div", { class: "hm-row" },
        h("button", { class: `hm-sname ${sj.status[metric]}`, type: "button", "aria-label": `${sj.name}: ${hmPct(sj.value[metric])}`,
          on: { click: () => { hs.subject = sj.id; hs.micro = null; rerender(); } } },
          h("span", { class: "hm-sn" }, sj.short || sj.name), h("b", null, hmPct(sj.value[metric]))),
        h("div", { class: "hm-mosaic" }, sj.macros.map((mac) => h("div", { class: "hm-group" },
          mac.micros.map((mi) => hmSquare(mi, metric, false, false, () => { hs.subject = sj.id; hs.micro = mi.id; rerender(); })))))));
    }
    return wrap;
  }

  wrap.append(h("div", { class: "hm-crumb" },
    h("button", { class: "btn small", type: "button", on: { click: () => { hs.subject = null; hs.micro = null; rerender(); } } }, "← সব বিষয়"),
    h("b", null, sub.name), h("span", { class: `hm-badge ${sub.status[metric]}` }, hmPct(sub.value[metric]))));
  for (const mac of sub.macros) {
    let open = null;
    const squares = mac.micros.map((mi) => {
      const isOpen = hs.micro === mi.id;
      if (isOpen) open = mi;
      return hmSquare(mi, metric, true, isOpen, () => { hs.micro = isOpen ? null : mi.id; rerender(); });
    });
    wrap.append(h("section", { class: "hm-macro" },
      h("div", { class: "hm-macro-head" }, h("span", { class: "hmc-sw " + mac.status[metric] }), h("b", null, mac.name), h("span", { class: "tiny muted" }, hmPct(mac.value[metric]))),
      h("div", { class: "hm-micros" }, squares),
      open ? hmDetail(open, now) : null));
  }
  return wrap;
}


/* ---------- every result, by where it came from ---------- */
export function sourcesCard(state) {
  const rows = L.resultsBySource(state);
  if (!rows.length) return card("সব ফলের হিসাব", null, empty("পরীক্ষার ফল জমা দিলে এখানে ধরন অনুযায়ী হিসাব আসবে: রুটিনের পরীক্ষা, মডেল টেস্ট, কোর্সের কুইজ সবই।"));
  const total = rows.reduce((a, r) => a + r.n, 0);
  const t = h("table", { class: "cmp src-tbl" },
    h("thead", null, h("tr", null, h("th", null, ""), h("th", null, "টা"), h("th", null, "গড়"), h("th", null, "শেষ ৩"), h("th", null, ""))),
    h("tbody", null, rows.map((r) => {
      const d = r.prev != null && r.recent != null ? r.recent - r.prev : null;
      return h("tr", null,
        h("td", { class: "src-n" }, r.label),
        h("td", null, toBn(r.n)),
        h("td", null, pctText(r.avg)),
        h("td", null, pctText(r.recent)),
        h("td", { class: d == null ? "" : d >= 0.03 ? "up" : d <= -0.03 ? "down" : "" }, d == null ? "" : d >= 0.03 ? "▲" : d <= -0.03 ? "▼" : "–"));
    })));
  const all = [...L.liveAttempts(state), ...(state.tests || [])].sort((a, b) => a.at - b.at).map((a) => L.attemptResult(a).pct).filter((p) => p != null);
  return card("সব ফলের হিসাব", `মোট ${toBn(total)}টা ফল। কোনো ধরনই বাদ যায় না, তবে BCS-এর অনুমানে অন্য চাকরির পরীক্ষা ধরা হয় না।`,
    all.length > 1 ? sparkline(all.slice(-30)) : null, t,
    h("p", { class: "tiny muted", style: "margin-top:6px" }, "▲▼ মানে শেষ ৩টার গড় আগের ৩টার চেয়ে ৩ পয়েন্টের বেশি বদলেছে। ছয়টার কম ফল থাকলে তুলনা হয় না।"));
}
