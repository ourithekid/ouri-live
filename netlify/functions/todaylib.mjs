// Daily support counter: subs + KICKs for the current stream, with who gave what. Resets when the stream goes live.
import { getStore } from "@netlify/blobs";
const S = () => getStore({ name: "ouri", consistency: "strong" });
const blank = () => ({ subs: 0, kicks: 0, list: [], since: Date.now(), seq: 0 });
const clean = s => String(s || "Someone").replace(/[^\w .\-]/g, "").slice(0, 24) || "Someone";
export async function todayState() { return (await S().get("today", { type: "json" })) || blank(); }
export async function todayReset() { const d = blank(); await S().setJSON("today", d); return d; }
// kind: "sub" (gifted, amt = how many), "resub" (new sub / renewal), "kicks" (amt = KICKs)
export async function todayAdd(kind, name, amt) {
  const s = S(), d = (await s.get("today", { type: "json" })) || blank(); amt = Math.max(0, Number(amt) || 0); name = clean(name);
  if (kind === "kicks") { if (!amt) return d; d.kicks += amt; }
  else { amt = Math.max(1, amt || 1); d.subs += amt; }
  // merge repeat givers into one row (e.g. "Luna 3 gifted subs + 500 KICKs")
  let row = d.list.find(r => r.n.toLowerCase() === name.toLowerCase());
  if (!row) { row = { n: name, g: 0, s: 0, k: 0, t: 0 }; d.list.push(row); }
  if (kind === "sub") row.g += amt; else if (kind === "resub") row.s += 1; else row.k += amt;
  row.t = Date.now(); d.seq = (d.seq || 0) + 1; d.last = { n: name, kind, amt, seq: d.seq };
  d.list = d.list.sort((a, b) => b.t - a.t).slice(0, 40);
  await s.setJSON("today", d); return d;
}
// called from the webhook when the stream goes live (ignores repeats within 2 hours)
export async function todayStreamStarted() { const d = await todayState(); if (Date.now() - (d.since || 0) > 30 * 60e3 || (!d.subs && !d.kicks)) return todayReset(); return d; }
