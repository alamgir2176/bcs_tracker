// "প্রশ্ন বিশ্লেষণ" tab: how many questions each topic gave in the 35th–50th BCS. Reference only, nothing here is saved.
import { h } from "./ui.js";
import { toBn } from "./logic.js";
import { rank, recentIdx, askedPapers, RECENT } from "./qa-calc.js";

const STAR = { 3: "★★★", 2: "★★", 1: "★" };
const bankP = {};
export const loadBank = (sid) => { const f = sid.startsWith("en-") ? "./qbank.js" : `./qb-${sid}.js`; return (bankP[f] ||= import(f).then((m) => (sid.startsWith("en-") ? m.BANK : { [sid]: m.BANK })).catch((e) => { delete bankP[f]; throw e; })); };

const conceptNodes = (cs) => cs.map((c) => h("details", { class: "qa-c" },
  h("summary", null, h("span", { class: "qa-star s" + c.s }, STAR[c.s] || "★"), h("span", { class: "grow" }, c.c || "একবার এসেছে এমন প্রশ্ন"), h("span", { class: "tiny muted" }, `${toBn(c.i.length)}টি`)),
  h("ol", { class: "qa-qs" }, ...c.i.map(([q, a, b]) => h("li", null, h("span", { class: "qa-qt" }, q), h("b", { class: "qa-ans" }, a), h("span", { class: "qa-b" }, `${b} BCS`)))),
  c.r ? h("p", { class: "tiny qa-also" }, h("b", null, "Also read: "), c.r) : null));

/** Questions of one topic: by the exam picked in the grid (default), or grouped by concept. */
function questionBox(sid, r, D, st, repaint, restore) {
  const body = h("div", { class: "qa-q" }, h("p", { class: "small muted" }, "প্রশ্ন আনা হচ্ছে…"));
  const sw = h("div", { class: "seg", role: "tablist", "aria-label": "প্রশ্ন দেখার ধরন" }, ...[["bcs", "পরীক্ষা অনুযায়ী"], ["concept", "ধারণা অনুযায়ী"]].map(([k, l]) => h("button", { type: "button", role: "tab", "aria-selected": String((st.view || "bcs") === k), on: { click: () => { st.view = k; repaint(); } } }, l)));
  loadBank(sid).then((B) => {
    const cs = B[sid]?.[r.n] || [];
    if (st.view === "concept") { body.replaceChildren(h("div", { class: "qa-bh" }, `সব ${toBn(D.PAPERS.length)}টি পরীক্ষার প্রশ্ন, ধারণা অনুযায়ী`), ...conceptNodes(cs)); restore(); return; }
    const ci = st.cell && st.cell.topic === r.n ? st.cell.i : null;
    if (ci == null) { body.replaceChildren(h("p", { class: "small muted" }, "উপরের ছকে কোনো পরীক্ষার সংখ্যায় চাপুন, ওই পরীক্ষার প্রশ্ন নিচে আসবে।")); restore(); return; }
    const want = parseInt(D.PAPERS[ci]), list = cs.flatMap((c) => c.i.filter((x) => parseInt(x[2]) === want).map((x) => ({ x, c })));
    body.replaceChildren(
      h("div", { class: "qa-bh" }, `${toBn(want)}তম বিসিএস${D.PAPERS[ci].includes("*") ? " (বিশেষ)" : ""}: ${toBn(list.length)}টি প্রশ্ন`),
      h("ol", { class: "qa-qs" }, ...list.map(({ x: [q, a], c }) => h("li", null, h("span", { class: "qa-qt" }, q), h("b", { class: "qa-ans" }, a), c.c ? h("span", { class: "tiny muted qa-from" }, "ধারণা: " + c.c) : null))));
    restore();
  }).catch(() => body.replaceChildren(h("p", { class: "small muted" }, "প্রশ্ন লোড হয়নি। অ্যাপ আবার খুলে চেষ্টা করুন।")));
  return h("div", { class: "qa-qwrap" }, sw, body);
}
export const HAS_Q = new Set(["bn-gr", "bn-lit", "en-gr", "en-lit", "bd", "intl", "geo", "sci", "ict", "math", "mental", "moral"]);

/** The element that actually scrolls (page or an inner container), so a repaint can put the view back where it was. */
function scroller(el) {
  for (let e = el.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight) return e; }
  return document.scrollingElement || document.documentElement;
}

export function qaPanel(c) {
  const st = (c.ui.qa ||= { sub: "bn-gr", sort: "total", open: null, cell: null, view: "bcs" });
  const root = h("div", { class: "qa" });
  import("./qdata.js").then((D) => paint(D)).catch(() => root.replaceChildren(h("div", { class: "card" }, h("p", { class: "small muted" }, "ডেটা লোড হয়নি। অ্যাপ আবার খুলে চেষ্টা করুন।"))));

  function paint(D) {
    const sc = scroller(root), y = sc.scrollTop, restore = () => { sc.scrollTop = y; };
    const sub = D.SUBJECTS.find((s) => s.id === st.sub) || D.SUBJECTS[0];
    const rows = rank(sub, st.sort), max = Math.max(1, ...rows.map((r) => r.t)), idx = recentIdx(sub);
    const n = askedPapers(sub);
    root.replaceChildren(
      h("div", { class: "qa-subs", role: "tablist", "aria-label": "বিষয়" }, ...D.SUBJECTS.map((s) => h("button", { class: "chip-btn" + (s.id === sub.id ? " on" : ""), type: "button", role: "tab", "aria-selected": String(s.id === sub.id), on: { click: () => { st.sub = s.id; st.open = null; paint(D); } } }, s.name))),
      h("div", { class: "card qa-head" },
        h("div", null, h("b", null, sub.name), h("span", { class: "tiny muted" }, ` ${toBn(sub.marks)} নম্বর`)),
        h("div", { class: "small muted" }, `${toBn(n)}টি পরীক্ষায় মোট ${toBn(sub.total)} প্রশ্ন, গড়ে ${toBn(Math.round((sub.total / n) * 10) / 10)}টি`),
        h("div", { class: "seg", role: "tablist", "aria-label": "সাজানো" }, ...[["total", "মোট"], ["recent", `শেষ ${toBn(RECENT)}টি পরীক্ষা`]].map(([k, l]) => h("button", { type: "button", role: "tab", "aria-selected": String(st.sort === k), on: { click: () => { st.sort = k; paint(D); } } }, l)))),
      h("div", { class: "qa-list" }, ...rows.map((r) => {
        const open = st.open === r.n;
        return h("div", { class: "card qa-row" + (r.never ? " none" : "") },
          h("button", { class: "qa-main", type: "button", "aria-expanded": String(open), on: { click: () => { st.open = open ? null : r.n; paint(D); } } },
            h("span", { class: "qa-name" }, r.n),
            h("span", { class: "qa-num" }, toBn(r.t)),
            h("span", { class: "qa-bar" }, h("i", { style: `width:${(r.t / max) * 100}%` })),
            h("span", { class: "tiny muted qa-sub" }, r.never ? "এই ছকে কোনো প্রশ্ন আসেনি" : `শেষ ${toBn(RECENT)}টিতে ${toBn(r.recent)}`, r.rising ? h("b", { class: "qa-up" }, " সাম্প্রতিক বাড়ছে") : null)),
          open ? h("div", { class: "qa-grid", role: "list" }, ...D.PAPERS.map((p, i) => {
            const cnt = r.v[i], ok = HAS_Q.has(sub.id) && cnt > 0, sel = st.cell && st.cell.topic === r.n && st.cell.i === i;
            const kids = [h("small", null, toBn(p)), h("b", null, cnt == null ? "·" : cnt ? toBn(cnt) : "–")];
            const cls = "qa-cell" + (cnt == null ? " na" : cnt ? " has" : "") + (idx.includes(i) ? " rec" : "") + (sel && st.view !== "concept" ? " sel" : "");
            return ok ? h("button", { class: cls, type: "button", "aria-pressed": String(!!sel), "aria-label": `${p}তম বিসিএস, ${cnt}টি প্রশ্ন`, on: { click: () => { st.cell = { topic: r.n, i }; st.view = "bcs"; paint(D); } } }, ...kids)
              : h("span", { class: cls, role: "listitem", "aria-label": `${p}তম বিসিএস` }, ...kids);
          })) : null,
          open && HAS_Q.has(sub.id) ? questionBox(sub.id, r, D, st, () => paint(D), restore) : null);
      })),
      h("div", { class: "card qa-printcard" }, h("div", { class: "grow" }, h("b", null, "প্রিন্ট বই"), h("span", { class: "small muted", style: "display:block" }, "সব প্রশ্ন-উত্তর বিষয় ও টপিক ধরে একটি A4 বইয়ে। কাগজে পড়ার জন্য।")), h("button", { class: "btn small", type: "button", on: { click: () => { location.hash = "print"; } } }, "বই বানান")),
      h("p", { class: "tiny muted", style: "margin-top:14px" }, "৩৫তম–৫০তম বিসিএস প্রিলির হিসাব। * চিহ্নিত পরীক্ষা বিশেষ বিসিএস, শুধু সাধারণ অংশ; “·” মানে ওই পরীক্ষায় বিষয়টি ছিল না, “–” মানে প্রশ্ন আসেনি। প্রশ্ন-উত্তর সব বিষয়েই আছে (বাংলা লেখা ভাঙা ফন্ট থেকে উদ্ধার করা, তাই কোথাও বানান ভুল চোখে পড়লে মূল বইয়ের সঙ্গে মিলিয়ে নিন)। টপিকের ভাগ বইয়ের নিজস্ব, আপনার রুটিনের টপিকের সঙ্গে হুবহু না-ও মিলতে পারে।"));
    root.querySelector(".qa-subs .on")?.scrollIntoView?.({ inline: "center", block: "nearest" });
    restore(); requestAnimationFrame(restore);
  }
  return root;
}
