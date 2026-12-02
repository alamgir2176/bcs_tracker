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

/* ---------- brand mark and tab icons (inline SVG, inherit currentColor) ---------- */
const NS = "http://www.w3.org/2000/svg";
function svgEl(tag, attrs, kids = []) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  for (const c of kids) el.append(c);
  return el;
}
/** The half-shaded bubble: an OMR circle that is being filled in. */
export function logo(size = 32) {
  return svgEl("svg", { viewBox: "0 0 512 512", width: size, height: size, class: "logo", "aria-hidden": "true" }, [
    svgEl("defs", {}, [svgEl("linearGradient", { id: "lg", x1: 0, y1: 0, x2: 1, y2: 1 }, [
      svgEl("stop", { offset: 0, "stop-color": "#0f5c52" }), svgEl("stop", { offset: 1, "stop-color": "#082e29" })])]),
    svgEl("rect", { width: 512, height: 512, rx: 116, fill: "url(#lg)" }),
    svgEl("circle", { cx: 256, cy: 256, r: 150, fill: "none", stroke: "#f3f7f5", "stroke-width": 34 }),
    svgEl("path", { d: "M256 140a116 116 0 0 0 0 232z", fill: "#f5b301" }),
  ]);
}
const ICONS = {
  home: [["path", { d: "M3.5 11.5L12 4l8.5 7.5" }], ["path", { d: "M6 10v9.5h12V10" }]],
  today: [["circle", { cx: 12, cy: 12, r: 9 }], ["path", { d: "M8 12.5l2.8 2.8L16.5 9.5" }]],
  exams: [["rect", { x: 5, y: 3.5, width: 14, height: 17, rx: 2.5 }], ["path", { d: "M8.5 8.5h7M8.5 12h7M8.5 15.5h4" }]],
  analysis: [["path", { d: "M4 20V10M10 20V4M16 20v-7M22 20H2" }]],
  settings: [["circle", { cx: 12, cy: 12, r: 3 }], ["path", { d: "M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1" }]],
};
export function icon(name) {
  return svgEl("svg", { viewBox: "0 0 24 24", width: 22, height: 22, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", class: "ico", "aria-hidden": "true" },
    (ICONS[name] || []).map(([t, a]) => svgEl(t, a)));
}

/** Progress ring: a circle that fills clockwise, with the % in the middle. */
export function ring(frac, size = 168, label = "") {
  const r = 52, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac || 0));
  return svgEl("svg", { viewBox: "0 0 120 120", width: size, height: size, class: "ring", role: "img", "aria-label": label },
    [svgEl("circle", { cx: 60, cy: 60, r, class: "ring-bg" }),
     svgEl("circle", { cx: 60, cy: 60, r, class: "ring-fg", "stroke-opacity": f > 0 ? 1 : 0, "stroke-dasharray": `${c * f} ${c}`, transform: "rotate(-90 60 60)" })]);
}
