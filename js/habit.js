// "অভ্যাস" tab and its home widget. Logic in habit-data.js.
import { h, openModal, icon, toast } from "./ui.js";
import { toBn, dayKey } from "./logic.js";
import * as H from "./habit-data.js";

const DOW = ["র", "সো", "ম", "বু", "বৃ", "শু", "শ"];
const dow = (key) => DOW[new Date(key + "T12:00:00").getDay()];

function editHabit(c, hb) {
  const isNew = !hb;
  openModal((close) => {
    let ic = H.ICONS.includes(hb?.icon) ? hb.icon : "bolt";
    const title = h("input", { class: "input", value: hb?.title || "", maxLength: 120, placeholder: "যেমন: ১০টা নতুন শব্দ শেখা", "aria-label": "অভ্যাসের নাম" });
    const row = h("div", { class: "icon-pick", role: "radiogroup", "aria-label": "আইকন" });
    const paint = () => row.replaceChildren(...H.ICONS.map((i) => h("button", { type: "button", class: "ip" + (i === ic ? " on" : ""), role: "radio", "aria-checked": String(i === ic), "aria-label": i, on: { click: () => { ic = i; paint(); } } }, icon(i, 22))));
    paint();
    const err = h("div", { class: "err", role: "alert" });
    return h("div", null, h("h2", null, isNew ? "নতুন অভ্যাস" : "অভ্যাস"), title, row, err,
      h("div", { class: "modal-actions" },
        !isNew ? h("button", { class: "btn danger", type: "button", on: { click: () => { close(); c.commit(() => { c.state.habits = c.state.habits.filter((x) => x.id !== hb.id); }); } } }, "মুছুন") : null,
        h("button", { class: "btn primary", type: "button", on: { click: () => {
          if (!title.value.trim()) { err.textContent = "অভ্যাসের নাম দিন।"; return; }
          let ok = true;
          c.commit(() => { if (isNew) ok = !!H.addHabit(c.state, { title: title.value, icon: ic }); else Object.assign(hb, { title: title.value.trim().slice(0, 120), icon: ic }); });
          if (!ok) { err.textContent = "যোগ করা যায়নি।"; return; }
          close();
        } } }, "সংরক্ষণ")));
  });
}

const flip = (c, hb, key) => c.commit(() => { H.toggleDay(hb, key); });

export function habitPanel(c) {
  const list = c.state.habits || [], today = dayKey(Date.now());
  const root = h("div", { class: "habit" });
  const p = H.todayProgress(c.state);
  root.append(h("div", { class: "card hb-head" },
    h("div", null, h("b", { class: "hb-big" }, `${toBn(p.done)}/${toBn(p.total)}`), h("span", { class: "muted small" }, p.total ? (p.done === p.total ? " আজ সব শেষ" : " আজ করা হয়েছে") : " অভ্যাস নেই")),
    h("button", { class: "btn primary small", type: "button", "aria-label": "অভ্যাস যোগ করুন", on: { click: () => editHabit(c, null) } }, "+")));
  if (!list.length) {
    root.append(h("div", { class: "card empty" }, h("p", null, "ছোট অভ্যাস রোজ করলেই বড় ফল। একটা বেছে শুরু করুন।"),
      h("div", { class: "chips" }, ...H.SUGGESTIONS.map(([t, i]) => h("button", { class: "chip-btn", type: "button", on: { click: () => c.commit(() => { H.addHabit(c.state, { title: t, icon: i }); }) } }, t)))));
    return root;
  }
  for (const hb of list) {
    const done = H.isDone(hb, today), st = H.streak(hb);
    root.append(h("div", { class: "card hb-row" + (done ? " done" : "") },
      h("div", { class: "hb-top" },
        h("button", { class: "hb-main", type: "button", "aria-label": hb.title + " বদলান", on: { click: () => editHabit(c, hb) } },
          h("span", { class: "plan-ic" }, icon(H.ICONS.includes(hb.icon) ? hb.icon : "bolt", 22)),
          h("span", { class: "grow" }, h("span", { class: "plan-t" }, hb.title),
            h("span", { class: "tiny muted" }, `ধারাবাহিক ${toBn(st)} দিন · সেরা ${toBn(H.bestStreak(hb))} · ৩০ দিনে ${toBn(Math.round(H.rate(hb) * 100))}%`))),
        h("button", { class: "hb-check" + (done ? " on" : ""), type: "button", "aria-pressed": String(done), "aria-label": "আজ করেছি", on: { click: () => flip(c, hb, today) } }, icon("check", 22))),
      h("div", { class: "hb-dots", role: "group", "aria-label": "গত ৭ দিন" }, ...H.lastDays(hb).map((d) =>
        h("button", { class: "hb-dot" + (d.done ? " on" : "") + (d.today ? " now" : ""), type: "button", "aria-pressed": String(d.done), "aria-label": d.key, on: { click: () => flip(c, hb, d.key) } }, h("i", null), h("small", null, dow(d.key)))))));
  }
  root.append(h("p", { class: "tiny muted" }, "নিচের বিন্দুতে চাপ দিয়ে গত ৭ দিনের যেকোনো দিন ঠিক করা যায়।"));
  return root;
}

export function habitWidget(c, mini) {
  const list = c.state.habits || [], today = dayKey(Date.now());
  if (!list.length) return mini(c, "habit", "অভ্যাস", h("p", { class: "small muted" }, "রোজকার ছোট অভ্যাস ঠিক করে ধারাবাহিকতা গড়ুন।"));
  const p = H.todayProgress(c.state);
  return mini(c, "habit", "অভ্যাস", h("div", { class: "small muted", style: "margin-bottom:4px" }, `আজ ${toBn(p.done)}/${toBn(p.total)}`),
    ...list.slice(0, 5).map((hb) => h("button", { class: "linkrow hb-w" + (H.isDone(hb, today) ? " done" : ""), type: "button", "aria-pressed": String(H.isDone(hb, today)), on: { click: () => flip(c, hb, today) } },
      h("span", { class: "hb-box" }, H.isDone(hb, today) ? icon("check", 14) : null), hb.title)));
}
