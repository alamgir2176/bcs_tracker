// Runs before first paint so the saved theme shows without a flash. Kept as a file (not inline) so the page can forbid inline scripts.
try { var t = localStorage.getItem("sopanika-theme"); if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t); } catch (e) { /* storage blocked: use the system theme */ }
