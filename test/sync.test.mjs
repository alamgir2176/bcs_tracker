import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as S from "../js/store.js";
import * as Y from "../js/sync.js";

const pack = JSON.parse(readFileSync(new URL("../data/important-topics.json", import.meta.url), "utf8"));
const clone = (x) => JSON.parse(JSON.stringify(x));
const mk = () => { const s = S.emptyState(); S.addPack(s, pack); Y.stamp(s); return s; };
// "device": a copy that went through a save, like the app does
const save = (s, now) => { Y.stamp(s, now); return s; };

test("first stamp is a baseline: nothing is marked as edited", () => {
  const s = mk();
  assert.ok(s.exams.every((e) => e.u === 1));
  assert.deepEqual(s.sync.tomb, {});
});

test("an edit stamps only the changed record", () => {
  const s = mk(); const e = s.exams[3];
  e.name = e.name + " (সম্পাদিত)";
  save(s, 5000);
  assert.equal(e.u, 5000);
  assert.equal(s.exams.filter((x) => x.u === 5000).length, 1);
});

test("two devices: reads from both survive", () => {
  const base = mk();
  const a = clone(base), b = clone(base);
  const t1 = a.exams[0].topics[0].id, t2 = b.exams[1].topics[0].id;
  S.markRead(a, t1, 1000); save(a, 1000);
  S.markRead(b, t2, 2000); save(b, 2000);
  const m = Y.merge(a, Y.forCloud(b));
  assert.deepEqual(m.reads[t1], [1000]);
  assert.deepEqual(m.reads[t2], [2000]);
  const m2 = Y.merge(b, Y.forCloud(a));            // order does not matter
  assert.deepEqual(Object.keys(m2.reads).sort(), Object.keys(m.reads).sort());
});

test("an undone read stays undone after merging with a device that still has it", () => {
  const base = mk(); const t = base.exams[0].topics[0].id;
  S.markRead(base, t, 1000); save(base, 1000);
  const a = clone(base), b = clone(base);
  S.undoRead(a, t); save(a, 3000);
  const m = Y.merge(b, Y.forCloud(a));
  assert.equal(m.reads[t], undefined);
});

test("a delete on one device is not undone by the other", () => {
  const base = mk();
  const a = clone(base), b = clone(base);
  const e = a.exams[0];
  S.addAttempt(base, { examId: e.id, score: 10, outOf: 25 }, base.routines[0]); save(base, 1500);
  const a2 = clone(base), b2 = clone(base);
  S.deleteAttempt(a2, a2.attempts[0].id); save(a2, 4000);
  const m = Y.merge(b2, Y.forCloud(a2));
  assert.equal(m.attempts.length, 0);
});

test("edit after a delete wins; newer edit wins over older", () => {
  const base = mk();
  S.addAttempt(base, { examId: base.exams[0].id, score: 10, outOf: 25 }, base.routines[0]); save(base, 1500);
  const a = clone(base), b = clone(base);
  S.updateAttempt(a, a.attempts[0].id, { score: 12 }); save(a, 3000);
  S.updateAttempt(b, b.attempts[0].id, { score: 20 }); save(b, 4000);
  const m = Y.merge(a, Y.forCloud(b));
  assert.equal(m.attempts[0].score, 20);
  const m2 = Y.merge(b, Y.forCloud(a));
  assert.equal(m2.attempts[0].score, 20);
});

test("new routine on one device and a test on the other both arrive", () => {
  const base = mk();
  const a = clone(base), b = clone(base);
  S.addRoutine(a, { name: "নতুন", days: 30, startDate: "2026-12-01", targetReads: 2 }); save(a, 2000);
  S.addTest(b, { type: "model", name: "মডেল", score: 100, outOf: 200 }, 2500); save(b, 2600);
  const m = Y.merge(a, Y.forCloud(b));
  assert.equal(m.routines.length, base.routines.length + 1);
  assert.equal(m.tests.length, 1);
});

test("deleting a routine on one device removes its exams everywhere", () => {
  const base = mk();
  const a = clone(base), b = clone(base);
  S.deleteRoutine(a, a.routines[0].id); save(a, 5000);
  const m = Y.merge(b, Y.forCloud(a));
  assert.equal(m.routines.length, 0);
  assert.equal(m.exams.length, 0);
});

test("merge is idempotent and leaves nothing to upload", () => {
  const base = mk();
  S.markRead(base, base.exams[0].topics[0].id, 1000); save(base, 1000);
  const m = Y.merge(base, Y.forCloud(base));
  assert.ok(Y.sameForCloud(m, base));
  const m2 = Y.merge(m, Y.forCloud(m));
  assert.ok(Y.sameForCloud(m2, m));
});

test("after a merge nothing is treated as a fresh edit", () => {
  const a = mk(), b = clone(a);
  S.markRead(b, b.exams[2].topics[0].id, 7000); save(b, 7000);
  const m = Y.merge(a, Y.forCloud(b));
  const before = m.exams.map((e) => e.u).join();
  Y.stamp(m, 99999);
  assert.equal(m.exams.map((e) => e.u).join(), before);
});

test("restore from a backup wins over older cloud copies", () => {
  const cloud = mk();
  const backup = clone(cloud);
  backup.exams[0].name = "ব্যাকআপের নাম";
  Y.touchAll(backup, 9000);
  const m = Y.merge(backup, Y.forCloud(cloud));
  assert.equal(m.exams[0].name, "ব্যাকআপের নাম");
});

test("forCloud carries no per-device fingerprints", () => {
  const s = mk();
  const c = Y.forCloud(s);
  assert.deepEqual(Object.keys(c.sync).sort(), ["tomb", "u"]);
});

test("a fresh install adopts the cloud copy instead of doubling the default routine", () => {
  const cloud = mk(); S.markRead(cloud, cloud.exams[0].topics[0].id, 1000); Y.stamp(cloud, 1000);
  const fresh = S.emptyState(); S.addPack(fresh, pack);       // the app seeds this on first run
  assert.ok(Y.isPristine(fresh));
  const got = Y.adoptRemote(Y.forCloud(cloud));
  assert.equal(got.routines.length, cloud.routines.length);
  assert.ok(!Y.isPristine(got) || Object.keys(got.reads).length > 0);
  assert.ok(Y.sameForCloud(got, cloud));
});

test("device-only settings never make two devices rewrite each other", () => {
  const a = mk(), b = clone(a);
  a.settings.lastBackupAt = 111; b.settings.lastBackupAt = 222; b.settings.seeded = true;
  const m = Y.merge(a, Y.forCloud(b));
  assert.ok(Y.sameForCloud(m, b));
  assert.equal(m.settings.lastBackupAt, 111);
});

test("saving twice without changes stamps nothing the second time", () => {
  const s = mk();
  Y.stamp(s, 1000); const u1 = JSON.stringify(s.sync.u);
  Y.stamp(s, 2000);
  assert.equal(JSON.stringify(s.sync.u), u1);
  assert.ok(s.exams.every((e) => e.u === 1));
});
