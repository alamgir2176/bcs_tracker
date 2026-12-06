// Calendar tab, "today's schedule" widget and the small clock. Data logic lives in cal-data.js.
import { h, openModal } from "./ui.js";
import { toBn, dayKey } from "./logic.js";
import * as C from "./cal-data.js";
import * as T from "./tools-data.js";

const dots = (items) => {
  const kinds = [...new Set(items.map((i) => i.kind))].filter((k) => k !== "hol").slice(0, 3);
  return h("span", { class: "cal-dots", "aria-hidden": "true" }, kinds.map((k) => h("i", { style: `background:${C.KINDS[k].color}` })));
};
const hhmm = (t) => { if (!t) return ""; const [hh, mm] = t.split(":").map(Number); return `${toBn(((hh + 11) % 12) + 1)}:${toBn(String(mm).padStart(2, "0"))} ${hh < 12 ? "সকাল" : "বিকাল"}`; };

/** Label + sub-label for one aggregated item. */
function itemText(it) {
  if (it.kind === "card") return [`${toBn(it.n)}টা কার্ড রিভিউ`, ""];
  if (it.kind === "study") return [`পড়েছেন ${T.fmtMins(it.mins, toBn)}`, ""];
  if (it.kind === "hol") return [it.title, it.approx ? "আনুমানিক" : ""];
  return [it.title, [hhmm(it.time), it.sub].filter(Boolean).join(" · ")];
}

const GO = { task: "tasks", road: "road", cd: "countdown", card: "flash", study: "timer" };

function itemRow(c, it, rerender) {
  const [t, sub] = itemText(it);
  const tag = it.kind === "event" || GO[it.kind] ? "button" : "div";
  const attrs = { class: "cal-item" + (it.done ? " done" : ""), ...(tag === "button" ? { type: "button" } : {}) };
  if (it.kind === "event") attrs.on = { click: () => editEvent(c, c.state.events.find((e) => e.id === it.id), null, rerender) };
  else if (GO[it.kind]) attrs.on = { click: () => c.go("tools/" + GO[it.kind]) };
  return h(tag, attrs, h("i", { class: "cal-dot", style: `background:${C.KINDS[it.kind].color}` }), h("span", { class: "grow" }, t), sub ? h("span", { class: "tiny muted" }, sub) : null);
}

/** Add or edit an event; from a day, a task can be added instead. */
function editEvent(c, ev, date, rerender) {
  const isNew = !ev;
  openModal((close) => {
    let kind = "event";
    const title = h("input", { class: "input", value: ev?.title || "", maxLength: 200, placeholder: "শিরোনাম", "aria-label": "শিরোনাম" });
    const d = h("input", { class: "input", type: "date", value: ev?.date || date || dayKey(Date.now()), "aria-label": "তারিখ" });
    const tm = h("input", { class: "input", type: "time", value: ev?.time || "", "aria-label": "সময়" });
    const err = h("div", { class: "err", role: "alert" });
    const seg = h("div", { class: "seg" });
    const paintSeg = () => { seg.replaceChildren(...[["event", "ইভেন্ট"], ["task", "কাজ"]].map(([k, l]) => h("button", { type: "button", class: "chip-btn", "aria-pressed": String(kind === k), on: { click: () => { kind = k; tm.style.display = k === "task" ? "none" : ""; paintSeg(); } } }, l))); };
    if (isNew) paintSeg();
    return h("div", null, h("h2", null, isNew ? "নতুন" : "ইভেন্ট"), isNew ? seg : null, title, h("div", { class: "inline", style: "margin-top:8px" }, d, tm), err,
      h("div", { class: "modal-actions" },
        !isNew ? h("button", { class: "btn danger", type: "button", on: { click: () => { close(); c.commit(() => { c.state.events = c.state.events.filter((e) => e.id !== ev.id); }); rerender?.(); } } }, "মুছুন") : null,
        h("button", { class: "btn primary", type: "button", on: { click: () => {
          if (!title.value.trim() || !d.value) { err.textContent = "শিরোনাম আর তারিখ দিন।"; return; }
          let ok = true;
          c.commit(() => {
            if (!isNew) { ev.title = title.value.trim().slice(0, 200); ev.date = d.value; ev.time = tm.value || ""; }
            else if (kind === "task") ok = !!T.addTask(c.state, { title: title.value, due: d.value });
            else ok = !!C.addEvent(c.state, { title: title.value, date: d.value, time: tm.value });
          });
          if (!ok) { err.textContent = "যোগ করা যায়নি।"; return; }
          close(); rerender?.();
        } } }, "সংরক্ষণ")));
  });
}

export function calendarPanel(c) {
  const today = dayKey(Date.now());
  const ui = c.ui;
  const base = ui.calMonth || { y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 };
  ui.calMonth = base;
  ui.calDay ||= today;
  const root = h("div", { class: "card cal" });
  const paint = () => {
    const { y, m } = ui.calMonth, idx = C.indexByDay(c.state);
    const days = C.monthGrid(y, m);
    const first = C.bnDate(`${y}-${String(m + 1).padStart(2, "0")}-01`), last = C.bnDate(`${y}-${String(m + 1).padStart(2, "0")}-${String(new Date(y, m + 1, 0).getDate()).padStart(2, "0")}`);
    const bn = first.m === last.m ? `${first.name} ${toBn(first.y)}` : `${first.name}–${last.name} ${toBn(last.y)}`;
    const step = (n) => { const dt = new Date(y, m + n, 1); ui.calMonth = { y: dt.getFullYear(), m: dt.getMonth() }; paint(); };
    const head = h("div", { class: "cal-head" },
      h("button", { class: "icon-btn", type: "button", "aria-label": "আগের মাস", on: { click: () => step(-1) } }, "‹"),
      h("div", { class: "cal-title" }, h("b", null, `${C.EN_MONTHS[m]} ${toBn(y)}`), h("span", { class: "tiny muted" }, bn)),
      h("button", { class: "icon-btn", type: "button", "aria-label": "পরের মাস", on: { click: () => step(1) } }, "›"),
      h("button", { class: "btn small", type: "button", on: { click: () => { ui.calMonth = { y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }; ui.calDay = today; paint(); } } }, "আজ"));
    const wd = h("div", { class: "cal-wd", "aria-hidden": "true" }, ["শনি", "রবি", "সোম", "মঙ্গল", "বুধ", "বৃহ", "শুক্র"].map((x, i) => h("span", { class: i === 6 ? "fri" : "" }, x)));
    const grid = h("div", { class: "cal-grid", role: "grid" }, days.map((k, i) => {
      if (!k) return h("span", { class: "cal-cell empty" });
      const items = idx.get(k) || [], hol = items.some((x) => x.kind === "hol");
      const cls = ["cal-cell", k === today ? "today" : "", k === ui.calDay ? "sel" : "", hol || i % 7 === 6 ? "off" : ""].join(" ");
      return h("button", { class: cls, type: "button", "aria-label": `${toBn(Number(k.slice(8)))} ${C.EN_MONTHS[m]}${hol ? ", ছুটি" : ""}`, "aria-pressed": String(k === ui.calDay), on: { click: () => { ui.calDay = k; paint(); } } }, h("b", null, toBn(Number(k.slice(8)))), dots(items));
    }));
    const k = ui.calDay, b = C.bnDate(k), items = idx.get(k) || [];
    const order = ["hol", "event", "cd", "task", "road", "card", "study"];
    items.sort((a, z) => order.indexOf(a.kind) - order.indexOf(z.kind) || (a.time || "99").localeCompare(z.time || "99"));
    const detail = h("div", { class: "cal-day" },
      h("div", { class: "spread" }, h("div", null, h("b", null, `${C.weekdayOf(k)}, ${toBn(Number(k.slice(8)))} ${C.EN_MONTHS[Number(k.slice(5, 7)) - 1]}`), h("div", { class: "tiny muted" }, `${toBn(b.d)} ${b.name} ${toBn(b.y)}`)),
        h("button", { class: "btn primary small", type: "button", "aria-label": "এই দিনে যোগ করুন", on: { click: () => editEvent(c, null, k, paint) } }, "+")),
      items.length ? h("div", { class: "cal-list" }, items.map((it) => itemRow(c, it, paint))) : h("p", { class: "tiny muted" }, "কিছু নেই"));
    root.replaceChildren(head, wd, grid, detail);
  };
  paint();
  return root;
}

/** Small clock + Bangla date. Updates once a minute and only while visible. */
export function clockNode() {
  const time = h("b", { class: "clk-t" }), date = h("span", { class: "clk-d" });
  const el = h("div", { class: "clk" }, time, date);
  const paint = () => {
    const n = new Date(), hh = n.getHours(), k = dayKey(n.getTime()), b = C.bnDate(k);
    time.textContent = `${toBn(((hh + 11) % 12) + 1)}:${toBn(String(n.getMinutes()).padStart(2, "0"))} ${hh < 12 ? "AM" : "PM"}`;
    date.textContent = `${toBn(b.d)} ${b.name} ${toBn(b.y)}`;
  };
  paint();
  const id = setInterval(() => { if (!el.isConnected) { clearInterval(id); return; } if (!document.hidden) paint(); }, 10000);
  return el;
}

/** Home widget: today's items and the next holiday. */
export function scheduleWidget(c, mini) {
  const today = dayKey(Date.now()), idx = C.indexByDay(c.state);
  const items = (idx.get(today) || []).filter((i) => i.kind !== "study");
  const nh = C.nextHoliday(today);
  const body = [];
  if (items.length) body.push(h("div", { class: "cal-list" }, items.slice(0, 4).map((it) => itemRow(c, it))));
  else body.push(h("p", { class: "small muted" }, "আজ কিছু নেই"));
  if (nh && nh.date !== today) { const diff = Math.round((new Date(nh.date) - new Date(today)) / 864e5); body.push(h("p", { class: "tiny muted" }, `ছুটি: ${nh.name} · ${toBn(diff)} দিন পর`)); }
  return mini(c, "cal", "আজকের সূচি", ...body);
}
