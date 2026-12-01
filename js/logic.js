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
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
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

/** "unread" | "partial" | "good" — colours red / yellow / green. */
export function topicStatus(count, target) {
  if (count <= 0) return "unread";
  if (count >= target) return "good";
  return "partial";
}

/* ---------- attempts ---------- */

/** Resolve an attempt's marks. If right/wrong are given the score is computed from them. */
export function attemptResult(a) {
  const hasCounts = Number.isFinite(a.right) && Number.isFinite(a.wrong);
  let score = a.score;
  let negApplied = false;
  if (hasCounts) {
    negApplied = !!a.neg;
    score = a.right - (negApplied ? a.wrong * 0.5 : 0);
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

export function examStats(state, exam, target) {
  const total = exam.topics.length;
  let read1 = 0, good = 0, depthSum = 0, unread = 0, partial = 0;
  for (const t of exam.topics) {
    const c = readCount(state, t.id);
    if (c >= 1) read1++;
    if (c >= target) good++;
    if (c === 0) unread++;
    else if (c < target) partial++;
    depthSum += Math.min(c, target);
  }
  const attempts = examAttempts(state, exam.id);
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
    const atts = examAttempts(state, e.id);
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
export function pickToday(state, routine, size, excludeIds = [], now = Date.now()) {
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
  return Math.min(40, Math.max(3, pace.quota));
}

/** Topics from exams that were taken but never read. */
export function takenButUnread(state, routine) {
  const target = routine.targetReads;
  const out = [];
  for (const e of routineExams(state, routine.id)) {
    if (!examAttempts(state, e.id).length) continue;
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
  const l = examAttempts(state, examId).map((a) => attemptResult(a).pct).filter((p) => p != null);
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
  const thisWeek = state.attempts.filter((a) => examIds.has(a.examId) && a.at >= from && a.at <= now);
  const prevWeek = state.attempts.filter((a) => examIds.has(a.examId) && a.at >= from - 7 * DAY && a.at < from);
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
    const seen = new Set();
    p.exams.forEach((e, i) => {
      const where = `পরীক্ষা #${i + 1}`;
      if (!e.id) errs.push(`${where}: id নেই`);
      if (!e.name) errs.push(`${where}: নাম নেই`);
      if (!(e.marks > 0)) errs.push(`${where}: নম্বর ঠিক নেই`);
      if (!Array.isArray(e.topics) || !e.topics.length) errs.push(`${where}: টপিক নেই`);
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
  const atts = examAttempts(state, exam.id);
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

export const TEST_LABEL = { model: "মডেল টেস্ট", subject: "বিষয়ভিত্তিক টেস্ট", other: "অন্য চাকরির পরীক্ষা" };

export function allTests(state, type) {
  return (state.tests || []).filter((t) => !type || t.type === type).sort((a, b) => a.at - b.at);
}

const isNum = (v) => Number.isFinite(v);

/** Everything we can say about one result (attempt or test). Missing optional data stays null. */
export function resultMeta(a) {
  const res = attemptResult(a);
  const hasRW = isNum(a.right) && isNum(a.wrong);
  const questions = hasRW && isNum(a.skipped) ? a.right + a.wrong + a.skipped : res.outOf;
  const answered = hasRW ? a.right + a.wrong : null;
  return {
    ...res,
    questions,
    accuracy: answered > 0 ? a.right / answered : null,
    secPerQ: isNum(a.timeMin) && a.timeMin > 0 && questions > 0 ? (a.timeMin * 60) / questions : null,
    cutMargin: isNum(a.cutoff) && res.score != null ? res.score - a.cutoff : null,
    topPct: isNum(a.rank) && isNum(a.examinees) && a.examinees > 0 ? a.rank / a.examinees : null,
    negLoss: hasRW && a.neg ? a.wrong * 0.5 : null,
  };
}
