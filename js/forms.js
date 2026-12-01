// One form for every kind of result: a routine exam, the weekly model test, a subject test, or another job's exam.
// Only the obtained marks are required. Everything else is optional and tucked away so entry stays fast.

import { h, clear, openModal, toast } from "./ui.js";
import * as L from "./logic.js";
import * as S from "./store.js";
import { BLUEPRINT, PRELIM_TOTAL } from "./blueprint.js";

const { toBn } = L;
const str = (v) => (v == null || v === "" ? "" : String(v));

const KINDS = [
  ["model", "মডেল টেস্ট"],
  ["subject", "বিষয়ভিত্তিক"],
  ["other", "অন্য চাকরির পরীক্ষা"],
  ["routine", "রুটিনের পরীক্ষা"],
];

/**
 * opts: { exam?, attempt? (edit a routine attempt), test? (edit a test), type? }
 * app:  { state(), commit(fn), tagWrong(exam, attempt) }
 */
export function openResultForm(app, opts = {}) {
  const editingAttempt = opts.attempt || null;
  const editingTest = opts.test || null;
  const existing = editingAttempt || editingTest;
  const fixedExam = opts.exam || null;
  const lockKind = !!existing || !!fixedExam;
  let kind = editingAttempt || fixedExam ? "routine" : editingTest ? editingTest.type : opts.type || "model";
  let vals = {};
  let close = () => {};

  const todayKey = L.dayKey(Date.now());

  function atFromDate(value) {
    if (existing && value === L.dayKey(existing.at)) return existing.at;
    if (!value || value === todayKey) return Date.now();
    const [y, m, d] = value.split("-").map(Number);
    return Math.min(Date.now(), new Date(y, m - 1, d, 12, 0, 0).getTime());
  }

  function build(container) {
    const state = app.state();
    clear(container);
    const src = vals.__fromUser ? vals : existing || {};
    const pick = (k) => (src[k] !== undefined ? src[k] : "");

    const err = h("div", { class: "err", role: "alert" });
    const note = h("div", { class: "tiny muted", style: "margin-top:6px;min-height:1.2em" });
    let outTouched = !!existing || !!vals.__outTouched;
    let scoreManual = !!existing || !!vals.__scoreManual;

    // ---- kind-specific inputs
    let examSel = null, subjSel = null, nameInp = null;
    if (kind === "routine" && !fixedExam && !(editingAttempt)) {
      examSel = h("select", { class: "input" });
      for (const r of state.routines.filter((x) => !x.archived)) {
        const grp = h("optgroup", { label: r.name });
        for (const e of L.routineExams(state, r.id)) grp.append(h("option", { value: e.id, selected: vals.examId === e.id }, e.name));
        examSel.append(grp);
      }
    }
    if (kind === "subject") {
      subjSel = h("select", { class: "input" }, BLUEPRINT.map((s) => h("option", { value: s.id, selected: (src.subject || vals.subject) === s.id }, s.name)));
    }
    if (kind === "other") {
      nameInp = h("input", { class: "input", maxlength: "60", placeholder: "যেমন: ব্যাংক প্রিলি (ঐচ্ছিক)", value: str(src.name) });
    }

    // ---- main inputs
    const numInput = (k, extra = {}) => h("input", { class: "input", type: "number", inputMode: "decimal", step: "any", value: str(pick(k)), ...extra });
    const score = numInput("score");
    const outOf = numInput("outOf", { min: "1" });
    const right = numInput("right", { min: "0", step: "1", inputMode: "numeric" });
    const wrong = numInput("wrong", { min: "0", step: "1", inputMode: "numeric" });
    const skip = numInput("skipped", { min: "0", step: "1", inputMode: "numeric" });
    const timeMin = numInput("timeMin", { min: "1" });
    const cutoff = numInput("cutoff", { min: "0" });
    const rank = numInput("rank", { min: "1", step: "1", inputMode: "numeric" });
    const examinees = numInput("examinees", { min: "1", step: "1", inputMode: "numeric" });
    const neg = h("input", { type: "checkbox", checked: src.neg !== undefined && src.neg !== "" ? !!src.neg : kind !== "other" });
    const dateInp = h("input", { class: "input", type: "date", max: todayKey, value: existing ? L.dayKey(existing.at) : vals.date || todayKey });

    // ---- per-subject marks for a model test (optional)
    const subjInputs = {};
    const bySubjectSrc = (existing && existing.bySubject) || vals.bySubject || {};
    const subjectGrid = h("div", { class: "grid2" }, BLUEPRINT.map((s) => {
      const inp = h("input", { class: "input", type: "number", inputMode: "decimal", step: "any", min: "0", max: String(s.marks), value: str(bySubjectSrc[s.id]) });
      subjInputs[s.id] = inp;
      return h("label", { class: "field" }, `${s.short} (${toBn(s.marks)})`, inp);
    }));

    // ---- prefill of "out of" (never borrowed from another exam)
    let prefillText = "";
    function suggestion() {
      if (kind === "routine") {
        const id = fixedExam ? fixedExam.id : examSel ? examSel.value : editingAttempt ? editingAttempt.examId : null;
        return id ? S.lastOutOf(state, id) : "";
      }
      return S.suggestTestOutOf(state, kind, subjSel ? subjSel.value : null);
    }
    function refreshOutOf() {
      if (outTouched) return;
      const v = suggestion();
      outOf.value = str(v);
      prefillText = v === "" ? "" : kind === "model" ? "মডেল টেস্ট ২০০ নম্বরের ধরা হয়েছে, অন্য হলে বদলান।" : "এই ধরনের আগের মোট বসেছে, অন্য হলে বদলান।";
      hint.textContent = prefillText || defaultHint;
    }
    const defaultHint = "“কতর মধ্যে” না জানলে ফাঁকা রাখুন, শুধু প্রাপ্ত নম্বরেই জমা হবে। পরে “মোট যোগ করুন” দিয়ে বসাতে পারবেন।";
    const hint = h("p", { class: "tiny muted", style: "margin-top:6px" }, defaultHint);

    // ---- live calculation
    function recompute() {
      const rr = right.value, ww = wrong.value, ss = skip.value;
      if (rr !== "" && ww !== "") {
        const netv = Number(rr) - (neg.checked ? Number(ww) * 0.5 : 0);
        score.value = String(netv);
        if (ss !== "") {
          const total = Number(rr) + Number(ww) + Number(ss);
          outOf.value = String(total);
          note.textContent = `নেট ${L.formatMarks(netv)} / মোট ${toBn(total)}, নির্ভুলতা ${L.pctText(Number(rr) / Math.max(1, Number(rr) + Number(ww)))}`;
        } else {
          note.textContent = `নেট ${L.formatMarks(netv)}। “ছেড়েছি” দিলে মোটও নিজে বের হবে।`;
        }
      } else {
        note.textContent = "";
        sumSubjects();
      }
    }
    function sumSubjects() {
      if (kind !== "model" || scoreManual) return;
      if (right.value !== "" && wrong.value !== "") return;
      const vs = Object.values(subjInputs).map((i) => i.value).filter((v) => v !== "");
      if (vs.length) score.value = String(vs.reduce((a, b) => a + Number(b), 0));
    }
    score.addEventListener("input", () => { scoreManual = true; });
    outOf.addEventListener("input", () => { outTouched = true; hint.textContent = defaultHint; });
    [right, wrong, skip].forEach((i) => i.addEventListener("input", recompute));
    neg.addEventListener("change", recompute);
    Object.values(subjInputs).forEach((i) => i.addEventListener("input", () => { scoreManual = false; sumSubjects(); }));
    if (examSel) examSel.addEventListener("change", refreshOutOf);
    if (subjSel) subjSel.addEventListener("change", refreshOutOf);
    if (!existing && vals.outOf === undefined) refreshOutOf();
    else if (vals.__fromUser) outOf.value = str(vals.outOf);

    function collect() {
      const bySubject = {};
      for (const [id, inp] of Object.entries(subjInputs)) if (inp.value !== "") bySubject[id] = inp.value;
      return {
        __fromUser: true, __outTouched: outTouched, __scoreManual: scoreManual,
        score: score.value, outOf: outOf.value, right: right.value, wrong: wrong.value, skipped: skip.value,
        neg: neg.checked, timeMin: timeMin.value, cutoff: cutoff.value, rank: rank.value, examinees: examinees.value,
        date: dateInp.value, name: nameInp ? nameInp.value : vals.name || "",
        subject: subjSel ? subjSel.value : vals.subject, examId: examSel ? examSel.value : vals.examId,
        bySubject,
      };
    }

    function submit(ev) {
      ev.preventDefault();
      const v = collect();
      const at = atFromDate(v.date);
      const state2 = app.state();
      let res = null;
      let exam = fixedExam;
      app.commit(() => {
        if (kind === "routine") {
          const examId = fixedExam ? fixedExam.id : editingAttempt ? editingAttempt.examId : v.examId;
          exam = state2.exams.find((e) => e.id === examId) || fixedExam;
          res = editingAttempt ? S.editAttempt(state2, editingAttempt.id, v, at) : S.addAttempt(state2, { ...v, examId }, null, at);
        } else {
          res = editingTest ? S.editTest(state2, editingTest.id, { ...v, type: kind }, at) : S.addTest(state2, { ...v, type: kind }, at);
        }
      });
      if (res.error) { err.textContent = res.error; return; }
      close();
      const rec = res.attempt || res.test;
      if (existing) { toast("সংরক্ষণ হলো"); return; }
      if (rec.outOf == null && kind !== "model") {
        toast("জমা হলো। “কতর মধ্যে” না থাকায় শতাংশ দেখানো যাচ্ছে না", {
          label: "মোট যোগ করুন",
          run: () => openResultForm(app, kind === "routine" ? { exam, attempt: rec } : { test: rec }),
        });
      } else if (kind === "routine" && exam) {
        toast("পরীক্ষার হিসাব জমা হলো", { label: "ভুল টপিক বাছুন", run: () => app.tagWrong(exam, rec) });
      } else {
        toast("জমা হলো");
      }
    }

    const hasOptional = !!existing && ["right", "wrong", "timeMin", "cutoff", "rank", "bySubject"].some((k) => existing[k] != null && existing[k] !== "");
    const title = existing ? "ফল সম্পাদনা" : fixedExam ? `${fixedExam.name}: পরীক্ষা দিলাম` : "ফল জমা দিন";

    const form = h("form", { on: { submit } },
      h("h2", null, title),
      lockKind ? (existing && editingTest ? h("p", { class: "small muted" }, L.TEST_LABEL[kind]) : null)
        : h("div", { class: "chips", style: "padding:8px 0 0" }, KINDS.map(([k, label]) =>
          h("button", { class: "chip-btn", type: "button", "aria-pressed": kind === k ? "true" : "false",
            on: { click: () => { vals = collect(); delete vals.__outTouched; vals.outOf = undefined; kind = k; build(container); } } }, label))),
      kind === "routine" && examSel ? h("label", { class: "field" }, "কোন পরীক্ষা", examSel) : null,
      subjSel ? h("label", { class: "field" }, "বিষয়", subjSel) : null,
      nameInp ? h("label", { class: "field" }, "পরীক্ষার নাম", nameInp) : null,
      h("p", { class: "small muted", style: "margin-top:8px" }, kind === "other" ? "শুধু প্রাপ্ত নম্বর দিলেই চলবে। কোচিংয়ের উত্তরমালা ধরে হিসাব করা নম্বর দিলেও ঠিক আছে। এটা BCS-এর হিসাব থেকে আলাদা থাকবে।" : "শুধু প্রাপ্ত নম্বর দিলেই চলবে।"),
      h("div", { class: "inline" },
        h("label", { class: "field" }, "প্রাপ্ত নম্বর", score),
        h("label", { class: "field" }, "কতর মধ্যে (মোট)", outOf)),
      hint,
      h("details", { class: "more", open: hasOptional },
        h("summary", null, "আরও তথ্য দিলে বিশ্লেষণ ভালো হবে (ঐচ্ছিক)"),
        h("div", { class: "inline" },
          h("label", { class: "field" }, "সঠিক", right),
          h("label", { class: "field" }, "ভুল", wrong),
          h("label", { class: "field" }, "ছেড়েছি", skip)),
        h("label", { class: "check-row" }, neg, "প্রতি ভুলে ০.৫ কাটা যায় (নেগেটিভ মার্কিং)"),
        note,
        h("div", { class: "inline" },
          h("label", { class: "field" }, "সময় (মিনিট)", timeMin),
          h("label", { class: "field" }, kind === "other" ? "কাট অফ (আনুমানিক হলেও চলবে)" : "কাট অফ", cutoff)),
        h("div", { class: "inline" },
          h("label", { class: "field" }, "আপনার র‍্যাংক", rank),
          h("label", { class: "field" }, "মোট পরীক্ষার্থী", examinees)),
        h("label", { class: "field" }, "পরীক্ষার তারিখ", dateInp),
        kind === "model"
          ? h("details", { class: "more", open: !!(existing && existing.bySubject) },
            h("summary", null, "বিষয়ভিত্তিক নম্বর (ঐচ্ছিক, সময় থাকলে)"),
            h("p", { class: "tiny muted", style: "margin-top:6px" }, "বন্ধনীতে প্রিলির মানবন্টন। দিলে কোন বিষয়ে কত নম্বর যাচ্ছে তার হিসাব ড্যাশবোর্ডে আসবে।"),
            subjectGrid)
          : null),
      err,
      h("div", { class: "modal-actions" },
        h("button", { class: "btn", type: "button", on: { click: () => close() } }, "বাতিল"),
        h("button", { class: "btn primary", type: "submit" }, "জমা দিন")));
    container.append(form);
  }

  return openModal((c) => {
    close = c;
    const container = h("div");
    build(container);
    return container;
  });
}

export { PRELIM_TOTAL };
