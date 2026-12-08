// "প্রশ্ন বিশ্লেষণ" tab: how many questions each topic gave in the 35th–50th BCS. Reference only, nothing here is saved.
import { h } from "./ui.js";
import { toBn } from "./logic.js";
import { rank, recentIdx, askedPapers, RECENT } from "./qa-calc.js";

const STAR = { 3: "★★★", 2: "★★", 1: "★" };
let bankP = null;
const loadBank = () => (bankP ||= import("./qbank.js").then((m) => m.BANK).catch((e) => { bankP = null; throw e; }));

/** Concepts of one topic with their past questions: tap a concept to open it. */
function questionList(sid, topic) {
  const box = h("div", { class: "qa-q" }, h("p", { class: "small muted" }, "প্রশ্ন আনা হচ্ছে…"));
  loadBank().then((B) => {
    const cs = B[sid]?.[topic] || [];
    box.replaceChildren(...cs.map((c, k) => h("details", { class: "qa-c", open: k === 0 && cs.length === 1 ? "" : null },
      h("summary", null, h("span", { class: "qa-star s" + c.s }, STAR[c.s] || "★"), h("span", { class: "grow" }, c.c || "একবার এসেছে এমন প্রশ্ন"), h("span", { class: "tiny muted" }, `${toBn(c.i.length)}টি`)),
      h("ol", { class: "qa-qs" }, ...c.i.map(([q, a, b]) => h("li", null, h("span", { class: "qa-qt" }, q), h("b", { class: "qa-ans" }, a), h("span", { class: "tiny muted" }, ` ${b} BCS`)))),
      c.r ? h("p", { class: "tiny qa-also" }, h("b", null, "Also read: "), c.r) : null)));
  }).catch(() => box.replaceChildren(h("p", { class: "small muted" }, "প্রশ্ন লোড হয়নি। অ্যাপ আবার খুলে চেষ্টা করুন।")));
  return box;
}
const HAS_Q = new Set(["en-gr", "en-lit"]);

export function qaPanel(c) {
  const st = (c.ui.qa ||= { sub: "bn-gr", sort: "total", open: null });
  const root = h("div", { class: "qa" });
  import("./qdata.js").then((D) => paint(D)).catch(() => root.replaceChildren(h("div", { class: "card" }, h("p", { class: "small muted" }, "ডেটা লোড হয়নি। অ্যাপ আবার খুলে চেষ্টা করুন।"))));

  function paint(D) {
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
          open && HAS_Q.has(sub.id) ? h("div", { class: "qa-qwrap" }, questionList(sub.id, r.n)) : null,
          open ? h("div", { class: "qa-grid", role: "list" }, ...D.PAPERS.map((p, i) => h("span", { class: "qa-cell" + (r.v[i] == null ? " na" : r.v[i] ? " has" : "") + (idx.includes(i) ? " rec" : ""), role: "listitem", "aria-label": `${p}তম বিসিএস` }, h("small", null, toBn(p)), h("b", null, r.v[i] == null ? "·" : r.v[i] ? toBn(r.v[i]) : "–")))) : null);
      })),
      h("p", { class: "tiny muted", style: "margin-top:14px" }, "সূত্র: P2A Topic-wise Question Count (৩৫তম–৫০তম বিসিএস)। * চিহ্নিত পরীক্ষা বিশেষ বিসিএস, শুধু সাধারণ অংশ; “·” মানে ওই পরীক্ষায় বিষয়টি ছিল না, “–” মানে প্রশ্ন আসেনি। প্রশ্ন-উত্তর আপাতত শুধু English Grammar ও English Literature-এ আছে (P2A Last Minute Suggestion থেকে)। টপিকের ভাগ বইয়ের নিজস্ব, আপনার রুটিনের টপিকের সঙ্গে হুবহু না-ও মিলতে পারে।"));
    root.querySelector(".qa-subs .on")?.scrollIntoView?.({ inline: "center", block: "nearest" });
  }
  return root;
}
