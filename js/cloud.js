// Cloud sync with Firebase (Google sign-in + one Firestore document per user).
// The app keeps working from the phone's own storage; this only copies data to the cloud and back.
// Firebase is loaded from Google's CDN on demand, so a person who never signs in downloads nothing extra.

import * as S from "./store.js";

const FB = "https://www.gstatic.com/firebasejs/10.14.1/";
const CONFIG = {
  apiKey: "AIzaSyAXjxJFBgPZeeCxoHxpzM39Sm_jX8ELOpk",
  authDomain: "sopanikavercel.firebaseapp.com",
  projectId: "sopanikavercel",
  storageBucket: "sopanikavercel.firebasestorage.app",
  messagingSenderId: "769986220358",
  appId: "1:769986220358:web:ab0c9393ae073bafb39547",
};
const FLAG = "sopanika-cloud";          // set once the person has signed in, so later visits restore the session
const MAX_BYTES = 900_000;              // a Firestore document stops at 1 MiB

let host = null;                        // { getState, setState, persist, render, toast }
let fb = null;                          // loaded SDK
let auth = null, db = null, user = null, unsub = null;
let timer = null, busy = false, again = false;
const info = { status: "off", at: null, error: null, email: null, name: null };
const listeners = new Set();

function set(patch) { Object.assign(info, patch); for (const f of listeners) try { f({ ...info }); } catch { /* a bad listener must not stop sync */ } }
export const status = () => ({ ...info });
export function onStatus(f) { listeners.add(f); f({ ...info }); return () => listeners.delete(f); }
export const wasSignedIn = () => { try { return localStorage.getItem(FLAG) === "1"; } catch { return false; } };
const ACCESS = "sopanika-access";       // "account" (signed in) or "local" (no login, data only on this phone); empty = show the login page
export const access = () => { try { return localStorage.getItem(ACCESS) || null; } catch { return null; } };
export function setAccess(v) { try { v ? localStorage.setItem(ACCESS, v) : localStorage.removeItem(ACCESS); } catch { /* ignore */ } }
export function continueLocal() { setAccess("local"); host && host.render(); }
let leaving = false;                    // true while the person is signing out on purpose
const flag = (on) => { try { on ? localStorage.setItem(FLAG, "1") : localStorage.removeItem(FLAG); } catch { /* ignore */ } };

async function load() {
  if (fb) return fb;
  const [app, a, f] = await Promise.all([import(FB + "firebase-app.js"), import(FB + "firebase-auth.js"), import(FB + "firebase-firestore.js")]);
  fb = { ...app, ...a, ...f };
  const inst = fb.getApps().length ? fb.getApp() : fb.initializeApp(CONFIG);
  auth = fb.getAuth(inst);
  db = fb.getFirestore(inst);
  return fb;
}

const docRef = () => fb.doc(db, "users", user.uid);

/** Put a merged state into the live app state object (the app holds one reference to it). */
function adopt(merged) {
  const cur = host.getState();
  for (const k of Object.keys(cur)) delete cur[k];
  Object.assign(cur, merged);
  host.persist();
  host.render();
}

function explain(e) {
  const c = String(e && (e.code || e.message || e));
  if (/cloud-newer/.test(c)) return "সার্ভারের ডেটা অ্যাপের নতুন সংস্করণের। অ্যাপটা রিফ্রেশ বা আপডেট করুন।";
  if (/cloud-unreadable/.test(c)) return "সার্ভারের ডেটা পড়া যাচ্ছে না, তাই কিছু বদলানো হয়নি। ব্যাকআপ নিয়ে সাপোর্টে জানান।";
  if (/permission-denied/.test(c)) return "অনুমতি নেই। Firestore-এর নিরাপত্তা নিয়ম বসানো হয়েছে কি না দেখুন।";
  if (/unavailable|network|offline|failed to fetch/i.test(c)) return "ইন্টারনেট নেই বা সংযোগ ঠিক নেই। অনলাইন হলে নিজে থেকে সিঙ্ক হবে।";
  if (/failed-precondition|not-found/.test(c)) return "Firestore ডাটাবেস চালু করা হয়নি।";
  if (/too large|exceeds|size/i.test(c)) return "ডেটা সিঙ্কের সীমা ছাড়িয়ে গেছে।";
  return "সিঙ্ক হয়নি: " + c.slice(0, 90);
}

const SKEW = "sopanika-skew";
function loadSkew() { try { S.setClockOffset(Number(localStorage.getItem(SKEW)) || 0); } catch { /* ignore */ } }
loadSkew();
/** After we wrote, the server's own timestamp tells how far this clock is off. Small differences are ignored. */
async function measureSkew(sentAt) {
  try {
    const snap = await fb.getDoc(docRef());
    const u = snap.exists() && snap.data().updatedAt;
    const ms = u && (u.toMillis ? u.toMillis() : u);
    if (!Number.isFinite(ms)) return;
    const mid = (sentAt + Date.now()) / 2;
    const skew = ms - mid;
    const off = Math.abs(skew) > 120000 ? Math.round(skew) : 0;
    S.setClockOffset(off);
    try { localStorage.setItem(SKEW, String(off)); } catch { /* ignore */ }
  } catch { /* a missed measurement just keeps the last one */ }
}

/** Read the cloud copy, merge it with this device, write back if the cloud lacks something. */
export async function syncNow({ first = false } = {}) {
  if (!user || !host) return;
  if (busy) { again = true; return; }
  busy = true; set({ status: "syncing", error: null });
  try {
    let adopted = null, wrote = false;
    const sentAt = Date.now();
    const needMeasure = (() => { try { return localStorage.getItem(SKEW) == null; } catch { return false; } })();   // first sync on this device: write once to learn the clock difference
    await fb.runTransaction(db, async (tx) => {
      const snap = await tx.get(docRef());
      const local = host.getState();
      S.stampState(local);
      let remote = null;
      if (snap.exists()) {
        // never overwrite a cloud copy we cannot understand: stop and tell the person instead
        try { remote = S.parseSafe(snap.data().state); } catch { throw new Error("cloud-unreadable"); }
        const bad = S.checkShape(remote);
        if (bad) throw new Error(/সংস্করণ/.test(bad) ? "cloud-newer" : "cloud-unreadable");
      }
      const merged = !remote ? JSON.parse(JSON.stringify(local)) : S.isPristine(local) ? S.adoptRemote(remote) : S.mergeStates(local, remote);
      if (remote && !needMeasure && S.sameForCloud(merged, remote)) { adopted = S.sameForCloud(merged, local) ? null : merged; return; }
      const text = JSON.stringify(S.forCloud(merged));
      if (text.length > MAX_BYTES) throw new Error("too large");
      tx.set(docRef(), { state: text, updatedAt: fb.serverTimestamp(), schema: 1 });
      wrote = true;
      adopted = S.sameForCloud(merged, local) ? null : merged;
    });
    if (wrote) await measureSkew(sentAt);
    if (adopted) { adopted.sync = { ...(adopted.sync || {}), uid: user.uid }; adopt(adopted); }
    else { const st = host.getState(); if (st.sync) { st.sync.uid = user.uid; host.persist(); } }
    set({ status: "ok", at: Date.now(), error: null });
  } catch (e) {
    set({ status: /unavailable|network|offline|fetch/i.test(String(e && (e.code || e.message))) ? "offline" : "error", error: explain(e) });
  } finally {
    busy = false;
    if (again) { again = false; schedule(1500); }
  }
}

/** Called after every local save: upload shortly after the last change. */
export function schedule(ms = 2500) {
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), ms);
}

function watch() {
  if (unsub) unsub();
  unsub = fb.onSnapshot(docRef(), (snap) => {
    if (snap.metadata.hasPendingWrites || !snap.exists() || busy) return;
    syncNow();                                   // someone else (another device) wrote: pull it in
  }, () => { /* offline or rules: the status line shows it on the next sync */ });
}

async function onUser(u) {
  user = u;
  if (!u) {
    if (unsub) { unsub(); unsub = null; }
    // an expired session keeps the app usable; only an explicit sign-out goes back to the login page
    set({ status: "off", email: null, name: null, at: null, error: leaving ? null : (access() === "account" ? "লগইনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন, ডেটা ফোনে আছে।" : null) });
    return;
  }
  setAccess("account");
  set({ email: u.email, name: u.displayName });
  const st = host.getState();
  if (st.sync && st.sync.uid && st.sync.uid !== u.uid) {
    const ok = await host.confirm("এই ফোনের ডেটা অন্য একটা অ্যাকাউন্টের ছিল। এটা এই অ্যাকাউন্টের ডেটার সাথে মেশাবেন? না মেশালে লগআউট হয়ে যাবে।");
    if (!ok) { await signOut(); return; }
  }
  if (!st.sync || !st.sync.uid) S.stashPrevious(st);   // a safety copy before the very first merge
  await syncNow({ first: true });
  watch();
  host.render();
}

/** Start: restore an earlier session (only loads Firebase if the person signed in before). */
export async function init(h) {
  host = h;
  if (!wasSignedIn()) return;
  try {
    await load();
    set({ status: "syncing" });
    fb.onAuthStateChanged(auth, (u) => { onUser(u); });
    await fb.getRedirectResult(auth).catch(() => {});
  } catch { set({ status: "unavailable", error: "Firebase লোড হয়নি। ইন্টারনেট পেলে আবার চেষ্টা হবে।" }); }
}

export async function signIn() {
  try {
    set({ status: "syncing", error: null });
    await load();
    const provider = new fb.GoogleAuthProvider();
    flag(true);
    fb.onAuthStateChanged(auth, (u) => { onUser(u); });
    try { await fb.signInWithPopup(auth, provider); }
    catch (e) {
      if (e && /popup-blocked|operation-not-supported|web-storage-unsupported/.test(e.code || "")) await fb.signInWithRedirect(auth, provider);
      else throw e;
    }
  } catch (e) {
    const c = String(e && (e.code || e.message || e));
    if (/popup-closed|cancelled/.test(c)) { flag(false); set({ status: "off", error: null }); return; }
    if (!auth || !/^auth\//.test(String(e && e.code))) { flag(false); set({ status: "off", error: "Firebase খোলা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।" }); return; }
    set({ status: "error", error: /unauthorized-domain/.test(c) ? "এই ঠিকানা Firebase-এর অনুমোদিত ডোমেইনে নেই (Authentication → Settings → Authorized domains)।" : /network/.test(c) ? "ইন্টারনেট নেই।" : "লগইন হয়নি: " + c.slice(0, 80) });
  }
}

export async function signOut({ wipe = false } = {}) {
  leaving = true;
  flag(false); setAccess(null);
  try { if (auth) await fb.signOut(auth); } catch { /* ignore */ }
  const st = host && host.getState();
  if (st && st.sync) { delete st.sync.uid; host.persist(); }
  user = null; if (unsub) { unsub(); unsub = null; }
  set({ status: "off", email: null, name: null, at: null, error: null });
  leaving = false;
  if (wipe) { S.wipeLocal(); location.reload(); return; }
  host && host.render();
}

// sync again when the phone comes back online or the app is reopened
addEventListener("online", () => { if (user) schedule(500); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && user) schedule(800); });
