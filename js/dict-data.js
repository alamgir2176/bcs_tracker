// Dictionary rules. Local words: the 333 GRE words plus the person's own saved words ("আমার শব্দ" deck).
// Online lookup (free, no key): English definitions, synonyms, antonyms and an example from dictionaryapi.dev; a machine
// Bangla meaning from MyMemory. Both are reached only when the person asks, and everything is optional (offline still works).
import { VOCAB } from "./vocab333.js";
import { dayKey } from "./logic.js";

export const MY_DECK = "my-words";
export const API_EN = "https://api.dictionaryapi.dev/api/v2/entries/en/";
export const API_WK = "https://en.wiktionary.org/api/rest_v1/page/definition/";
export const API_DM = "https://api.datamuse.com/words?max=10&";
export const API_GT = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=bn&dt=t&dt=bd&q=";
export const API_BN = "https://api.mymemory.translated.net/get?langpair=en|bn&q=";
export const isLatinWord = (q) => /^[A-Za-z][A-Za-z' -]{0,39}$/.test(String(q).trim());

const split = (s) => String(s || "").split(/[,;،]/).map((x) => x.trim()).filter(Boolean);

/** Reverse of greBack(): card back text → fields. */
export function parseBack(back) {
  const out = { bn: "", pos: "", def: "", syn: [], ant: [], ex: "" };
  const [head = "", ...rest] = String(back).split("\n");
  const m = /^(.*?)(?:\s*\(([^)]*)\))?$/.exec(head.trim());
  out.bn = (m && m[1] || "").replace(/^—$/, ""); out.pos = (m && m[2]) || "";
  for (const l of rest) {
    let x;
    if ((x = /^সমার্থক:\s*(.*)$/.exec(l))) out.syn = split(x[1]);
    else if ((x = /^বিপরীত:\s*(.*)$/.exec(l))) out.ant = split(x[1]);
    else if ((x = /^সংজ্ঞা:\s*(.*)$/.exec(l))) out.def = x[1];
    else out.ex = l.replace(/^[“"]|[”"]$/g, "");
  }
  return out;
}

export function localEntries(state) {
  const list = VOCAB.map(([word, pos, bn, syn, ant, ex]) => ({ word, pos, bn, syn: split(syn), ant: split(ant), ex, def: "", src: "gre" }));
  for (const c of state.cards || []) if (c.deck === MY_DECK) list.push({ word: c.front, ...parseBack(c.back), src: "mine" });
  return list;
}

/** Best matches first: exact, word starts with, word contains, then Bangla meaning or synonym contains. */
export function searchLocal(entries, q, limit = 40) {
  const s = String(q).trim().toLowerCase();
  if (!s) return [];
  const rank = (e) => {
    const w = e.word.toLowerCase();
    if (w === s) return 0; if (w.startsWith(s)) return 1; if (w.includes(s)) return 2;
    if (e.bn.toLowerCase().includes(s)) return 3; if (e.syn.some((x) => x.toLowerCase() === s) || e.ant.some((x) => x.toLowerCase() === s)) return 4;
    return 9;
  };
  return entries.map((e) => [rank(e), e]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || a[1].word.localeCompare(b[1].word)).slice(0, limit).map(([, e]) => e);
}

/** dictionaryapi.dev JSON → { word, phonetic, meanings:[{pos, defs:[{def, ex}]}], syn, ant } (or null). */
export function parseOnline(json) {
  if (!Array.isArray(json) || !json.length) return null;
  const syn = new Set(), ant = new Set(), meanings = [];
  let phonetic = "";
  for (const e of json.slice(0, 3)) {
    phonetic ||= String(e.phonetic || (e.phonetics || []).map((p) => p.text).find(Boolean) || "");
    for (const m of (e.meanings || []).slice(0, 6)) {
      (m.synonyms || []).forEach((x) => syn.add(x)); (m.antonyms || []).forEach((x) => ant.add(x));
      const defs = (m.definitions || []).slice(0, 3).map((d) => { (d.synonyms || []).forEach((x) => syn.add(x)); (d.antonyms || []).forEach((x) => ant.add(x)); return { def: String(d.definition || ""), ex: String(d.example || "") }; }).filter((d) => d.def);
      if (defs.length) meanings.push({ pos: String(m.partOfSpeech || ""), defs });
    }
  }
  if (!meanings.length) return null;
  return { word: String(json[0].word || ""), phonetic, meanings, syn: [...syn].slice(0, 12), ant: [...ant].slice(0, 12) };
}

const strip = (s) => String(s ?? "").replace(/<[^>]*>/g, "").replace(/&(amp|quot|lt|gt|#39);/g, (m, k) => ({ amp: "&", quot: '"', lt: "<", gt: ">", "#39": "'" }[k])).replace(/\s+/g, " ").trim();

/** Wiktionary REST JSON → same shape as parseOnline (no synonyms there). */
export function parseWiktionary(json) {
  const en = json?.en;
  if (!Array.isArray(en)) return null;
  const meanings = en.slice(0, 5).map((m) => ({ pos: String(m.partOfSpeech || "").toLowerCase(), defs: (m.definitions || []).slice(0, 3).map((d) => ({ def: strip(d.definition), ex: strip((d.examples || [])[0]) })).filter((d) => d.def) })).filter((m) => m.defs.length);
  return meanings.length ? { word: "", phonetic: "", meanings, syn: [], ant: [] } : null;
}

/** Keep short, word-like entries only (Wiktionary mixes in notes like "see Combined forms"); at most 8. */
export const tidy = (list) => [...new Set(list.map((x) => String(x).trim()).filter((x) => x && x.length <= 22 && x.split(/\s+/).length <= 2 && !/[()"=\d]/.test(x)))].slice(0, 8);

async function get(url, f) {
  const r = await f(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("http " + r.status);
  return r.json();
}

/** Four independent free sources, so one being down does not lose the rest: definitions (dictionaryapi.dev, else Wiktionary)
 *  and synonyms/antonyms (also Datamuse). Returns null when nothing knows the word; throws only when every source failed. */
export async function fetchOnline(word, f = fetch) {
  const w = encodeURIComponent(word.trim().toLowerCase());
  const [a, b, s, n] = await Promise.allSettled([get(API_EN + w, f), get(API_WK + w, f), get(API_DM + "rel_syn=" + w, f), get(API_DM + "rel_ant=" + w, f)]);
  if ([a, b, s, n].every((x) => x.status === "rejected")) {
    const err = new Error("offline");
    err.details = [["অভিধান", a], ["উইকশনারি", b], ["সমার্থক", s], ["বিপরীত", n]].map(([k, x]) => `${k}: ${String(x.reason?.message || x.reason).slice(0, 60)}`);
    throw err;
  }
  const ok = (x) => (x.status === "fulfilled" ? x.value : null);
  const en = parseOnline(ok(a)) || parseWiktionary(ok(b)) || { word: "", phonetic: "", meanings: [], syn: [], ant: [] };
  const words = (x) => (Array.isArray(ok(x)) ? ok(x).map((y) => String(y.word || "")).filter(Boolean) : []);
  en.syn = tidy([...en.syn, ...words(s)]);
  en.ant = tidy([...en.ant, ...words(n)]);
  return en.meanings.length || en.syn.length || en.ant.length ? en : null;
}

const hasBn = (s) => /[\u0980-\u09FF]/.test(String(s));

/** Google's free translate endpoint → "মূল অর্থ, বিকল্প, বিকল্প" (Bangla letters only). */
export function parseGt(j) {
  const main = (Array.isArray(j?.[0]) ? j[0] : []).map((x) => x?.[0]).filter(Boolean).join("").trim();
  const alts = [];
  for (const g of Array.isArray(j?.[1]) ? j[1] : []) for (const t of (g?.[1] || []).slice(0, 3)) alts.push(String(t));
  return [...new Set([main, ...alts].filter((x) => x && hasBn(x)))].slice(0, 4).join(", ").slice(0, 80);
}

/** Machine translation, only a hint the person can edit: Google's free endpoint first (several meanings), MyMemory as backup. */
export async function fetchBn(word, f = fetch) {
  const q = encodeURIComponent(word.trim().toLowerCase());
  try { const r = await f(API_GT + q); if (r.ok) { const t = parseGt(await r.json()); if (t) return t; } } catch { /* try the backup */ }
  const r = await f(API_BN + q);
  if (!r.ok) throw new Error("http " + r.status);
  const j = await r.json(), t = String(j?.responseData?.translatedText || "").trim();
  if (!t || Number(j.responseStatus) !== 200 || !hasBn(t) || /MYMEMORY|QUERY LENGTH/i.test(t)) return "";
  return t.slice(0, 80);
}

/** Card back text; stays under the card limit by trimming the long parts. */
export function buildBack({ bn = "", pos = "", def = "", syn = [], ant = [], ex = "" }) {
  const lines = [`${bn.trim().slice(0, 80) || "—"}${pos ? ` (${pos})` : ""}`];
  if (def) lines.push("সংজ্ঞা: " + def.slice(0, 130));
  if (syn.length) lines.push("সমার্থক: " + syn.slice(0, 6).join(", "));
  if (ant.length) lines.push("বিপরীত: " + ant.slice(0, 6).join(", "));
  if (ex) lines.push(`“${ex.slice(0, 100)}”`);
  return lines.join("\n").slice(0, 400);
}

export const hasCard = (state, word) => (state.cards || []).some((c) => String(c.front).trim().toLowerCase() === String(word).trim().toLowerCase());

/** Save into the "আমার শব্দ" deck (fixed id, so devices share one deck). Returns the card or null. */
export function saveWord(state, entry, now = Date.now()) {
  const word = String(entry.word || "").trim().slice(0, 80);
  if (!word || hasCard(state, word) || (state.cards || []).length >= 2500) return null;
  if (!Array.isArray(state.decks)) state.decks = [];
  if (!state.cards) state.cards = [];
  if (!state.decks.some((d) => d.id === MY_DECK)) state.decks.push({ id: MY_DECK, title: "আমার শব্দ", createdAt: now });
  const card = { id: "mw-" + word.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) + "-" + Math.random().toString(36).slice(2, 6), deck: MY_DECK, front: word, back: buildBack(entry), box: 0, due: dayKey(now), reps: 0, lapses: 0, createdAt: now };
  state.cards.push(card);
  return card;
}
