// Merge engine for cloud sync. No network or DOM here, so it can be tested in node.
//
// Idea: every record (routine, exam, attempt, test) carries `u`, the time it was last changed.
// Nothing in the rest of the app has to remember to set it: `stamp()` runs on every save, compares each record
// with a fingerprint taken at the previous save, and stamps whatever changed. A record that has disappeared leaves
// a tombstone, so a delete on one device is not undone by another device that still has the record.
// Reads are a list of timestamps per topic: merging is a union, an undo leaves a tombstone for that one timestamp.

const DAY = 864e5;
const COLL = { routines: "routine", exams: "exam", attempts: "attempt", tests: "test", tasks: "task", countdowns: "cd", notes: "note", roadmaps: "road", sessions: "sess", decks: "deck", cards: "card", events: "ev", plans: "blk", habits: "hab" };
const KV = ["today", "skipped"];          // per-routine objects: last writer wins
const TOMB_KEEP = 120 * DAY;

// Device clocks differ. When the app has measured how far this phone is from the server, edits are stamped in server time,
// so a phone whose clock is a day ahead cannot win every conflict just because its numbers are bigger.
let clockOffset = 0;
export function setClockOffset(ms) { clockOffset = Number.isFinite(ms) ? ms : 0; }
export const clockNow = () => Date.now() + clockOffset;

function hash(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return h >>> 0;
}
const body = (it) => { const { u, ...rest } = it; return stable(rest); };
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** JSON with sorted keys: two states with the same content give the same text. */
export function stable(v) {
  if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
  return JSON.stringify(v);
}

function fresh() { return { h: {}, rd: {}, u: {}, tomb: {} }; }

/**
 * Stamp changes made since the last call. `baseline` records the current content as "already known"
 * without marking anything as edited (used right after a merge or a restore).
 */
export function stamp(state, now = clockNow(), baseline = false) {
  const first = !state.sync;
  if (first) baseline = true;            // data from before sync existed: known, not "just edited"
  const sy = (state.sync ||= fresh());
  for (const k of ["h", "rd", "u", "tomb"]) sy[k] ||= {};
  const seen = new Set();

  for (const [coll, pre] of Object.entries(COLL)) {
    for (const it of state[coll] || []) {
      const key = pre + ":" + it.id;
      seen.add(key);
      const hh = hash(body(it));
      if (sy.h[key] !== hh) {
        if (!baseline) it.u = now;
        else if (it.u == null) it.u = 1;
        sy.h[key] = hh;
      } else if (it.u == null) it.u = 1;
    }
  }
  for (const key of Object.keys(sy.h)) {
    if (key.startsWith("kv:") || seen.has(key)) continue;
    if (!baseline) sy.tomb[key] = now;
    delete sy.h[key];
  }

  // today / skipped: one value per routine, compared as a whole
  const kvSeen = new Set(["kv:settings"]);
  for (const f of KV) {
    for (const [rid, val] of Object.entries(state[f] || {})) {
      const key = `kv:${f}:${rid}`; kvSeen.add(key);
      const hh = hash(stable(val));
      if (sy.h[key] !== hh) { sy.h[key] = hh; if (!baseline || sy.u[key] == null) sy.u[key] = baseline ? 1 : now; }
    }
  }
  for (const key of Object.keys(sy.h)) if (key.startsWith("kv:") && !kvSeen.has(key)) delete sy.h[key];
  { // settings
    const { lastBackupAt, seeded, ...shared } = state.settings || {};   // device-only fields are not "edits"
    const hh = hash(stable(shared));
    if (sy.h["kv:settings"] !== hh) { sy.h["kv:settings"] = hh; if (!baseline || sy.u.settings == null) sy.u.settings = baseline ? 1 : now; }
  }

  // reads: which timestamps vanished since last time (an undo)
  const reads = state.reads || {};
  for (const [t, list] of Object.entries(sy.rd)) {
    const cur = new Set(reads[t] || []);
    for (const ts of list) if (!cur.has(ts) && !baseline) sy.tomb[`rd:${t}:${ts}`] = now;
  }
  sy.rd = Object.fromEntries(Object.entries(reads).map(([t, l]) => [t, [...l]]));

  for (const [k, ts] of Object.entries(sy.tomb)) if (now - ts > TOMB_KEEP) delete sy.tomb[k];
  return first;
}

/** Everything the other devices need; the per-device fingerprints stay at home. */
export function forCloud(state) {
  const { sync, settings, ...rest } = state;
  const { lastBackupAt, seeded, ...shared } = settings || {};      // these two belong to one device
  return { ...rest, settings: shared, sync: { u: sync?.u || {}, tomb: sync?.tomb || {} } };
}

/** Record what the state holds now as already known (not "just edited"): used after seeding samples. */
export function markKnown(state) { stamp(state, clockNow(), true); }

/** After a restore from a backup: every record counts as just edited, so it wins over older cloud copies. */
export function touchAll(state, now = clockNow()) {
  for (const coll of Object.keys(COLL)) for (const it of state[coll] || []) it.u = now;
  const sy = (state.sync ||= fresh());
  sy.u ||= {};
  for (const f of KV) for (const rid of Object.keys(state[f] || {})) sy.u[`kv:${f}:${rid}`] = now;
  sy.u.settings = now;
  sy.h = {};
  stamp(state, now, true);
}

function mergeColl(a, b, pre, tomb) {
  const map = new Map();
  for (const it of a || []) map.set(it.id, it);
  for (const it of b || []) {
    const mine = map.get(it.id);
    if (!mine || (it.u || 0) > (mine.u || 0)) map.set(it.id, it);
  }
  const out = [];
  const order = [...(a || []).map((x) => x.id), ...(b || []).map((x) => x.id)];
  const done = new Set();
  for (const id of order) {
    if (done.has(id)) continue; done.add(id);
    const it = map.get(id);
    const t = tomb[pre + ":" + id];
    if (t != null && t >= (it.u || 0)) continue;        // deleted after its last edit
    out.push(it);
  }
  return out;
}

/** Merge two states (same schema). Never loses a record unless it was deleted on purpose. */
export function merge(local, remote) {
  const out = JSON.parse(JSON.stringify(local));
  if (!remote) return out;
  const R = JSON.parse(JSON.stringify(remote));
  const ls = out.sync || fresh(), rs = R.sync || fresh();
  const tomb = { ...(rs.tomb || {}) };
  for (const [k, v] of Object.entries(ls.tomb || {})) tomb[k] = Math.max(tomb[k] || 0, v);
  const u = {};
  const uAll = new Set([...Object.keys(ls.u || {}), ...Object.keys(rs.u || {})]);

  for (const [coll, pre] of Object.entries(COLL)) out[coll] = mergeColl(out[coll], R[coll], pre, tomb);

  // reads: union, minus undone ones
  const reads = {};
  for (const t of new Set([...Object.keys(out.reads || {}), ...Object.keys(R.reads || {})])) {
    const set = new Set([...(out.reads?.[t] || []), ...(R.reads?.[t] || [])]);
    const list = [...set].filter((ts) => !tomb[`rd:${t}:${ts}`]).sort((x, y) => x - y);
    if (list.length) reads[t] = list;
  }
  out.reads = reads;

  // per-routine objects and settings: newest writer wins
  for (const f of KV) {
    const merged = {};
    for (const rid of new Set([...Object.keys(out[f] || {}), ...Object.keys(R[f] || {})])) {
      const key = `kv:${f}:${rid}`;
      const lu = ls.u?.[key] ?? -1, ru = rs.u?.[key] ?? -1;
      const takeRemote = (R[f] || {})[rid] !== undefined && (ru > lu || (out[f] || {})[rid] === undefined);
      merged[rid] = takeRemote ? R[f][rid] : out[f][rid];
      u[key] = Math.max(lu, ru);
    }
    out[f] = merged;
  }
  {
    const lu = ls.u?.settings ?? -1, ru = rs.u?.settings ?? -1;
    if (R.settings && ru > lu) {
      const keep = { lastBackupAt: out.settings?.lastBackupAt, seeded: out.settings?.seeded };
      out.settings = { ...R.settings, ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v != null)) };
    }
    u.settings = Math.max(lu, ru);
  }
  for (const k of uAll) if (!(k in u)) u[k] = Math.max(ls.u?.[k] ?? 0, rs.u?.[k] ?? 0);

  out.createdAt = Math.min(out.createdAt || Infinity, R.createdAt || Infinity);

  // drop things whose parent is gone
  const rids = new Set(out.routines.map((r) => r.id));
  out.exams = out.exams.filter((e) => rids.has(e.routineId));
  const eids = new Set(out.exams.map((e) => e.id));
  out.attempts = out.attempts.filter((a) => eids.has(a.examId));
  const dids = new Set((out.decks || []).map((d) => d.id));
  out.cards = (out.cards || []).filter((c) => dids.has(c.deck));
  for (const f of KV) for (const rid of Object.keys(out[f])) if (!rids.has(rid)) delete out[f][rid];

  out.sync = { ...ls, u, tomb };
  stamp(out, clockNow(), true);                          // what we now hold is "known", not "edited"
  return out;
}

/** True when merging `remote` into `local` changed nothing on the remote side (no need to upload). */
export function sameForCloud(a, b) {
  return stable(forCloud(a)) === stable(forCloud(b));
}

/** A device with no reads, results or tests of its own (a fresh install) has nothing worth merging. */
export function isPristine(state) {
  return !Object.keys(state.reads || {}).length && !(state.attempts || []).length && !(state.tests || []).length && !(state.sync && state.sync.uid);
}

/** Take the cloud copy as this device's data. */
export function adoptRemote(remote) {
  const out = JSON.parse(JSON.stringify(remote));
  out.sync = { h: {}, rd: {}, u: { ...(remote.sync?.u || {}) }, tomb: { ...(remote.sync?.tomb || {}) } };
  stamp(out, clockNow(), true);
  return out;
}
