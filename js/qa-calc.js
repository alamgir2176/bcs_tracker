// প্রশ্ন বিশ্লেষণ: গণনা। ডেটা js/qdata.js (ডেটাবেসে যায় না)।
export const RECENT = 5;
const sum = (a) => a.reduce((s, x) => s + (x || 0), 0);

/** Indexes of the last `n` papers in which this subject was actually asked (special BCS lacked some subjects). */
export function recentIdx(subject, n = RECENT) {
  const idx = [];
  subject.papers.forEach((p, i) => { if (p != null) idx.push(i); });
  return idx.slice(-n);
}

/** Topics with total, recent count, share and a "rising" flag, sorted by "total" or "recent". */
export function rank(subject, sort = "total", n = RECENT) {
  const idx = recentIdx(subject, n);
  const recentAll = sum(idx.map((i) => subject.papers[i]));
  const rows = subject.topics.map((t) => {
    const recent = sum(idx.map((i) => t.v[i]));
    const shareAll = subject.total ? t.t / subject.total : 0;
    const shareRecent = recentAll ? recent / recentAll : 0;
    return { ...t, recent, rising: recent >= 3 && shareRecent >= 1.4 * shareAll, never: t.t === 0 };
  });
  const key = sort === "recent" ? (r) => r.recent * 1000 + r.t : (r) => r.t * 1000 + r.recent;
  return rows.sort((a, b) => key(b) - key(a));
}

export const askedPapers = (subject) => subject.papers.filter((p) => p != null).length;
