// "প্রিন্ট বই": প্রশ্ন বিশ্লেষণের সব প্রশ্ন-উত্তর বিষয় ও টপিক ধরে একটি A4 বইয়ে। কিছু সেভ হয় না, ডেটা js/qdata.js ও js/qb-*.js থেকে।
import { h } from "./ui.js";
import { toBn } from "./logic.js";
import { rank, RECENT, askedPapers } from "./qa-calc.js";
import { loadBank, HAS_Q } from "./qa.js";

const STAR = { 3: "★★★", 2: "★★", 1: "★" };
const bcs = (b) => toBn(parseInt(b));
const MM = 96 / 25.4; // px per mm, to estimate pages

function subjectNodes(sub, bank) {
  const rows = rank(sub, "total").filter((r) => r.t > 0);
  const n = askedPapers(sub);
  const nodes = [];
  nodes.push(h("header", { class: "bk-sh" },
    h("div", { class: "bk-sh-t" }, h("h2", null, sub.name), h("p", null, `${toBn(n)}টি প্রিলিতে মোট ${toBn(sub.total)}টি প্রশ্ন · গড়ে ${toBn(Math.round((sub.total / n) * 10) / 10)}টি`)),
    h("div", { class: "bk-sh-m" }, h("b", null, toBn(sub.marks)), h("span", null, "নম্বর"))));
  nodes.push(h("table", { class: "bk-tt" },
    h("caption", null, "কোন টপিক থেকে কত প্রশ্ন এসেছে (বেশি থেকে কম)"),
    h("thead", null, h("tr", null, h("th", null, "টপিক"), h("th", { class: "num" }, "মোট"), h("th", { class: "num" }, `শেষ ${toBn(RECENT)}টি`))),
    h("tbody", null, ...rows.map((r) => h("tr", null, h("td", null, r.n), h("td", { class: "num" }, toBn(r.t)), h("td", { class: "num" }, toBn(r.recent)))))));
  const cols = h("div", { class: "bk-cols" });
  let q = 0;
  for (const r of rows) {
    const cs = bank[r.n] || [];
    const have = cs.reduce((s, c) => s + c.i.length, 0);
    cols.append(h("h3", { class: "bk-th" }, h("span", { class: "grow" }, r.n), h("small", null, `${toBn(r.t)}টি`)));
    if (!cs.length) { cols.append(h("p", { class: "bk-miss" }, "এই টপিকের প্রশ্ন বইয়ে নেই।")); continue; }
    const ordered = cs.map((c, k) => ({ c, k })).sort((a, b) => (b.c.s || 0) - (a.c.s || 0) || a.k - b.k).map((x) => x.c);
    for (const c of ordered) {
      q += c.i.length;
      cols.append(h("section", { class: "bk-c" + (c.i.length > 9 ? " long" : "") },
        h("h4", null, h("span", { class: "bk-st" }, STAR[c.s] || "★"), " ", c.c || "একবার এসেছে এমন প্রশ্ন"),
        h("ol", null, ...c.i.map(([qq, a, b]) => h("li", { class: "bk-q" }, h("span", null, qq), " ", h("b", null, a), " ", h("small", null, `${bcs(b)}তম`)))),
        c.r ? h("p", { class: "bk-also" }, h("b", null, "Also read: "), c.r) : null));
    }
    if (have !== r.t) cols.dataset.mismatch = "1";
  }
  nodes.push(cols);
  return { nodes, q };
}

export function bookScreen({ ui, go }) {
  const st = (ui.book ||= { sel: null, cols: 2, size: "m" });
  const root = h("main", { class: "page page-print" });
  const book = h("article", { class: "book" });
  const info = h("p", { class: "small muted", "aria-live": "polite" }, "প্রশ্ন আনা হচ্ছে…");
  const ctl = h("div", { class: "card bk-ui no-print" });
  let D = null;

  const sel = () => new Set(st.sel || D.SUBJECTS.map((s) => s.id));
  function controls() {
    const on = sel();
    ctl.replaceChildren(
      h("div", { class: "bk-ui-h" }, h("button", { class: "btn small", type: "button", on: { click: () => go("tools/qa") } }, "‹ ফিরুন"), h("b", null, "প্রিন্ট বই")),
      h("p", { class: "small muted" }, "বিষয় বেছে নিন। বইয়ে প্রতিটি বিষয় নতুন পৃষ্ঠায় শুরু হবে, টপিক সাজানো থাকবে বেশি প্রশ্ন আসা থেকে কম আসার ক্রমে।"),
      h("div", { class: "qa-subs bk-subs" }, ...D.SUBJECTS.map((s) => h("button", { class: "chip-btn" + (on.has(s.id) ? " on" : ""), type: "button", "aria-pressed": String(on.has(s.id)), on: { click: () => { on.has(s.id) ? on.delete(s.id) : on.add(s.id); st.sel = [...on]; controls(); paint(); } } }, s.name))),
      h("div", { class: "bk-row" },
        h("div", { class: "seg", role: "group", "aria-label": "কলাম" }, ...[[2, "দুই কলাম"], [1, "এক কলাম"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(st.cols === k), "aria-selected": String(st.cols === k), on: { click: () => { st.cols = k; controls(); apply(); } } }, l))),
        h("div", { class: "seg", role: "group", "aria-label": "লেখার মাপ" }, ...[["s", "ছোট"], ["m", "মাঝারি"], ["l", "বড়"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(st.size === k), "aria-selected": String(st.size === k), on: { click: () => { st.size = k; controls(); apply(); } } }, l)))),
      info,
      h("button", { class: "btn primary bk-go", type: "button", on: { click: () => window.print() } }, "প্রিন্ট করুন / PDF সেভ করুন"),
      h("details", { class: "bk-help" }, h("summary", null, "কীভাবে এক ফাইলের PDF নেবেন"),
        h("ol", { class: "small" },
          h("li", null, "“প্রিন্ট করুন” চাপুন। ডায়ালগ খুললে Destination-এ “Save as PDF” (বা “PDF হিসেবে সেভ”) বাছুন।"),
          h("li", null, "Paper size: A4। Margins: Default বা None নয়। Scale: 100%।"),
          h("li", null, "“Headers and footers” বন্ধ করুন, নইলে পাতার মাথায় তারিখ ও লিংক ছাপা হবে।"),
          h("li", null, "“Background graphics” চালু রাখুন, নইলে রঙিন শিরোনাম-পট আসবে না।"),
          h("li", null, "দুই পাশে প্রিন্ট করলে কাগজ অর্ধেক লাগবে। প্রিন্ট দোকানে “Double side, long edge” বলুন।"))));
  }

  function apply() { book.className = `book bk-c${st.cols} bk-s-${st.size}`; pages(); }
  function pages() {
    const H = 270 * MM; let p = 0, q = 0;
    for (const s of book.querySelectorAll(".bk-sub")) { p += Math.max(1, Math.ceil(s.getBoundingClientRect().height / H - 0.05)); }
    q = book.querySelectorAll(".bk-q").length;
    info.textContent = q ? `${toBn(q)}টি প্রশ্ন, আনুমানিক ${toBn(p + 1)} পৃষ্ঠা (A4, প্রচ্ছদসহ)।` : "কোনো বিষয় বাছা নেই।";
  }

  async function paint() {
    const on = sel(), subs = D.SUBJECTS.filter((s) => on.has(s.id));
    info.textContent = "প্রশ্ন আনা হচ্ছে…";
    let banks;
    try { banks = await Promise.all(subs.map((s) => (HAS_Q.has(s.id) ? loadBank(s.id).then((B) => B[s.id] || {}) : {}))); }
    catch { info.textContent = "প্রশ্ন লোড হয়নি। ইন্টারনেট দেখে অ্যাপ আবার খুলে চেষ্টা করুন।"; return; }
    const total = subs.reduce((s, x) => s + x.total, 0);
    const parts = subs.map((s, i) => ({ s, ...subjectNodes(s, banks[i]) }));
    book.replaceChildren(
      h("section", { class: "bk-cover" },
        h("div", { class: "bk-cover-in" },
          h("p", { class: "bk-brand" }, "সোপানিকা · ধাপে ধাপে প্রস্তুতি"),
          h("h1", null, "বিসিএস প্রিলি", h("br"), "প্রশ্নব্যাংক"),
          h("p", { class: "bk-sub-t" }, `${toBn(35)}তম থেকে ${toBn(50)}তম বিসিএস · বিষয় ও টপিক অনুযায়ী প্রশ্ন-উত্তর`),
          h("p", { class: "bk-cover-n" }, h("b", null, toBn(total)), " প্রশ্ন · ", h("b", null, toBn(subs.length)), " বিষয়")),
        h("div", { class: "bk-toc" },
          h("h5", null, "এই বইয়ে"),
          h("table", null, h("tbody", null, ...subs.map((s) => h("tr", null, h("td", null, s.name), h("td", { class: "num" }, `${toBn(s.total)}টি প্রশ্ন`), h("td", { class: "num" }, `${toBn(s.marks)} নম্বর`)))))),
        h("div", { class: "bk-how" },
          h("h5", null, "কীভাবে পড়বেন"),
          h("ul", null,
            h("li", null, "প্রতিটি বিষয়ের শুরুতে টপিকের তালিকা আছে। যে টপিক থেকে বেশি প্রশ্ন এসেছে সেটা আগে পড়ুন।"),
            h("li", null, "ধারণার পাশের তারা মূল সংকলনের গুরুত্বের চিহ্ন: ", h("b", { class: "bk-st" }, "★★★"), " সবচেয়ে গুরুত্বপূর্ণ, ", h("b", { class: "bk-st" }, "★"), " তুলনায় কম। প্রতিটি টপিকে বেশি তারাওয়ালা ধারণা আগে আছে।"),
            h("li", null, "প্রতিটি প্রশ্নের পরে মোটা অক্ষরে উত্তর, শেষে ছোট করে কোন বিসিএসে এসেছে।"),
            h("li", null, h("b", null, "Also read"), " লাইনে ওই ধারণার সঙ্গে মিলিয়ে পড়ার বিষয় দেওয়া আছে।"))),
        h("p", { class: "bk-note" }, "বাংলা লেখা ভাঙা ফন্টের উৎস থেকে উদ্ধার করা। কোথাও বানান বা উত্তর নিয়ে সন্দেহ হলে মূল বই বা সরকারি উৎসের সঙ্গে মিলিয়ে নিন।")),
      ...parts.map((p) => h("section", { class: "bk-sub" }, ...p.nodes)));
    apply();
  }

  import("./qdata.js").then((m) => { D = m; controls(); root.append(ctl, book); return paint(); })
    .catch(() => root.replaceChildren(h("div", { class: "card" }, h("p", { class: "small muted" }, "ডেটা লোড হয়নি। অ্যাপ আবার খুলে চেষ্টা করুন।"))));
  return root;
}
