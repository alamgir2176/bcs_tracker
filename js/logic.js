import { BLUEPRINT, PRELIM_TOTAL, PRELIM_MINUTES } from "./blueprint.js";
// Pure calculation helpers. No DOM, no storage — so they can be tested in Node.

export const DAY = 86400000;

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export const toBn = (n) => String(n).replace(/[0-9]/g, (d) => BN_DIGITS[d]);
export const fromBn = (s) => String(s).replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

export function dayKey(ts) {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function parseDayKey(key) {
  const [y, m, d] = String(key || dayKey(Date.now())).split("-").map(Number);
  const t = new Date(y, m - 1, d).getTime();
  return Number.isFinite(t) ? t : new Date().setHours(0, 0, 0, 0);
}

export function daysBetweenKeys(fromKey, toKey) {
  return Math.round((parseDayKey(toKey) - parseDayKey(fromKey)) / DAY);
}

export const uid = (p = "x") => p + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);

/* ---------- basic lookups ---------- */

export function activeRoutines(state) {
  return state.routines.filter((r) => !r.archived);
}

export function routineExams(state, routineId) {
  return state.exams
    .filter((e) => e.routineId === routineId && !e.deletedAt)
    .sort((a, b) => (a.no ?? 1e9) - (b.no ?? 1e9) || a.name.localeCompare(b.name));
}

export function readList(state, topicId) {
  return state.reads[topicId] || [];
}

export function readCount(state, topicId) {
  return readList(state, topicId).length;
}

export function lastRead(state, topicId) {
  const l = readList(state, topicId);
  return l.length ? l[l.length - 1] : null;
}

export function examAttempts(state, examId) {
  return state.attempts.filter((a) => a.examId === examId).sort((a, b) => a.at - b.at);
}

/** Every result that says something about this exam/lecture: its own attempts plus course tests that included it. */
export function examEvidence(state, examId) {
  return [...examAttempts(state, examId), ...courseTestsFor(state, examId)].sort((a, b) => a.at - b.at);
}

/** Attempts of exams that are not in the trash (a trashed exam's results must not count anywhere). */
export function liveAttempts(state) {
  const live = new Set(state.exams.filter((e) => !e.deletedAt).map((e) => e.id));
  return state.attempts.filter((a) => live.has(a.examId));
}

/** "unread" | "partial" | "good" — colours red / yellow / green. */
export function topicStatus(count, target) {
  if (count <= 0) return "unread";
  if (count >= target) return "good";
  return "partial";
}

/* ---------- attempts ---------- */

/** Resolve an attempt's marks. If right/wrong are given the score is computed from them. */
/** Marks cut per wrong answer. BCS prelim is 0.5; other exams may differ, so it is stored per result. */
export function negRateOf(a) {
  if (!a || !a.neg) return 0;
  return Number.isFinite(a.negRate) && a.negRate > 0 ? a.negRate : 0.5;
}

const nn = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const isInt = (x) => Math.abs(x - Math.round(x)) < 1e-6;

/**
 * Fills in whatever can be worked out from what was entered. One mark per question is assumed.
 *   net = right - rate * wrong        total = right + wrong + skipped
 * Any one missing piece is derived; nothing is ever guessed when two pieces are missing.
 * Returns { right, wrong, skipped, outOf, derived: [field names], issue: message | null }.
 */
export function deriveCounts(a) {
  const rate = negRateOf(a);
  let o = nn(a.outOf), s = nn(a.score), r = nn(a.right), w = nn(a.wrong), k = nn(a.skipped);
  const derived = [];
  const take = (name, v) => ({ right: () => (r = v), wrong: () => (w = v), skipped: () => (k = v), outOf: () => (o = v) }[name](), derived.push(name));
  if (r == null && w != null && s != null && isInt(s + rate * w) && s + rate * w >= 0) take("right", Math.round(s + rate * w));
  if (w == null && r != null && s != null && rate > 0 && isInt((r - s) / rate) && (r - s) / rate >= 0) take("wrong", Math.round((r - s) / rate));
  if (w == null && r != null && o != null && k != null && o - r - k >= 0) take("wrong", o - r - k);
  if (r == null && w != null && o != null && k != null && o - w - k >= 0) take("right", o - w - k);
  if (k == null && o != null && r != null && w != null && o - r - w >= 0) take("skipped", o - r - w);
  if (o == null && r != null && w != null && k != null) take("outOf", r + w + k);
  let issue = null;
  if (r != null && w != null) {
    const net = r - rate * w;
    if (s != null && Math.abs(s - net) > 1e-6 && !derived.includes("right") && !derived.includes("wrong")) {
      issue = `ঠিক ${formatMarks(r)} আর ভুল ${formatMarks(w)} হলে নেট ${formatMarks(net)} হয়${rate ? ` (ভুলে ${formatMarks(rate)} করে কাটলে)` : " (নেগেটিভ ছাড়া)"}, কিন্তু প্রাপ্ত নম্বর ${formatMarks(s)} দেওয়া আছে।`;
    }
    if (!issue && o != null && r + w > o) issue = `ঠিক ও ভুল মিলিয়ে ${formatMarks(r + w)}, যা মোট ${formatMarks(o)}-এর বেশি।`;
    if (!issue && o != null && k != null && r + w + k !== o) issue = `ঠিক, ভুল ও ছেড়েছি মিলিয়ে ${formatMarks(r + w + k)}, কিন্তু মোট ${formatMarks(o)} দেওয়া আছে।`;
  }
  if (!issue && o != null && s != null && s > o) issue = "প্রাপ্ত নম্বর মোট নম্বরের বেশি হতে পারে না।";
  return { right: r, wrong: w, skipped: k, outOf: o, rate, derived, issue };
}

export function attemptResult(a) {
  const hasCounts = Number.isFinite(a.right) && Number.isFinite(a.wrong);
  let score = a.score;
  let negApplied = false;
  if (hasCounts) {
    negApplied = !!a.neg;
    score = a.right - (negApplied ? a.wrong * negRateOf(a) : 0);
  }
  const outOf = Number.isFinite(a.outOf) && a.outOf > 0 ? a.outOf : null;
  const pct = outOf != null && Number.isFinite(score) ? Math.max(0, Math.min(1, score / outOf)) : null;
  return { score, outOf, pct, negApplied, hasCounts, negMissing: !hasCounts || !negApplied };
}

export function latestAttempt(state, examId) {
  const l = examAttempts(state, examId);
  return l.length ? l[l.length - 1] : null;
}

/* ---------- exam / routine stats ---------- */

/** Topics an exam is about: its own, plus those of the exams it re-tests (mixed / revision exams carry `covers`). */
export function effTopics(state, exam) {
  if (!exam.covers || !exam.covers.length) return exam.topics;
  const seen = new Set(), out = [];
  for (const t of exam.topics) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
  for (const id of exam.covers) {
    const c = state.exams.find((x) => x.id === id);
    if (c) for (const t of c.topics) if (!seen.has(t.id)) { seen.add(t.id); out.push(t); }
  }
  return out;
}

export function examStats(state, exam, target) {
  const topics = effTopics(state, exam);
  const total = topics.length;
  let read1 = 0, good = 0, depthSum = 0, unread = 0, partial = 0;
  for (const t of topics) {
    const c = readCount(state, t.id);
    if (c >= 1) read1++;
    if (c >= target) good++;
    if (c === 0) unread++;
    else if (c < target) partial++;
    depthSum += Math.min(c, target);
  }
  const attempts = examEvidence(state, exam.id);
  return {
    total, read1, good, unread, partial,
    coverage: total ? read1 / total : 0,
    depth: total ? depthSum / (target * total) : 0,
    attempts: attempts.length,
    attempted: attempts.length > 0,
    alert: attempts.length > 0 && unread > 0,
  };
}

export function routineProgress(state, routine) {
  const exams = routineExams(state, routine.id);
  const target = routine.targetReads;
  let totalUnits = 0, doneUnits = 0, topics = 0;
  for (const e of exams) {
    for (const t of e.topics) {
      topics++;
      totalUnits += target;
      doneUnits += Math.min(readCount(state, t.id), target);
    }
  }
  return { exams: exams.length, topics, totalUnits, doneUnits, remainingUnits: totalUnits - doneUnits };
}

/* ---------- pace ---------- */

export function paceInfo(state, routine, now = Date.now()) {
  const prog = routineProgress(state, routine);
  const todayK = dayKey(now);
  const elapsed = Math.max(0, daysBetweenKeys(routine.startDate, todayK)); // 0 on the first day
  const days = Math.max(1, routine.days);
  const daysLeft = Math.max(1, days - elapsed);
  const overdue = elapsed >= days && prog.remainingUnits > 0;
  const quota = prog.remainingUnits === 0 ? 0 : Math.ceil(prog.remainingUnits / daysLeft);

  const actualFrac = prog.totalUnits ? prog.doneUnits / prog.totalUnits : 0;
  const expectedFrac = Math.min(1, elapsed / days);
  const diffDays = Math.round((actualFrac - expectedFrac) * days);

  // real speed: reads in the last 7 days for this routine's topics
  const topicIds = new Set();
  for (const e of routineExams(state, routine.id)) for (const t of e.topics) topicIds.add(t.id);
  const since = now - 7 * DAY;
  let recent = 0;
  for (const id of topicIds) for (const ts of readList(state, id)) if (ts >= since) recent++;
  const perDay = recent / 7;
  let projectedKey = null;
  if (prog.remainingUnits === 0) projectedKey = todayK;
  else if (perDay > 0) projectedKey = dayKey(now + Math.ceil(prog.remainingUnits / perDay) * DAY);

  let status = "ok";
  if (prog.remainingUnits === 0) status = "done";
  else if (overdue) status = "overdue";
  else if (diffDays >= 1) status = "ahead";
  else if (diffDays <= -1) status = "behind";

  return {
    ...prog, elapsed, days, daysLeft, overdue, quota, diffDays, status,
    perDay, recent, projectedKey,
    heavy: quota > 25, // honest warning for unrealistic targets
  };
}

/* ---------- priority ---------- */

export function buildCtx(state, routine, now = Date.now()) {
  const target = routine.targetReads;
  const weakPct = (state.settings.weakPct ?? 50) / 100;
  const revDays = state.settings.revisionDays ?? 7;
  const exams = routineExams(state, routine.id);
  const wrongAt = {}; // topicId -> latest time it was tagged wrong
  const examInfo = {};
  for (const e of exams) {
    const atts = examEvidence(state, e.id);
    for (const a of atts) {
      for (const id of a.wrongTopicIds || []) wrongAt[id] = Math.max(wrongAt[id] || 0, a.at);
    }
    const last = atts.length ? atts[atts.length - 1] : null;
    const res = last ? attemptResult(last) : null;
    const lowScore = !!(last && res.pct != null && res.pct < weakPct && !(last.wrongTopicIds || []).length);
    examInfo[e.id] = { attempted: atts.length > 0, lowScore, verdict: examVerdict(state, e, routine) };
  }
  return { state, routine, target, revDays, now, exams, wrongAt, examInfo };
}

export function scoreTopic(ctx, exam, topic) {
  const { state, target, revDays, now } = ctx;
  const c = readCount(state, topic.id);
  const lr = lastRead(state, topic.id);
  const info = ctx.examInfo[exam.id];
  const reasons = [];
  let pts = 0;
  const wrongFlag = !!ctx.wrongAt[topic.id] && (lr == null || lr < ctx.wrongAt[topic.id]);

  if (c === 0) { pts += 50; reasons.push("অপঠিত"); }
  if (wrongFlag) { pts += 40; reasons.push("পরীক্ষায় ভুল হয়েছে"); }
  if (c === 0 && info.attempted) { pts += 30; reasons.push("পরীক্ষা দিয়েছেন, তবু অপঠিত"); }
  if (c > 0 && c < target) { pts += 20; reasons.push("আরও পড়া দরকার"); }
  if (info.lowScore) { pts += 10; reasons.push("পরীক্ষায় স্কোর কম"); }
  if (c > 0 && lr != null) {
    const days = Math.max(0, Math.floor((now - lr) / DAY));
    pts += Math.min(days, 30) * 0.5;
    if (days > revDays && c < target) reasons.push("রিভিশনের সময়");
  }
  if (info.verdict.kind === "hollow" && c < target) { pts += 10; reasons.push("স্কোর ভালো, কিন্তু পড়া কম"); }
  const weighted = pts * (1 + exam.marks / 10);
  const tv = topicVerdict({ count: c, wrongFlag }, info.verdict.kind, target);
  return { pts: weighted, reasons, count: c, lastRead: lr, wrongFlag, status: topicStatus(c, target), tv };
}

export function rankedTopics(state, routine, now = Date.now()) {
  const ctx = buildCtx(state, routine, now);
  const rows = [];
  for (const e of ctx.exams) {
    for (const t of e.topics) {
      const s = scoreTopic(ctx, e, t);
      rows.push({ exam: e, topic: t, ...s });
    }
  }
  rows.sort((a, b) => b.pts - a.pts || (a.exam.no ?? 0) - (b.exam.no ?? 0));
  return rows;
}

/** Pick today's list: highest priority, with a per-subject cap so one subject doesn't take over. */
function pickSmart(state, routine, size, excludeIds, now) {
  const rows = rankedTopics(state, routine, now).filter((r) => !excludeIds.includes(r.topic.id));
  const cap = Math.max(2, Math.ceil(size * 0.4));
  const perSubject = {};
  const out = [];
  for (const r of rows) {
    if (out.length >= size) break;
    const s = r.exam.subject;
    if ((perSubject[s] || 0) >= cap) continue;
    perSubject[s] = (perSubject[s] || 0) + 1;
    out.push(r.topic.id);
  }
  // if the cap left gaps (few subjects), fill from the remainder
  if (out.length < size) {
    for (const r of rows) {
      if (out.length >= size) break;
      if (!out.includes(r.topic.id)) out.push(r.topic.id);
    }
  }
  return out;
}

export function todaySize(pace) {
  if (pace.status === "done") return 3; // everything met the target: light rolling revision
  return Math.min(120, Math.max(3, pace.quota));
}


/* ---------- calendar-aware schedule ---------- */

/** Pack exams may carry `day` (offset from the first exam). Scale them onto the routine's own length. */
export function scheduleOf(state, routine) {
  const exams = routineExams(state, routine.id);
  const dated = exams.filter((e) => e.day != null);
  if (!dated.length) return null;
  const span = Math.max(...dated.map((e) => e.day));
  const days = Math.max(1, routine.days);
  const scale = span > 0 ? Math.max(0, days - 1) / span : 0;
  const due = new Map(dated.map((e) => [e.id, Math.round(e.day * scale)]));
  const gaps = dated.map((e, i) => (i ? e.day - dated[i - 1].day : 0)).filter((g) => g > 0);
  const minGap = gaps.length ? Math.min(...gaps) * scale : 1;
  const perDay = dated.length / days;
  const warn = [];
  if (span + 1 !== days) warn.push(`মূল রুটিনের ব্যাপ্তি ${toBn(span + 1)} দিন, আপনার সেট ${toBn(days)} দিন; তারিখ সমানুপাতে বসানো হয়েছে।`);
  if (perDay > 2) warn.push(`দিনে গড়ে ${toBn(Math.round(perDay * 10) / 10)}টা পরীক্ষার পড়া — চাপ বেশি, সময় বাড়ানো ভালো।`);
  return { span, scale, due, minGap, perDay, warn };
}

/** Exams whose scaled due day has arrived (elapsed is 0 on the first day). */
export function dueExams(state, routine, now = Date.now()) {
  const sc = scheduleOf(state, routine);
  if (!sc) return null;
  const elapsed = Math.max(0, daysBetweenKeys(routine.startDate, dayKey(now)));
  return { sc, elapsed, ids: new Set([...sc.due].filter(([, d]) => d <= elapsed).map(([id]) => id)) };
}

/**
 * Exam-wise plan: whole exams, in routine order, until today's quota is met.
 * 80 days -> about one exam a day; 10 days -> several exams a day. Exams already started come first,
 * so a half-read exam is finished before a new one opens. whole=false cuts at exactly `size` topics.
 */
function pickByExam(state, routine, size, excludeIds, now, whole) {
  const target = routine.targetReads;
  const exams = routineExams(state, routine.id).map((e, i) => {
    const todo = e.topics.filter((t) => !excludeIds.includes(t.id) && readCount(state, t.id) < target);
    const started = e.topics.some((t) => readCount(state, t.id) > 0);
    return { e, i, todo, started };
  }).filter((x) => x.todo.length);
  const du = dueExams(state, routine, now);
  // due or overdue exams come before read-ahead ones; within a group, started exams first, then routine order
  for (const x of exams) x.late = du ? (du.ids.has(x.e.id) ? 0 : 1) : 0;
  exams.sort((a, b) => (a.late - b.late) || (b.started - a.started) || (a.i - b.i));
  const out = [];
  for (const x of exams) {
    if (out.length >= size) break;
    const topics = [...x.todo].sort((a, b) => readCount(state, a.id) - readCount(state, b.id));
    // a huge exam (e.g. a 50-item science list) is taken in chunks over several days, not all at once
    const big = topics.length > Math.max(size * 2, 15);
    const take = !whole ? Math.max(0, size - out.length) : big ? Math.max(size, 12) : topics.length;
    for (const t of topics.slice(0, take)) out.push(t.id);
  }
  return out;
}

export function pickToday(state, routine, size, excludeIds = [], now = Date.now(), whole = false) {
  if (routine.planBy === "smart") return pickSmart(state, routine, size, excludeIds, now);
  const out = pickByExam(state, routine, size, excludeIds, now, whole);
  // everything met the target: fall back to rolling revision of the weakest topics
  return out.length ? out : pickSmart(state, routine, size, excludeIds, now);
}

/** Topics from exams that were taken but never read. */
export function takenButUnread(state, routine) {
  const target = routine.targetReads;
  const out = [];
  for (const e of routineExams(state, routine.id)) {
    if (!examEvidence(state, e.id).length) continue;
    for (const t of e.topics) {
      if (readCount(state, t.id) === 0) out.push({ exam: e, topic: t });
    }
  }
  void target;
  out.sort((a, b) => b.exam.marks - a.exam.marks || (a.exam.no ?? 0) - (b.exam.no ?? 0));
  return out;
}

/* ---------- readiness ---------- */

export const READINESS_WEIGHTS = { coverage: 0.4, depth: 0.2, perf: 0.4 };

function recentPerf(state, examId) {
  const l = examEvidence(state, examId).map((a) => attemptResult(a).pct).filter((p) => p != null);
  const last3 = l.slice(-3);
  return last3.length ? last3.reduce((a, b) => a + b, 0) / last3.length : null;
}

export function examReadiness(state, exam, target) {
  const st = examStats(state, exam, target);
  const perf = recentPerf(state, exam.id);
  const W = READINESS_WEIGHTS;
  let value;
  if (perf == null) value = (W.coverage * st.coverage + W.depth * st.depth) / (W.coverage + W.depth);
  else value = W.coverage * st.coverage + W.depth * st.depth + W.perf * perf;
  return { value, perf, coverage: st.coverage, depth: st.depth, hasPerf: perf != null };
}

export function routineReadiness(state, routine) {
  const target = routine.targetReads;
  const exams = routineExams(state, routine.id);
  let marks = 0, sum = 0, covered = 0, perfMarks = 0, covSum = 0;
  for (const e of exams) {
    const r = examReadiness(state, e, target);
    marks += e.marks;
    sum += e.marks * r.value;
    covered += e.marks * r.coverage;
    covSum += e.marks * r.coverage;
    if (r.hasPerf) perfMarks += e.marks;
  }
  const perfShare = marks ? perfMarks / marks : 0;
  return {
    value: marks ? sum / marks : 0,
    totalMarks: marks,
    coveredMarks: covered,
    coverage: marks ? covSum / marks : 0,
    perfShare,
    approx: perfShare < 0.3,
  };
}

export function subjectSummary(state, routine) {
  const target = routine.targetReads;
  const map = new Map();
  for (const e of routineExams(state, routine.id)) {
    if (e.covers && e.covers.length) continue; // re-test exams add no topics of their own
    const st = examStats(state, e, target);
    const row = map.get(e.subject) || { subject: e.subject, topics: 0, read1: 0, marks: 0, covered: 0, pcts: [] };
    row.topics += st.total;
    row.read1 += st.read1;
    row.marks += e.marks;
    row.covered += e.marks * st.coverage;
    const p = recentPerf(state, e.id);
    if (p != null) row.pcts.push(p);
    map.set(e.subject, row);
  }
  return [...map.values()].map((r) => ({
    ...r,
    coverage: r.topics ? r.read1 / r.topics : 0,
    avgPct: r.pcts.length ? r.pcts.reduce((a, b) => a + b, 0) / r.pcts.length : null,
  }));
}

/* ---------- weekly summary ---------- */

export function weeklySummary(state, routine, now = Date.now()) {
  const ids = new Set();
  for (const e of routineExams(state, routine.id)) for (const t of e.topics) ids.add(t.id);
  const from = now - 7 * DAY;
  let reads = 0;
  const days = new Set();
  for (const id of ids) {
    for (const ts of readList(state, id)) {
      if (ts >= from) { reads++; days.add(dayKey(ts)); }
    }
  }
  const examIds = new Set(routineExams(state, routine.id).map((e) => e.id));
  const pctOf = (list) => {
    const p = list.map((a) => attemptResult(a).pct).filter((x) => x != null);
    return p.length ? p.reduce((a, b) => a + b, 0) / p.length : null;
  };
  const mine = [...state.attempts.filter((a) => examIds.has(a.examId)), ...(state.tests || []).filter((t) => t.type === "course" && (t.lectureIds || []).some((id) => examIds.has(id)))];
  const thisWeek = mine.filter((a) => a.at >= from && a.at <= now);
  const prevWeek = mine.filter((a) => a.at >= from - 7 * DAY && a.at < from);
  const weakest = rankedTopics(state, routine, now).slice(0, 3);
  return {
    reads, readDays: days.size,
    attempts: thisWeek.length, avgPct: pctOf(thisWeek), prevAvgPct: pctOf(prevWeek),
    weakest,
  };
}

/* ---------- paste parser for new exams ---------- */

export function parseExamText(text) {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { error: "কিছু লেখা হয়নি" };
  const name = lines.shift().replace(/^[#*\-\s]+/, "").trim();
  if (!name) return { error: "প্রথম লাইনে পরীক্ষার নাম দিন" };
  let marks = null;
  const topics = [];
  for (const l of lines) {
    const m = /^(?:নম্বর|নাম্বার|marks?)\s*[:：=]\s*([0-9০-৯]+(?:\.[0-9০-৯]+)?)/i.exec(l);
    if (m && marks == null) { marks = Number(fromBn(m[1])); continue; }
    const cleaned = l.replace(/^(?:[-•*·]+|\(?[0-9০-৯]+[.)]|\(?[ivxIVX]+[.)])\s*/, "").trim();
    if (cleaned) topics.push(cleaned);
  }
  if (!topics.length) return { error: "কমপক্ষে একটা টপিক দিন (প্রতি লাইনে একটা)" };
  return { name, marks: marks != null && marks > 0 ? marks : 1, topics };
}

/* ---------- pack validation ---------- */

export function validatePack(p) {
  const errs = [];
  if (!p || typeof p !== "object") return ["ফাইলটা সঠিক JSON নয়"];
  if (p.schema !== 1) errs.push("schema ১ হতে হবে");
  if (!p.id || typeof p.id !== "string") errs.push("রুটিনের id নেই");
  if (!p.name || typeof p.name !== "string") errs.push("রুটিনের নাম নেই");
  if (!Array.isArray(p.exams) || !p.exams.length) errs.push("কোনো পরীক্ষা নেই");
  else {
    const seen = new Set(), prior = new Set();
    p.exams.forEach((e, i) => {
      const where = `পরীক্ষা #${i + 1}`;
      if (!e.id) errs.push(`${where}: id নেই`);
      if (!e.name) errs.push(`${where}: নাম নেই`);
      if (e.day != null && !(e.day >= 0)) errs.push(`${where}: day অফসেট ঠিক নেই`);
      if (e.marks != null && !(e.marks > 0)) errs.push(`${where}: নম্বর ঠিক নেই (না জানা থাকলে ফাঁকা রাখুন)`);
      const hasCovers = Array.isArray(e.covers) && e.covers.length > 0;
      if (hasCovers) {
        const bad = e.covers.filter((id) => !prior.has(id));
        if (bad.length) errs.push(`${where}: covers এ অচেনা/পরের পরীক্ষা (${bad.join(", ")})`);
      }
      prior.add(e.id);
      if (!Array.isArray(e.topics) || (!e.topics.length && !hasCovers)) errs.push(`${where}: টপিক নেই`);
      else e.topics.forEach((t) => {
        if (!t.id || !t.name) errs.push(`${where}: একটা টপিকের id বা নাম নেই`);
        else if (seen.has(t.id)) errs.push(`${where}: টপিক id দুইবার (${t.id})`);
        else seen.add(t.id);
      });
    });
  }
  return errs;
}

/* ---------- misc formatting ---------- */

export const pctText = (x) => (x == null ? "—" : toBn(Math.round(x * 100)) + "%");

/** Weight of an exam in readiness maths; exams whose marks the routine does not state weigh equally. */
export function marksText(e) { return e && e.marksKnown === false ? "" : `${formatMarks(e.marks)} নম্বর`; }

export function formatMarks(n) {
  const r = Math.round(n * 10) / 10;
  return toBn(Number.isInteger(r) ? r : r.toFixed(1));
}

export function fmtDate(key) {
  const [y, m, d] = key.split("-").map(Number);
  const months = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
  return `${toBn(d)} ${months[m - 1]}${y !== new Date().getFullYear() ? " " + toBn(y) : ""}`;
}


/* ---------- combined verdict: attempts + net score + reading ---------- */

export const VERDICT_INFO = {
  good: { label: "ভালো", tone: "green", advice: "স্কোর ও পড়া দুটোই ভালো। মাঝে মাঝে রিভিশন দিলেই চলবে।" },
  hollow: { label: "ফাঁপা ভালো", tone: "yellow", advice: "স্কোর ভালো, কিন্তু টপিক কম পড়া। আন্দাজে মিলে থাকতে পারে, তাই আগে পড়াটা সারুন।" },
  method: { label: "পড়ার ধরন বদলান", tone: "yellow", advice: "অনেক পড়েও স্কোর কম। পড়ার চেয়ে প্রশ্ন সমাধান ও ভুল বিশ্লেষণ বাড়ান।" },
  weak: { label: "দুর্বল", tone: "red", advice: "স্কোর কম, পড়াও কম। সবচেয়ে আগে এটা পড়ুন।" },
  mid: { label: "মাঝারি", tone: "accent", advice: "মোটামুটি ঠিক আছে। কম পড়া আর ভুল-ধরা টপিকগুলো আগে সারুন।" },
  scoreless: { label: "শতাংশ নেই", tone: "", advice: "প্রাপ্ত নম্বর আছে, কিন্তু “কতর মধ্যে” দেওয়া হয়নি, তাই শতাংশ বের হয়নি। পরীক্ষার হিসাবের পাশের “মোট যোগ করুন” চাপলেই রায় আসবে।" },
  notaken: { label: "পরীক্ষা বাকি", tone: "", advice: "পড়া চলছে, এখনো পরীক্ষা দেওয়া হয়নি।" },
  unstarted: { label: "শুরু হয়নি", tone: "", advice: "এখনো কিছুই পড়া হয়নি।" },
};

const VERDICT_WEIGHT = { weak: 5, hollow: 4, method: 3, mid: 2 };

export function verdictThresholds(state) {
  const st = state.settings;
  const weak = (st.weakPct ?? 50) / 100;
  let good = (st.goodPct ?? 70) / 100;
  if (good <= weak) good = Math.min(1, weak + 0.01);
  return { weak, good, read: (st.readHighPct ?? 80) / 100 };
}

/** Combine how often the exam was taken, the recent net score and how much was read. */
export function examVerdict(state, exam, routine) {
  const T = verdictThresholds(state);
  const st = examStats(state, exam, routine.targetReads);
  const atts = examEvidence(state, exam.id);
  const res = atts.map(attemptResult);
  const pcts = res.map((r) => r.pct).filter((p) => p != null);
  const n = atts.length;
  const recent = pcts.length ? pcts.slice(-3).reduce((a, b) => a + b, 0) / Math.min(3, pcts.length) : null;
  const readHigh = st.depth >= T.read;

  let trend = null;
  if (pcts.length >= 2) {
    const d = pcts[pcts.length - 1] - pcts[pcts.length - 2];
    trend = d >= 0.05 ? "up" : d <= -0.05 ? "down" : "flat";
  }
  let right = 0, wrongN = 0;
  for (const a of atts) {
    if (Number.isFinite(a.right) && Number.isFinite(a.wrong)) { right += a.right; wrongN += a.wrong; }
  }
  const accuracy = right + wrongN > 0 ? right / (right + wrongN) : null;
  const negMissing = res.some((r) => r.pct != null && r.negMissing);

  let kind;
  if (n === 0) kind = st.read1 === 0 ? "unstarted" : "notaken";
  else if (!pcts.length) kind = "scoreless";
  else if (recent >= T.good) kind = readHigh ? "good" : "hollow";
  else if (recent < T.weak) kind = readHigh ? "method" : "weak";
  else kind = "mid";

  return {
    kind, n, recent, trend, accuracy, negMissing, readHigh,
    depth: st.depth, coverage: st.coverage, unread: st.unread,
    tentative: n === 1 && pcts.length === 1,
    scored: pcts.length,
  };
}

/** Topic-level hint. Exact only when the user tagged a wrong topic; otherwise an informed guess. */
export function topicVerdict(sc, kind, target) {
  if (sc.count === 0) return { key: "unread", label: "অপঠিত", tone: "red" };
  if (sc.wrongFlag) return { key: "sure", label: "নিশ্চিত দুর্বল", tone: "red" };
  if (sc.count < target && (kind === "weak" || kind === "hollow")) return { key: "maybe", label: "সম্ভাব্য দুর্বল", tone: "yellow" };
  if (sc.count >= target && kind === "method") return { key: "practice", label: "পড়া আছে, প্রশ্ন সমাধান দরকার", tone: "yellow" };
  if (sc.count >= target) return { key: "ok", label: "ভালো", tone: "green" };
  return { key: "going", label: "চলছে", tone: "" };
}

/** Exams that need attention first: weak, hollow-good, method, then middling; bigger marks first. */
export function attentionList(state, routine) {
  const rows = [];
  for (const e of routineExams(state, routine.id)) {
    const v = examVerdict(state, e, routine);
    const w = VERDICT_WEIGHT[v.kind];
    if (!w) continue;
    rows.push({ exam: e, v, urgency: w * e.marks });
  }
  rows.sort((a, b) => b.urgency - a.urgency || (a.exam.no ?? 0) - (b.exam.no ?? 0));
  return rows;
}


/* ---------- standalone tests and per-result details ---------- */

export const TEST_LABEL = { model: "মডেল টেস্ট", subject: "বিষয়ভিত্তিক টেস্ট", course: "কোর্সের পরীক্ষা", other: "অন্য চাকরির পরীক্ষা" };
export const COURSE_LABEL = { daily: "ডেইলি কুইজ", weekly: "সাপ্তাহিক পরীক্ষা", written: "রিটেন এক্সাম" };

/** Course exams (daily quiz / weekly / written) that included this lecture. */
export function courseTestsFor(state, examId) {
  return (state.tests || []).filter((t) => t.type === "course" && (t.lectureIds || []).includes(examId));
}

export function allTests(state, type) {
  return (state.tests || []).filter((t) => !type || t.type === type).sort((a, b) => a.at - b.at);
}

const isNum = (v) => Number.isFinite(v);

/** Everything we can say about one result (attempt or test). Missing optional data stays null. */
export function resultMeta(a) {
  const res = attemptResult(a);
  const d = deriveCounts(a);
  const hasRW = d.right != null && d.wrong != null;
  const questions = d.outOf != null ? d.outOf : hasRW && d.skipped != null ? d.right + d.wrong + d.skipped : res.outOf;
  const answered = hasRW ? d.right + d.wrong : null;
  return {
    ...res,
    questions,
    right: d.right, wrong: d.wrong, skipped: d.skipped, derived: d.derived, issue: d.issue,
    accuracy: answered > 0 ? d.right / answered : null,
    secPerQ: isNum(a.timeMin) && a.timeMin > 0 && questions > 0 ? (a.timeMin * 60) / questions : null,
    cutMargin: isNum(a.cutoff) && res.score != null ? res.score - a.cutoff : null,
    topPct: isNum(a.rank) && isNum(a.examinees) && a.examinees > 0 ? a.rank / a.examinees : null,
    negLoss: hasRW && a.neg ? d.wrong * negRateOf(a) : null,
  };
}


/* ================= dashboard: estimate, subjects, losses, pace, activity, insights ================= */

const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const lastN = (a, n) => a.slice(-n);

export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return dayKey(new Date(y, m - 1, d + n).getTime());
}

/** Weekly full model tests (200 marks, prelim style). */
export function modelSummary(state) {
  const list = allTests(state, "model").map((t) => ({ t, m: resultMeta(t) })).filter((x) => x.m.pct != null);
  const pcts = list.map((x) => x.m.pct);
  const last3 = lastN(pcts, 3);
  const last5 = lastN(pcts.map((p) => p * PRELIM_TOTAL), 5);
  let sd = null;
  if (last5.length >= 3) { const mu = avg(last5); sd = Math.sqrt(avg(last5.map((v) => (v - mu) ** 2))); }
  const withCut = [...list].reverse().find((x) => x.t.cutoff != null && x.m.outOf);
  const last = list[list.length - 1] || null;
  return {
    n: list.length, list, last, sd,
    avgPct: avg(last3),
    avgScore: last3.length ? avg(last3) * PRELIM_TOTAL : null,
    cutoff200: withCut ? (withCut.t.cutoff / withCut.m.outOf) * PRELIM_TOTAL : null,
    lastAt: last ? last.t.at : null,
  };
}

/**
 * Per prelim subject: performance from all evidence we have (model-test subject marks, subject tests,
 * routine exams of that subject) and reading depth from the routine. Coaching exams never enter the
 * prelim distribution; they only feed the subject they belong to.
 */
export function subjectBoard(state) {
  const T = verdictThresholds(state);
  const routines = activeRoutines(state);
  const model = allTests(state, "model");
  const subjTests = allTests(state, "subject");
  return BLUEPRINT.map((b) => {
    const ev = [];
    const fromModel = model.filter((t) => t.bySubject && t.bySubject[b.id] != null).map((t) => t.bySubject[b.id] / b.marks);
    if (fromModel.length) ev.push({ w: 3, p: avg(lastN(fromModel, 3)), src: "মডেল টেস্ট" });
    const fromSubj = subjTests.filter((t) => t.subject === b.id).map((t) => resultMeta(t).pct).filter((p) => p != null);
    if (fromSubj.length) ev.push({ w: 2, p: avg(lastN(fromSubj, 3)), src: "বিষয়ভিত্তিক টেস্ট" });
    let wSum = 0, pSum = 0, dSum = 0, dW = 0, cSum = 0;
    for (const r of routines) {
      for (const e of routineExams(state, r.id)) {
        if (e.subject !== b.id) continue;
        const st = examStats(state, e, r.targetReads);
        dSum += e.marks * st.depth; cSum += e.marks * st.coverage; dW += e.marks;
        const v = examVerdict(state, e, r);
        if (v.recent != null) { pSum += e.marks * v.recent; wSum += e.marks; }
      }
    }
    if (wSum) ev.push({ w: 1, p: pSum / wSum, src: "রুটিনের পরীক্ষা" });
    const wTot = ev.reduce((a, x) => a + x.w, 0);
    const pct = wTot ? ev.reduce((a, x) => a + x.w * x.p, 0) / wTot : null;
    const depth = dW ? dSum / dW : null;
    let quad = null;
    if (pct != null && depth != null) {
      const readHigh = depth >= T.read;
      quad = pct >= T.good ? (readHigh ? "good" : "hollow") : pct < T.weak ? (readHigh ? "method" : "weak") : "mid";
    }
    return { ...b, pct, depth, coverage: dW ? cSum / dW : null, sources: ev.map((x) => x.src), quad, lost: pct != null ? b.marks * (1 - pct) : null };
  });
}

/** Likely prelim marks out of 200 as a range, with how much to trust it. */
export function prelimEstimate(state) {
  const model = modelSummary(state);
  const boards = subjectBoard(state);
  const known = boards.filter((b) => b.pct != null);
  let value = null, basis = null, confidence = "low";
  if (model.avgScore != null) {
    value = model.avgScore; basis = "model"; confidence = model.n >= 3 ? "high" : "medium";
  } else if (known.length >= 3) {   // one or two subjects say too little about all 200 marks
    const km = known.reduce((a, b) => a + b.marks, 0);
    const kp = known.reduce((a, b) => a + b.marks * b.pct, 0) / km;
    value = boards.reduce((a, b) => a + b.marks * (b.pct ?? kp), 0);
    basis = "subjects"; confidence = known.length >= 8 ? "medium" : "low";
  }
  if (value == null) return null;
  const spread = model.n >= 3 ? Math.max(6, model.sd ?? 6) : model.n >= 1 ? 15 : 20;
  return {
    value, spread, low: Math.max(0, value - spread), high: Math.min(PRELIM_TOTAL, value + spread),
    basis, confidence, modelN: model.n, knownSubjects: known.length, boards,
    target: state.settings.targetScore ?? null, cutoff: model.cutoff200,
  };
}

function sumCounts(list) {
  let right = 0, wrong = 0, skipped = 0, negLoss = 0, n = 0, secs = [], skRight = 0, skWrong = 0;
  for (const a of list) {
    const m = resultMeta(a);
    if (m.secPerQ != null) secs.push(m.secPerQ);
    if (m.right == null || m.wrong == null || m.issue) continue;
    n++; right += m.right; wrong += m.wrong;
    if (m.skipped != null) { skipped += m.skipped; skRight += m.right; skWrong += m.wrong; } // skip rate only from results that know it
    if (m.negLoss) negLoss += m.negLoss;
  }
  const answered = right + wrong;
  return {
    n, right, wrong, skipped, negLoss, answered,
    accuracy: answered ? right / answered : null,
    skipRate: skRight + skWrong + skipped ? skipped / (skRight + skWrong + skipped) : null,
    secPerQ: avg(secs),
  };
}

/** Where marks go: wrong answers (negative marking) and skipped questions. BCS-type results only. */
export function lossStats(state) {
  return sumCounts([...liveAttempts(state), ...allTests(state).filter((t) => t.type !== "other")]);
}

/** Other job exams are kept apart from BCS readiness. */
export function otherStats(state) {
  const list = allTests(state, "other");
  const metas = list.map((t) => ({ t, m: resultMeta(t) }));
  const pcts = metas.map((x) => x.m.pct).filter((p) => p != null);
  const margins = metas.filter((x) => x.m.cutMargin != null && x.m.outOf).map((x) => x.m.cutMargin / x.m.outOf);
  const model = modelSummary(state);
  const last3 = lastN(pcts, 3), first3 = pcts.slice(0, 3);
  return {
    ...sumCounts(list), n: list.length, avgPct: avg(pcts), pcts,
    best: pcts.length ? Math.max(...pcts) : null,
    last: pcts.length ? pcts[pcts.length - 1] : null,
    trend: pcts.length >= 4 ? avg(last3) - avg(first3) : null,
    cutMargin: avg(margins), cutN: margins.length,
    vsModel: pcts.length && model.avgPct != null ? avg(last3) - model.avgPct : null,
    lastAt: list.length ? list[list.length - 1].at : null,
  };
}

/** Cumulative reading (capped at the target per topic) against the plan, day by day. */
export function paceSeries(state, routine, now = Date.now()) {
  const target = routine.targetReads;
  const events = [];
  let total = 0;
  for (const e of routineExams(state, routine.id)) {
    for (const t of e.topics) { total += target; for (const ts of readList(state, t.id)) events.push({ ts, id: t.id }); }
  }
  events.sort((a, b) => a.ts - b.ts);
  const per = new Map(), byDay = new Map();
  for (const ev of events) {
    const c = (per.get(ev.id) || 0) + 1;
    per.set(ev.id, c);
    if (c <= target) { const k = dayKey(ev.ts); byDay.set(k, (byDay.get(k) || 0) + 1); }
  }
  const startK = routine.startDate;
  const elapsed = Math.max(0, daysBetweenKeys(startK, dayKey(now)));
  const pre = [...byDay].filter(([k]) => k < startK).reduce((a, [, v]) => a + v, 0);
  const actual = [];
  let cum = 0;
  for (let i = 0; i <= elapsed; i++) { cum += (i === 0 ? pre : 0) + (byDay.get(addDays(startK, i)) || 0); actual.push(cum); }
  const pace = paceInfo(state, routine, now);
  const days = routine.days;
  const planned = [];
  for (let i = 0; i <= Math.max(days, elapsed); i++) planned.push(total * Math.min(1, i / days));
  let projectedIdx = null;
  if (pace.remainingUnits > 0 && pace.perDay > 0) projectedIdx = elapsed + Math.ceil(pace.remainingUnits / pace.perDay);
  return { total, days, elapsed, actual, planned, projectedIdx, perDay: pace.perDay, done: cum, plannedNow: planned[Math.min(elapsed, planned.length - 1)], status: pace.status };
}

/** Where topics get stuck: unread, read once, read to target, and no problem spotted. */
export function topicFunnel(state, routine, now = Date.now()) {
  const rows = rankedTopics(state, routine, now);
  return {
    total: rows.length,
    read1: rows.filter((r) => r.count >= 1).length,
    target: rows.filter((r) => r.count >= routine.targetReads).length,
    solid: rows.filter((r) => r.tv.key === "ok").length,
  };
}

/** Last N weeks, Saturday first (Bangladesh week). Reads per day, and days with any result. */
export function activityGrid(state, routines, now = Date.now(), weeks = 8) {
  const ids = new Set(), examIds = new Set();
  for (const r of routines) for (const e of routineExams(state, r.id)) { examIds.add(e.id); for (const t of e.topics) ids.add(t.id); }
  const reads = new Map();
  for (const id of ids) for (const ts of readList(state, id)) { const k = dayKey(ts); reads.set(k, (reads.get(k) || 0) + 1); }
  const results = new Set();
  for (const a of state.attempts) if (examIds.has(a.examId)) results.add(dayKey(a.at));
  for (const t of state.tests || []) results.add(dayKey(t.at));
  const todayKey = dayKey(now);
  const td = new Date(now);
  const rowToday = (td.getDay() + 1) % 7; // Sat = 0
  const weekStart = new Date(td.getFullYear(), td.getMonth(), td.getDate() - rowToday);
  const cols = [];
  let studyDays = 0, countedDays = 0;
  for (let c = 0; c < weeks; c++) {
    const col = [];
    for (let r = 0; r < 7; r++) {
      const key = dayKey(new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() - (weeks - 1 - c) * 7 + r).getTime());
      const future = key > todayKey;
      const n = future ? 0 : reads.get(key) || 0;
      if (!future) { countedDays++; if (n > 0) studyDays++; }
      col.push({ key, reads: n, result: !future && results.has(key), future });
    }
    cols.push(col);
  }
  return { cols, studyDays, countedDays };
}

export function insights(state, now = Date.now()) {
  const out = [];
  const model = modelSummary(state);
  const est = prelimEstimate(state);
  const boards = est ? est.boards : subjectBoard(state);
  const loss = lossStats(state);
  const routines = activeRoutines(state);

  if (model.lastAt) {
    const d = daysBetweenKeys(dayKey(model.lastAt), dayKey(now));
    if (d >= 10) out.push({ pri: 3, tone: "yellow", text: `শেষ মডেল টেস্ট ${toBn(d)} দিন আগে। সপ্তাহে একটা দিলে প্রিলির অনুমান পাকা থাকে।` });
  }
  if (model.n >= 2) {
    const p = model.list.map((x) => x.m.pct);
    const prev = avg(p.slice(Math.max(0, p.length - 4), p.length - 1));
    const d = Math.round((p[p.length - 1] - prev) * PRELIM_TOTAL);
    if (d <= -6) out.push({ pri: 1, tone: "red", text: `শেষ মডেল টেস্টে স্কোর আগের গড়ের চেয়ে প্রায় ${toBn(-d)} নম্বর কম। কোন বিষয়ে নামলো দেখুন।` });
    else if (d >= 6) out.push({ pri: 6, tone: "green", text: `শেষ মডেল টেস্টে আগের গড়ের চেয়ে প্রায় ${toBn(d)} নম্বর বেশি। এই ধারা ধরে রাখুন।` });
  }
  const byLost = boards.filter((b) => b.lost != null).sort((a, b) => b.lost - a.lost);
  if (byLost.length && byLost[0].lost >= 3) {
    const b = byLost[0];
    out.push({ pri: 2, tone: "red", text: `${b.name}-এ সবচেয়ে বেশি নম্বর হারাচ্ছেন (${toBn(b.marks)}-এর মধ্যে আনুমানিক ${toBn(Math.round(b.lost))})। আগে এখানে সময় দিন।` });
  }
  const hol = boards.filter((b) => b.quad === "hollow");
  if (hol.length) out.push({ pri: 3, tone: "yellow", text: `${hol.map((b) => b.short).join(", ")}-এ স্কোর ভালো কিন্তু পড়া কম। আন্দাজে মিলছে কি না মিলিয়ে নিন, পড়াটা সারুন।` });
  const met = boards.filter((b) => b.quad === "method");
  if (met.length) out.push({ pri: 3, tone: "yellow", text: `${met.map((b) => b.short).join(", ")}-এ পড়েও স্কোর কম। পড়ার চেয়ে প্রশ্ন সমাধান ও ভুল বিশ্লেষণ বাড়ান।` });
  const under = boards.filter((b) => b.depth != null && b.depth < 0.3 && b.marks >= 20 && b.quad !== "hollow");
  if (under.length) out.push({ pri: 4, tone: "yellow", text: `${under.map((b) => `${b.short} (${toBn(b.marks)} নম্বর)`).join(", ")} এখনো কম পড়া। বেশি নম্বরের বিষয়, তাই আগে সারুন।` });
  if (loss.answered >= 30 && loss.accuracy != null) {
    if (loss.accuracy < 0.7) {
      out.push({ pri: 2, tone: "red", text: `উত্তর দেওয়া প্রশ্নের ${pctText(loss.accuracy)} ঠিক${loss.negLoss ? `, নেগেটিভে ${formatMarks(loss.negLoss)} নম্বর গেছে` : ""}। নিশ্চিত না হলে ছেড়ে দিন।` });
    } else if (loss.accuracy >= 0.85 && loss.skipRate != null && loss.skipRate > 0.25) {
      out.push({ pri: 4, tone: "accent", text: `নির্ভুলতা ভালো (${pctText(loss.accuracy)}), কিন্তু ${pctText(loss.skipRate)} প্রশ্ন ছাড়ছেন। দুটো অপশন বাদ দিতে পারলে উত্তর দিন। ০.৫ নেগেটিভে এক-তৃতীয়াংশ নিশ্চিত হলেই লাভ।` });
    }
  }
  const mt = sumCounts(model.list.map((x) => x.t));
  const limit = (PRELIM_MINUTES * 60) / PRELIM_TOTAL;
  if (mt.secPerQ != null && mt.secPerQ > limit + 4) {
    out.push({ pri: 4, tone: "yellow", text: `মডেল টেস্টে প্রশ্নপ্রতি গড়ে প্রায় ${toBn(Math.round(mt.secPerQ))} সেকেন্ড। প্রিলিতে ${toBn(PRELIM_TOTAL)} প্রশ্নে ${toBn(PRELIM_MINUTES)} মিনিট ধরলে ${toBn(Math.round(limit))} সেকেন্ডের নিচে থাকতে হবে।` });
  }
  if (model.cutoff200 != null && model.last) {
    const margin = model.last.m.pct * PRELIM_TOTAL - model.cutoff200;
    if (margin >= 0) out.push({ pri: 5, tone: "green", text: `শেষ মডেল টেস্টে কাট অফের চেয়ে প্রায় ${toBn(Math.round(margin))} নম্বর ওপরে (২০০-র স্কেলে)। আসল BCS কাট অফ আরও কঠিন, তাই ব্যবধান বাড়ান।` });
    else out.push({ pri: 1, tone: "red", text: `শেষ মডেল টেস্টে কাট অফের চেয়ে প্রায় ${toBn(Math.round(-margin))} নম্বর নিচে (২০০-র স্কেলে)।` });
  }
  const comp = competition(state);
  if (comp && comp.n >= 4) {
    if (comp.level === "behind") out.push({ pri: 2, tone: "red", text: `শেষ ${toBn(comp.n)}টা ফলের ${toBn(comp.n - comp.passes)}টায় কাট অফ ছুঁতে পারেননি। স্কোর ও নির্ভুলতা বাড়ানোর দিকে জোর দিন।` });
    else if (comp.level === "ahead") out.push({ pri: 6, tone: "green", text: `শেষ ${toBn(comp.n)}টার ${toBn(comp.passes)}টায় টিকেছেন। কোচিংয়ের কাট অফ আসলের চেয়ে নরম হতে পারে, তাই ব্যবধান বাড়িয়ে রাখুন।` });
  }
  if (est && est.target != null && est.target - est.value > 5) {
    out.push({ pri: 2, tone: "yellow", text: `লক্ষ্য ${toBn(est.target)} থেকে প্রায় ${toBn(Math.round(est.target - est.value))} নম্বর পিছিয়ে আছেন।` });
  }
  let tbu = 0;
  for (const r of routines) tbu += takenButUnread(state, r).length;
  if (tbu > 0) out.push({ pri: 3, tone: "yellow", text: `${toBn(tbu)}টা টপিকে পরীক্ষা দেওয়া হয়ে গেছে, কিন্তু একবারও পড়া হয়নি।` });
  for (const r of routines) {
    const pace = paceInfo(state, r, now);
    if (r.follow !== false && pace.status === "behind") out.push({ pri: 3, tone: "yellow", text: `“${r.name}” রুটিনে ${toBn(-pace.diffDays)} দিন পিছিয়ে। আজ ${toBn(pace.quota)}টা পড়লে ধরা যাবে।` });
  }
  out.sort((a, b) => a.pri - b.pri);
  return out.slice(0, 4);
}


/**
 * Standing against the field, from whatever the person knew about each result: an explicit "passed / not passed",
 * the cut-off, or rank among examinees compared with the share that gets selected. Any of these may be missing,
 * and cut-offs from coaching are soft (thin or bot-filled rooms lower them), so every outcome carries its basis.
 */
export function resultOutcome(a) {
  const m = resultMeta(a);
  if (a.passed === "yes" || a.passed === "no") return { passed: a.passed === "yes", basis: "নিজে জানিয়েছেন", ratio: null };
  if (m.topPct != null && isNum(a.selectPct) && a.selectPct > 0) {
    const ratio = m.topPct / (a.selectPct / 100);       // <= 1: inside the selected share
    return { passed: ratio <= 1, basis: "র‍্যাংক ও নির্বাচনের হার", ratio };
  }
  if (m.cutMargin != null) return { passed: m.cutMargin >= 0, basis: "কাট অফ", ratio: null, margin: m.outOf ? m.cutMargin / m.outOf : null };
  return null;
}

export function competition(state, take = 8) {
  const all = [
    ...liveAttempts(state).map((a) => ({ a, kind: "routine" })),
    ...(state.tests || []).map((a) => ({ a, kind: a.type })),
  ].sort((x, y) => x.a.at - y.a.at);
  const rows = [];
  for (const { a, kind } of all) {
    const o = resultOutcome(a);
    if (o) rows.push({ at: a.at, kind, ...o });
  }
  const last = rows.slice(-take);
  if (!last.length) return null;
  const passes = last.filter((r) => r.passed).length;
  const ratios = last.map((r) => r.ratio).filter((v) => v != null).sort((x, y) => x - y);
  const margins = last.map((r) => r.margin).filter((v) => v != null);
  const rate = passes / last.length;
  const rec = last.slice(-3);
  const recRate = rec.filter((r) => r.passed).length / rec.length;
  const confidence = last.length >= 6 ? "high" : last.length >= 3 ? "medium" : "low";
  const bases = [...new Set(last.map((r) => r.basis))];
  const level = last.length < 3 ? "early" : rate >= 0.75 && recRate >= 0.67 ? "ahead" : rate >= 0.4 ? "border" : "behind";
  return {
    rows: last, n: last.length, passes, rate, recRate, confidence, bases, level,
    medianRatio: ratios.length ? ratios[Math.floor(ratios.length / 2)] : null,
    avgMargin: avg(margins),
  };
}


/**
 * Every result the learner has entered, grouped by where it came from. One place to see that nothing is left out:
 * routine exams, model tests, subject tests, course exams (daily / weekly / written) and other-job exams.
 */
export function resultsBySource(state) {
  const groups = [
    { id: "routine", label: "রুটিনের পরীক্ষা", list: liveAttempts(state) },
    { id: "model", label: "মডেল টেস্ট", list: allTests(state, "model") },
    { id: "subject", label: "বিষয়ভিত্তিক টেস্ট", list: allTests(state, "subject") },
    { id: "daily", label: "ডেইলি কুইজ", list: allTests(state, "course").filter((t) => t.courseKind === "daily") },
    { id: "weekly", label: "সাপ্তাহিক পরীক্ষা", list: allTests(state, "course").filter((t) => t.courseKind === "weekly") },
    { id: "written", label: "রিটেন এক্সাম", list: allTests(state, "course").filter((t) => t.courseKind === "written") },
    { id: "other", label: "অন্য চাকরির পরীক্ষা", list: allTests(state, "other") },
  ];
  return groups.map((g) => {
    const list = [...g.list].sort((a, b) => a.at - b.at);
    const pcts = list.map((a) => attemptResult(a).pct).filter((p) => p != null);
    return {
      id: g.id, label: g.label, n: list.length, scored: pcts.length, pcts,
      avg: avg(pcts), last: pcts.length ? pcts[pcts.length - 1] : null,
      lastAt: list.length ? list[list.length - 1].at : null,
      recent: avg(pcts.slice(-3)), prev: pcts.length >= 6 ? avg(pcts.slice(-6, -3)) : null,
    };
  }).filter((g) => g.n > 0);
}
