import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../js/store.js";
import * as Y from "../js/sync.js";

test("parseSafe drops prototype-pollution keys", () => {
  const o = S.parseSafe('{"a":1,"__proto__":{"x":1},"constructor":{"y":1}}');
  assert.equal(o.a, 1);
  assert.equal({}.x, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(o, "__proto__"), false);
});

test("checkShape accepts a normal state and rejects broken ones", () => {
  const s = S.emptyState();
  assert.equal(S.checkShape(JSON.parse(JSON.stringify(s))), "");
  assert.notEqual(S.checkShape(null), "");
  assert.notEqual(S.checkShape({ ...s, v: 99 }), "");
  assert.notEqual(S.checkShape({ ...s, routines: "x" }), "");
  assert.notEqual(S.checkShape({ ...s, reads: { t: ["a"] } }), "");
  assert.notEqual(S.checkShape({ ...s, exams: [{ id: "e", routineId: "r", topics: "oops" }] }), "");
  assert.notEqual(S.checkShape({ ...s, routines: [{ id: "r".repeat(300), name: "n" }] }), "");
});

test("clock offset: stamps use server time", () => {
  Y.setClockOffset(-86400000);
  const t = Date.now() - 86400000;
  assert.ok(Math.abs(Y.clockNow() - t) < 1000);
  Y.setClockOffset(0);
  assert.ok(Math.abs(Y.clockNow() - Date.now()) < 1000);
  Y.setClockOffset(NaN);
  assert.equal(Y.clockNow() > 0, true);
});
