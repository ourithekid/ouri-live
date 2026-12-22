// Hype Train logic. Kick events (gifted subs, KICKs) come in through kick-webhook.mjs -> hypeAdd(); the overlay (/api/hype) just reads the state.
import { getStore } from "@netlify/blobs";
const pub = () => getStore("ouri");

// ---- TUNE THE TRAIN HERE ----
export const HYPE = {
  levelSec: 180,     // timer for each level (3:00). Filling the bar = next level and the timer resets to this
  extraSec: 15,      // a new sub / resub adds this many seconds (gifted subs always reset the clock to full)
  kickSec: 1,        // 1 KICK = 1 cent = 1 second  (100 KICKs = $1 = 1:40 added). For exactly 1:00 per 100 KICKs use 0.6
  maxSec: 300,       // the clock never goes over this (5:00)
  subPts: 100,       // points per gifted sub
  resubPts: 25,      // points for a new sub / resub (they don't start a train, they just feed one)
  kickPer: 5,        // 5 KICKs = 1 point  (500 KICKs = 100 points = one gifted sub)
  kickStart: 300,    // a single KICKs gift this big (or any gifted sub) starts a train
  baseGoal: 500,     // points to fill level 1
  growth: 1.35,      // each level needs this much more than the one before
  endShowSec: 20,    // how long the "train ended" recap stays on screen
};

// One pure function does everything (also copied into the overlay page for ?demo=1). act = null just checks the clock.
export function hypeCore(st, act, now, C) {
  var G = function (l) { return Math.max(100, Math.round(C.baseGoal * Math.pow(C.growth, l - 1) / 50) * 50); };
  st = st || {}; st.seq = st.seq || 0; st.ev = st.ev || [];
  var push = function (o) { o.seq = ++st.seq; o.t = now; st.ev.push(o); if (st.ev.length > 20) st.ev.shift(); };
  if (st.on && now >= st.end) {
    var who = st.who || {};
    var top = Object.keys(who).map(function (k) { return { n: k, p: who[k].p, s: who[k].s, k: who[k].k }; }).sort(function (a, b) { return b.p - a.p; }).slice(0, 5);
    st.ended = { level: st.level, subs: st.subs, kicks: st.kicks, top: top, at: now, secs: Math.round((now - st.started) / 1000) };
    if (!st.best || st.level > st.best.level || (st.level === st.best.level && st.subs > st.best.subs)) st.best = { level: st.level, subs: st.subs, kicks: st.kicks, at: now };
    st.on = false; push({ type: "end", level: st.level });
  }
  if (!act) return st;
  var amt = Math.max(0, Math.floor(Number(act.amt) || 0));
  var pts = act.kind === "sub" ? amt * C.subPts : act.kind === "resub" ? C.resubPts : Math.floor(amt / C.kickPer);
  var nm = String(act.name || "Anonymous").replace(/[<>]/g, "").slice(0, 40) || "Anonymous"; if (nm === "__proto__") nm = "user";
  // every gift gets its own alert on the overlay (sound + confetti), train or no train
  if (amt > 0 || act.kind === "resub") { st.gseq = (st.gseq || 0) + 1; st.gifts = st.gifts || []; st.gifts.push({ s: st.gseq, k: act.kind, n: nm, a: act.kind === "resub" ? 1 : amt, t: now }); if (st.gifts.length > 15) st.gifts.shift(); }
  if (!st.on) {
    var starts = act.kind === "sub" || (act.kind === "kicks" && amt >= C.kickStart);
    if (!starts) return st;
    st.on = true; st.level = 1; st.pts = 0; st.goal = G(1); st.started = now; st.end = now + C.levelSec * 1000;
    st.subs = 0; st.kicks = 0; st.who = {}; st.last = []; st.ended = null; push({ type: "start", name: nm });
  }
  if (act.kind === "sub") st.subs += amt; else if (act.kind === "kicks") st.kicks += amt;
  var applyTime = function () {
    if (act.kind === "sub") { if (amt > 0) st.end = Math.max(st.end, now + C.levelSec * 1000); }   // a gifted sub resets the clock to full (never shortens it)
    else { var add = act.kind === "kicks" ? amt * C.kickSec : C.extraSec; if (add > 0) st.end = Math.min(st.end + add * 1000, now + C.maxSec * 1000); }
  };
  if (pts <= 0) { applyTime(); return st; }
  var w = st.who[nm] || (st.who[nm] = { p: 0, s: 0, k: 0 }); w.p += pts; if (act.kind === "sub") w.s += amt; else if (act.kind === "kicks") w.k += amt;
  st.last.unshift({ n: nm, k: act.kind, a: amt, p: pts, t: now }); st.last = st.last.slice(0, 6);
  st.pts += pts; var lv = 0;
  while (st.pts >= st.goal) { st.pts -= st.goal; st.level++; st.goal = G(st.level); lv++; }
  if (lv) { st.end = now + C.levelSec * 1000; push({ type: "level", level: st.level, name: nm }); }
  else applyTime();
  return st;
}

const load = async () => (await pub().get("hype", { type: "json" })) || {};
export async function hypeAdd(kind, name, amt) {      // called by the Kick webhook
  const before = await load();
  const st = hypeCore(before, { kind, name, amt }, Date.now(), HYPE);
  await pub().setJSON("hype", st); return st;
}
export async function hypeState() {                    // called by the overlay every second
  const st = await load(); const seq = st.seq || 0;
  const out = hypeCore(st, null, Date.now(), HYPE);
  if ((out.seq || 0) !== seq) await pub().setJSON("hype", out);
  return out;
}
export async function hypeReset() { await pub().setJSON("hype", { best: (await load()).best || null }); }
