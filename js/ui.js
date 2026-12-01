// Small DOM helpers. All text goes through textContent, so pasted topic names can never inject markup.

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else if (k in el && typeof v !== "string") el[k] = v;
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, v);
    }
  }
  append(el, kids);
  return el;
}

function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

/* ---------- toast ---------- */
let toastTimer = null;
export function toast(message, action) {
  const t = document.getElementById("toast");
  clear(t);
  t.append(h("span", null, message));
  if (action) {
    t.append(h("button", { type: "button", on: { click: () => { hideToast(); action.run(); } } }, action.label));
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 6500 : 3200);
}
export function hideToast() {
  const t = document.getElementById("toast");
  t.hidden = true;
  clearTimeout(toastTimer);
}

/* ---------- modal ---------- */
export function openModal(build) {
  const dlg = document.getElementById("modal");
  clear(dlg);
  const close = () => { if (dlg.open) dlg.close(); };
  const body = h("div", { class: "modal-in" });
  append(body, [build(close)]);
  dlg.append(body);
  dlg.onclick = (e) => { if (e.target === dlg) close(); };
  if (!dlg.open) dlg.showModal();
  return close;
}

export function confirmModal({ title, text, okLabel = "ঠিক আছে", danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const dlg = document.getElementById("modal");
    openModal((close) => h("div", null,
      h("h2", null, title),
      text ? h("p", { class: "muted", style: "margin-top:6px" }, text) : null,
      h("div", { class: "modal-actions" },
        h("button", { class: "btn", type: "button", on: { click: () => { answered = true; close(); resolve(false); } } }, "বাতিল"),
        h("button", { class: "btn " + (danger ? "danger" : "primary"), type: "button", on: { click: () => { answered = true; close(); resolve(true); } } }, okLabel),
      ),
    ));
    dlg.addEventListener("close", () => { if (!answered) resolve(false); }, { once: true });
  });
}

/* ---------- tiny SVG sparkline ---------- */
export function sparkline(values) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 100 30");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("class", "spark");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "স্কোরের ধারা");
  if (!values.length) return svg;
  const pts = values.map((v, i) => {
    const x = values.length === 1 ? 50 : 3 + (94 * i) / (values.length - 1);
    const y = 27 - Math.max(0, Math.min(1, v)) * 24;
    return [x, y];
  });
  if (pts.length > 1) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" "));
    svg.append(path);
  }
  const last = pts[pts.length - 1];
  const dot = document.createElementNS(ns, "circle");
  dot.setAttribute("cx", last[0]); dot.setAttribute("cy", last[1]); dot.setAttribute("r", "2.6");
  svg.append(dot);
  return svg;
}
