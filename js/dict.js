// "অভিধান" tab. Local words work offline; an online lookup adds English definitions, synonyms, antonyms and a machine Bangla hint.
import { h, icon, toast } from "./ui.js";
import * as D from "./dict-data.js";

const CK = "sopanika-dict-cache";
function cacheGet(w) { try { return (JSON.parse(localStorage.getItem(CK) || "{}"))[w] || null; } catch { return null; } }
function cachePut(w, v) { try { const o = JSON.parse(localStorage.getItem(CK) || "{}"); o[w] = v; const k = Object.keys(o); for (const x of k.slice(0, Math.max(0, k.length - 150))) delete o[x]; localStorage.setItem(CK, JSON.stringify(o)); } catch { /* storage unavailable */ } }

/** Reads the word aloud with the phone's own speech engine: works offline, sends nothing anywhere. */
function say(word) {
  if (!("speechSynthesis" in window)) { toast("এই ব্রাউজারে উচ্চারণ শোনা যায় না"); return; }
  const u = new SpeechSynthesisUtterance(word); u.lang = "en-US"; u.rate = 0.85;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

/** One short line saying where the connection breaks: our own site, each outside host without CORS, and policy blocks. */
async function diagnose() {
  const ping = async (url, opt) => { try { await fetch(url, opt); return "ঠিক"; } catch { return "ব্যর্থ"; } };
  const own = await ping("sw.js", { cache: "no-store" });
  const hosts = [["অভিধান", D.API_EN + "test"], ["উইকশনারি", D.API_WK + "test"], ["ডেটামিউজ", D.API_DM + "rel_syn=test"]];
  const out = await Promise.all(hosts.map(async ([k, u]) => `${k} ${await ping(u, { mode: "no-cors" })}`));
  return `নিজের সাইট ${own} · ${out.join(" · ")}`;
}

export function dictPanel(c) {
  const root = h("div", { class: "dict" });
  const entries = D.localEntries(c.state);
  const input = h("input", { class: "input", type: "search", placeholder: "ইংরেজি বা বাংলা শব্দ লিখুন", "aria-label": "শব্দ খুঁজুন", autocomplete: "off", autocapitalize: "none", spellcheck: "false", value: c.ui.dictQ || "" });
  const list = h("div", { class: "dict-list" }), detail = h("div", { class: "dict-detail" });
  const chips = (arr) => arr.length ? h("span", { class: "dict-chips" }, ...arr.map((w) => h("button", { type: "button", class: "chip-btn", on: { click: () => { input.value = w; run(); } } }, w))) : null;

  const violations = [];
  const onViolation = (ev) => { if (violations.length < 5) violations.push(String(ev.blockedURI || "").slice(0, 50)); };
  document.addEventListener("securitypolicyviolation", onViolation);

  async function open(word, local) {
    violations.length = 0;
    list.replaceChildren(); c.ui.dictQ = word;
    const key = word.toLowerCase();
    const card = h("div", { class: "card dict-card" }), net = h("div", { class: "dict-net" });
    const bnIn = h("input", { class: "input", value: local?.bn || "", placeholder: "বাংলা অর্থ (নিজে লিখতে পারেন)", maxLength: 80, "aria-label": "বাংলা অর্থ" });
    const data = { word, pos: local?.pos || "", def: local?.def || "", syn: [...(local?.syn || [])], ant: [...(local?.ant || [])], ex: local?.ex || "" };
    const saveRow = h("div", { class: "row", style: "margin-top:10px" });
    const paintSave = () => saveRow.replaceChildren(D.hasCard(c.state, word) ? h("span", { class: "pill accent" }, "ফ্ল্যাশকার্ডে আছে") :
      h("button", { class: "btn primary", type: "button", on: { click: () => { c.commit(() => { D.saveWord(c.state, { ...data, bn: bnIn.value }); }); toast("আমার শব্দে রাখা হলো"); } } }, "ফ্ল্যাশকার্ডে রাখুন"));
    const ph = h("span", { class: "dict-ph" }, cacheGet(key)?.en?.phonetic || "");
    card.append(...[h("div", { class: "dict-word" }, h("b", null, word), local?.pos ? h("span", { class: "tiny muted" }, local.pos) : null, ph,
        h("button", { class: "dict-say", type: "button", "aria-label": "উচ্চারণ শুনুন", on: { click: () => say(word) } }, icon("speaker", 20))),
      local ? h("div", { class: "dict-bn" }, local.bn) : null,
      local?.syn.length ? h("div", { class: "dict-row" }, h("i", { class: "syn" }, "সমার্থক"), chips(local.syn)) : null,
      local?.ant.length ? h("div", { class: "dict-row" }, h("i", { class: "ant" }, "বিপরীত"), chips(local.ant)) : null,
      local?.ex ? h("em", { class: "fc-ex" }, `“${local.ex}”`) : null, net].filter(Boolean));
    if (!local?.bn) card.append(h("div", { class: "tiny muted", style: "margin-top:8px" }, "বাংলা অর্থ (সংশোধন করে নিন):"), bnIn); else card.append(bnIn);
    bnIn.hidden = !!local?.bn;
    card.append(saveRow);
    detail.replaceChildren(card); paintSave();
    if (!D.isLatinWord(word)) return;
    const cached = cacheGet(key);
    const apply = (en, bn) => {
      net.replaceChildren();
      if (!en) net.append(h("p", { class: "small muted" }, "অনলাইন অভিধানে এই শব্দ পাওয়া যায়নি। বানান দেখুন।"));
      else {
        if (en.phonetic) ph.textContent = en.phonetic;
        for (const m of en.meanings) net.append(h("div", { class: "dict-mean" }, h("span", { class: "pill" }, m.pos), ...m.defs.map((d) => h("div", { class: "dict-def" }, d.def, d.ex ? h("em", { class: "fc-ex" }, `“${d.ex}”`) : null))));
        const s = en.syn.filter((x) => !data.syn.includes(x)), a = en.ant.filter((x) => !data.ant.includes(x));
        if (s.length) net.append(h("div", { class: "dict-row" }, h("i", { class: "syn" }, "সমার্থক"), chips(s)));
        if (a.length) net.append(h("div", { class: "dict-row" }, h("i", { class: "ant" }, "বিপরীত"), chips(a)));
        const m0 = en.meanings[0];
        if (m0) { data.def ||= m0.defs[0].def; data.pos ||= m0.pos; data.ex ||= m0.defs.find((d) => d.ex)?.ex || ""; }
        data.syn = [...new Set([...data.syn, ...en.syn])].slice(0, 8); data.ant = [...new Set([...data.ant, ...en.ant])].slice(0, 8);
      }
      if (!local?.bn && bn) { bnIn.value ||= bn; bnIn.hidden = false; net.append(h("p", { class: "tiny muted" }, "বাংলা অর্থ যন্ত্র-অনুবাদ: ভুল থাকতে পারে, যাচাই করে নিন।")); }
    };
    if (cached) { apply(cached.en, cached.bn); return; }
    net.append(h("p", { class: "small muted" }, "অনলাইনে সংজ্ঞা আনা হচ্ছে…"));
    try {
      const [en, bn] = await Promise.all([D.fetchOnline(word), local?.bn ? "" : D.fetchBn(word).catch(() => "")]);
      cachePut(key, { en, bn }); if (c.ui.dictQ === word) apply(en, bn);
    } catch (e) {
      await new Promise((r) => setTimeout(r, 150));   // policy-violation events arrive a moment after the failed fetch
      const probe = await diagnose();
      const blocked = violations.length > 0;
      net.replaceChildren(h("p", { class: "small muted" }, blocked ? "অ্যাপের নিরাপত্তা নীতি অনলাইন অভিধান আটকেছে। অ্যাপটি পুরোপুরি বন্ধ করে আবার খুলুন (দরকার হলে ব্রাউজারের ট্যাব রিফ্রেশ করুন)।" : "অনলাইন অভিধানের সাথে সংযোগ হয়নি (ইন্টারনেট নেই, বা সাময়িক সমস্যা)।"),
        h("p", { class: "tiny muted" }, probe + (blocked ? " · আটকানো: " + violations.slice(0, 2).join(", ") : "")), blocked ? h("button", { class: "btn primary small", type: "button", on: { click: () => location.reload() } }, "অ্যাপ রিলোড করুন") : h("button", { class: "btn small", type: "button", on: { click: () => open(word, local) } }, "আবার চেষ্টা"));
      bnIn.hidden = false;
    }
  }

  function run() {
    const q = input.value.trim(); c.ui.dictQ = q; detail.replaceChildren();
    if (!q) { list.replaceChildren(h("p", { class: "small muted" }, `${c.state.cards.filter((x) => x.deck === D.MY_DECK).length ? "আপনার সংরক্ষিত শব্দসহ " : ""}${entries.length}টা শব্দ অফলাইনে আছে। অন্য ইংরেজি শব্দ লিখলে অনলাইনে খোঁজা যাবে।`)); return; }
    const found = D.searchLocal(entries, q), rows = found.map((e) => h("button", { class: "dict-hit", type: "button", on: { click: () => { input.value = e.word; open(e.word, e); } } }, h("b", null, e.word), h("span", { class: "tiny muted" }, e.pos), h("span", { class: "muted small grow" }, e.bn)));
    if (D.isLatinWord(q) && !found.some((e) => e.word.toLowerCase() === q.toLowerCase())) rows.push(h("button", { class: "dict-hit online", type: "button", on: { click: () => open(q, null) } }, icon("search", 16), h("span", { class: "grow" }, `“${q}” অনলাইনে খুঁজুন`), h("span", { class: "tiny muted" }, "সংজ্ঞা · সমার্থক")));
    list.replaceChildren(...(rows.length ? rows : [h("p", { class: "small muted" }, "অফলাইনে মেলেনি। ইংরেজি শব্দ হলে লিখে অনলাইনে খুঁজুন।")]));
  }
  input.addEventListener("input", run);
  input.addEventListener("keydown", (e) => { if (e.key !== "Enter") return; const q = input.value.trim(), f = D.searchLocal(entries, q); const ex = f.find((x) => x.word.toLowerCase() === q.toLowerCase()); if (ex) open(ex.word, ex); else if (D.isLatinWord(q)) open(q, null); else if (f[0]) open(f[0].word, f[0]); });
  const clearBtn = h("button", { class: "btn ghost small", type: "button", on: { click: () => { try { localStorage.removeItem(CK); } catch { /* none */ } toast("খোঁজা শব্দের ক্যাশ মুছেছে"); } } }, "ক্যাশ মুছুন");
  root.append(h("div", { class: "card" }, input), list, detail,
    h("p", { class: "tiny muted", style: "margin-top:14px" }, "যা খুঁজবেন তা শুধু এই ফোনে থাকে, আপনার ক্লাউড ডেটায় যায় না। ক্লাউডে (সিঙ্ক) শুধু সেটাই যায়, যা আপনি “ফ্ল্যাশকার্ডে রাখুন” চেপে রাখবেন। ", clearBtn));
  run();
  return root;
}
