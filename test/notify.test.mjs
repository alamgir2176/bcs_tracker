import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../js/store.js";
import * as N from "../js/notify.js";
import * as T from "../js/tools-data.js";

const NOW = new Date(2026, 11, 5, 20, 0, 0).getTime();
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const mk = () => { const s = S.emptyState(NOW - 20 * 864e5); S.stampState(s); return s; };

test("usage notes appear once each at 30, 60 and 120 minutes", () => {
  const s = mk(), data = N.loadList(mem());
  assert.equal(N.evaluate(s, data, { now: NOW, usageMins: 10 }).length, 0);
  let got = N.evaluate(s, data, { now: NOW, usageMins: 31 });
  assert.deepEqual(got.map((x) => x.id.split(":").pop()), ["30"]);
  N.addItems(data, got, NOW);
  got = N.evaluate(s, data, { now: NOW, usageMins: 31 }); assert.equal(got.length, 0);
  got = N.evaluate(s, data, { now: NOW, usageMins: 125 }); assert.deepEqual(got.map((x) => x.id.split(":").pop()), ["60", "120"]);
});

test("the usage clock adds up per day and is read back", () => {
  const st = mem();
  assert.equal(N.addUsage(st, 600, NOW), 10); assert.equal(N.addUsage(st, 1500, NOW), 35);
  assert.equal(N.usageToday(st, NOW), 35); assert.equal(N.usageToday(st, NOW + 864e5), 0);
});

test("name: own name first, then the first word of the Google name", () => {
  const s = mk(); assert.equal(N.personName(s, "Rahim Uddin"), "Rahim");
  s.settings.name = "রাহিম"; assert.equal(N.personName(s, "Rahim Uddin"), "রাহিম");
  assert.match(N.greeting("রাহিম", NOW), /রাহিম/); assert.equal(N.greeting("", NOW), "শুভ রাত্রি");
});

test("task and countdown messages use the name, once per key", () => {
  const s = mk(); s.settings.name = "সোনিয়া";
  T.addTask(s, { title: "x", due: "2026-12-05" }, NOW);
  s.countdowns.push({ id: "c1", title: "প্রিলি", date: "2026-12-12", time: "" });
  const data = N.loadList(mem());
  const got = N.evaluate(s, data, { now: NOW, name: "সোনিয়া" });
  assert.ok(got.some((x) => x.kind === "tasks" && x.text.startsWith("সোনিয়া, ")));
  assert.ok(got.some((x) => x.kind === "countdown" && x.id === "cd:c1:7"));
  N.addItems(data, got, NOW);
  assert.equal(N.evaluate(s, data, { now: NOW, name: "সোনিয়া" }).length, 0);
});

test("a day never gets more than three content messages, and kinds can be switched off", () => {
  const s = mk();
  T.addTask(s, { title: "x", due: "2026-12-05" }, NOW);
  for (let i = 0; i < 5; i++) s.countdowns.push({ id: "c" + i, title: "t" + i, date: "2026-12-06", time: "" });
  const data = N.loadList(mem());
  assert.ok(N.evaluate(s, data, { now: NOW }).filter((x) => x.kind !== "usage").length <= 3);
  s.settings.notifOff = ["tasks", "countdown"];
  assert.equal(N.evaluate(s, data, { now: NOW }).length, 0);
});

test("list is trimmed, unread counted and marked read", () => {
  const data = N.loadList(mem());
  N.addItems(data, Array.from({ length: 60 }, (_, i) => ({ id: "k" + i, kind: "tasks", title: "t", text: "x" })), NOW);
  assert.equal(data.items.length, 40); assert.equal(N.unreadCount(data), 40);
  N.markAllRead(data); assert.equal(N.unreadCount(data), 0);
});
