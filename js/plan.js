// "দিনের ছক" tab and its home widget. Logic in plan-data.js.
import { h, openModal, icon } from "./ui.js";
import { toBn } from "./logic.js";
import * as P from "./plan-data.js";
import * as T from "./tools-data.js";

const clockBn = (t) => { const m = P.toMin(t); if (m == null) return ""; const hh = Math.floor(m / 60); return `${toBn(((hh + 11) % 12) + 1)}:${toBn(String(m % 60).padStart(2, "0"))}`; };
const ap = (t) => (P.toMin(t) < 720 ? "AM" : "PM");
const nowMin = () => { const n = new Date(); return n.getHours() * 60 + n.getMinutes(); };
const leftText = (m) => (m >= 60 ? `${toBn(Math.floor(m / 60))} ঘ. ${m % 60 ? toBn(m % 60) + " মি." : ""}` : `${toBn(m)} মি.`);
const isStudy = (b) => P.STUDY_ICONS.includes(P.iconKey(b.icon));

function editBlock(c, b, day) {
  const isNew = !b;
  openModal((close) => {
    let ic = P.iconKey(b?.icon);
    const title = h("input", { class: "input", value: b?.title || "", maxLength: 120, placeholder: "কী করবেন", "aria-label": "কাজের নাম" });
    const st = h("input", { class: "input", type: "time", value: b?.start || "", "aria-label": "শুরু" });
    const en = h("input", { class: "input", type: "time", value: b?.end || "", "aria-label": "শেষ" });
    const err = h("div", { class: "err", role: "alert" });
    const row = h("div", { class: "icon-pick", role: "radiogroup", "aria-label": "আইকন" });
    const paint = () => row.replaceChildren(...P.ICONS.map((i) => h("button", { type: "button", class: "ip" + (i === ic ? " on" : ""), role: "radio", "aria-checked": String(i === ic), "aria-label": i, on: { click: () => { ic = i; paint(); } } }, icon(i, 22))));
    paint();
    return h("div", null, h("h2", null, isNew ? "নতুন ব্লক" : "ব্লক"), title, row,
      h("div", { class: "inline", style: "margin-top:8px" }, st, h("span", { class: "muted", style: "align-self:center" }, "–"), en), err,
      h("div", { class: "modal-actions" },
        !isNew ? h("button", { class: "btn danger", type: "button", on: { click: () => { close(); c.commit(() => { c.state.plans = c.state.plans.filter((x) => x.id !== b.id); }); } } }, "মুছুন") : null,
        h("button", { class: "btn primary", type: "button", on: { click: () => {
          if (!title.value.trim() || P.toMin(st.value) == null || P.toMin(en.value) == null || st.value === en.value) { err.textContent = "নাম, শুরু ও শেষের সময় দিন।"; return; }
          let ok = true;
          c.commit(() => { if (isNew) ok = !!P.addBlock(c.state, { title: title.value, start: st.value, end: en.value, icon: ic, day }); else Object.assign(b, { title: title.value.trim().slice(0, 120), start: st.value, end: en.value, icon: ic }); });
          if (!ok) { err.textContent = "যোগ করা যায়নি।"; return; }
          close();
        } } }, "সংরক্ষণ")));
  });
}

export function planPanel(c, live) {
  const ui = c.ui;
  ui.planDay ||= "all";
  const day = ui.planDay, blocks = P.blocksOf(c.state, day);
  const root = h("div", { class: "card plan" });
  const seg = h("div", { class: "seg", role: "tablist" }, [["all", "প্রতিদিন"], ["fri", "শুক্রবার"]].map(([k, l]) => h("button", { type: "button", role: "tab", "aria-selected": String(day === k), on: { click: () => { ui.planDay = k; c.render(); } } }, l)));
  root.append(h("div", { class: "spread", style: "margin-bottom:10px" }, seg, h("button", { class: "btn primary small", type: "button", "aria-label": "ব্লক যোগ করুন", on: { click: () => editBlock(c, null, day) } }, "+")));
  if (!blocks.length) {
    root.append(h("div", { class: "empty" }, h("div", { class: "plan-ic big" }, icon("plan", 34)), h("p", null, day === "fri" ? "শুক্রবারের আলাদা ছক নেই; প্রতিদিনেরটাই চলবে।" : "আপনার ২৪ ঘণ্টা ভাগ করুন।"),
      day === "all" ? h("button", { class: "btn", type: "button", on: { click: () => c.commit(() => P.seedSample(c.state)) } }, "নমুনা ছক বসান") : null));
    return root;
  }
  const study = P.studyMins(blocks);
  const strip = h("div", { class: "plan-strip", role: "img", "aria-label": "২৪ ঘণ্টার ছক" }, blocks.map((b) => h("i", { class: isStudy(b) ? "s" : "", style: `left:${(P.toMin(b.start) / 1440) * 100}%;width:${(Math.min(P.span(b), 1440 - P.toMin(b.start)) / 1440) * 100}%`, title: b.title })), h("em", { class: "plan-now" }));
  root.append(strip, h("div", { class: "tiny muted plan-sum" }, icon("book", 14), ` ${T.fmtMins(study, toBn)}`));
  const list = h("div", { class: "plan-list" });
  const rows = blocks.map((b) => {
    const left = h("span", { class: "plan-left tiny", style: "display:block" });
    const bar = h("i", { class: "plan-fill" });
    const row = h("button", { class: "plan-row" + (isStudy(b) ? " study" : ""), type: "button", on: { click: () => editBlock(c, b, day) } },
      h("span", { class: "plan-time" }, h("b", null, clockBn(b.start)), h("small", null, ap(b.start))),
      h("span", { class: "plan-ic" }, icon(P.iconKey(b.icon), 22)),
      h("span", { class: "grow" }, h("span", { class: "plan-t" }, b.title), h("span", { class: "tiny muted" }, `${T.fmtMins(P.span(b), toBn)} · ${clockBn(b.end)} ${ap(b.end)}`), left),
      bar);
    return { b, row, left, bar };
  });
  list.append(...rows.map((r) => r.row));
  root.append(list);
  const paint = () => {
    const m = nowMin(), isToday = P.activeDay(c.state, new Date().getDay()) === day;
    strip.querySelector(".plan-now").style.cssText = `left:${(m / 1440) * 100}%;display:${isToday ? "block" : "none"}`;
    const { cur } = P.nowAndNext(blocks, m);
    for (const r of rows) {
      const on = isToday && cur?.block === r.b;
      r.row.classList.toggle("now", on);
      r.left.textContent = on ? `এখন · ${leftText(cur.left)} বাকি` : "";
      r.bar.style.width = on ? `${(cur.into / cur.len) * 100}%` : "0";
    }
  };
  paint(); live?.(paint);
  return root;
}

/** Home widget: what is on now and what comes next. */
export function planWidget(c, mini, live) {
  const blocks = P.blocksOf(c.state, P.activeDay(c.state, new Date().getDay()));
  if (!blocks.length) return mini(c, "plan", "এখন কী", h("p", { class: "small muted" }, "দিনের ছক বানান"));
  const a = h("div", { class: "plan-now-line" }), b = h("div", { class: "tiny muted" });
  const paint = () => {
    const { cur, next } = P.nowAndNext(blocks, nowMin());
    a.replaceChildren(...(cur ? [icon(P.iconKey(cur.block.icon), 18), ` ${cur.block.title} · ${leftText(cur.left)} বাকি`] : ["ফাঁকা সময়"]));
    b.replaceChildren(...(next ? [`পরে: `, icon(P.iconKey(next.block.icon), 13), ` ${next.block.title} · ${clockBn(next.block.start)} ${ap(next.block.start)}`] : []));
  };
  paint(); live?.(paint);
  return mini(c, "plan", "এখন কী", a, b);
}
