import test from "node:test";
import assert from "node:assert/strict";
import { searchEverything } from "../js/search.js";

const state = {
  routines: [{ id: "r1", name: "প্রিলি" }, { id: "r2", name: "লিখিত" }],
  exams: [{ id: "e1", routineId: "r1", name: "বাংলা সাহিত্য", subject: "bangla", topics: [{ id: "t1", name: "চর্যাপদ" }] }, { id: "e2", routineId: "r2", name: "গণিত", subject: "math", topics: [{ id: "t2", name: "চর্যাপদের ভাষা" }] }],
  reads: { t1: [1, 2] }, tasks: [{ id: "k", title: "চর্যাপদ পড়া", due: "2026-12-08", done: false }],
  cards: [{ id: "c", front: "abate", back: "হ্রাস পাওয়া (v)\nসমার্থক: subside" }], notes: [{ id: "n", title: "নোট ১", body: "আজ চর্যাপদ নিয়ে পড়েছি" }],
  roadmaps: [{ id: "rm", title: "প্রিলি রোডম্যাপ", steps: [{ id: "s", title: "চর্যাপদ শেষ", date: "" }] }], countdowns: [], events: [{ id: "ev", title: "মডেল টেস্ট", date: "2027-01-01" }], plans: [],
};
test("search covers every routine's topics, tools and cards", () => {
  const r = searchEverything(state, null, "চর্যাপদ", { holidays: [] });
  const ids = r.sections.map((s) => s.id);
  for (const id of ["topics", "tasks", "notes", "road"]) assert.ok(ids.includes(id), id);
  assert.equal(r.sections.find((s) => s.id === "topics").items.length, 2);   // both routines
  assert.equal(searchEverything(state, null, "abate").sections[0].id, "cards");
  assert.equal(searchEverything(state, null, "হ্রাস").sections[0].id, "cards");   // by Bangla meaning
});
test("pages and settings are findable by what they hold", () => {
  const r = searchEverything(state, null, "ব্যাকআপ");
  assert.equal(r.sections[0].id, "pages"); assert.equal(r.sections[0].items[0].to, "settings");
  assert.equal(searchEverything(state, null, "   ").total, 0);
  const h = searchEverything(state, null, "বিজয়", { holidays: [{ date: "2026-12-16", name: "বিজয় দিবস" }] });
  assert.equal(h.sections[0].id, "cal");
});
