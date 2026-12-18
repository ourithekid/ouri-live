import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { kpGet, kpPut, kstateGet, songList, songEdit, KCHAT_CAP, SONG_COST, KLINK_BONUS, kcFor, kickLinkNew, sfxList, customSounds, sfxPush, sfxQueue, sfxSetOv, sfxVol, sfxSetVol, PRESETS } from "./ovlib.mjs";
export const config = { path: "/api/chat" };
// ---- shared safety helpers (copied into each function) ----
const eqSafe = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const LINK_RE = /(https?:\/\/|\bwww\.|\b[a-z0-9-]{2,}\s?(\.|\[\.\]|\(dot\)|\sdot\s)\s?(com|net|org|io|gg|tv|co|me|ly|xyz|app|to|link|us|uk|ca|info|biz|dev|live|ai|fm|gl|be|ee|ru|cc|ws|vip|shop|site|online|store|club|tk|ml|cf|ga|gq|gd|sh|st|im|is|it|de|fr|nl|se|pl|br|in|jp|cn|kr|au)\b)/i;
// Kick clip links are the only links allowed in chat
const KICK_CLIP = /https?:\/\/(?:www\.)?kick\.com\/[A-Za-z0-9_-]{1,40}(?:\/clips\/clip_[A-Za-z0-9]{6,40}|\?clip=clip_[A-Za-z0-9]{6,40})(?:[?&#][A-Za-z0-9_=&%.-]{0,120})?/gi;
const hasLink = t => LINK_RE.test(String(t).replace(KICK_CLIP, " "));
const isOwnerReq = req => !!process.env.OWNER_KEY && eqSafe(req.headers.get("x-owner-key") || "", process.env.OWNER_KEY);
const sameOrigin = req => { const o = req.headers.get("origin"); if (!o) return true; try { const h = new URL(o).host; return h === (req.headers.get("host") || "") || h === new URL(req.url).host; } catch { return false; } };
const hits = new Map();
const limited = (req, key, max, ms) => { const ip = String((req.headers.get("cf-connecting-ip") || req.headers.get("x-nf-client-connection-ip")) || req.headers.get("x-forwarded-for") || "?").split(",")[0].trim(); const k = key + "|" + ip, now = Date.now(); let h = hits.get(k); if (!h || now - h.t > ms) { h = { t: now, n: 0 }; hits.set(k, h); } h.n++; if (hits.size > 5000) for (const [kk, v] of hits) if (now - v.t > ms) hits.delete(kk); return h.n > max; };


const st = () => getStore({ name: "ouri-private", consistency: "strong" });
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const sha = s => crypto.createHash("sha256").update(String(s)).digest("hex");
const KEEP = 300, SHOW = 80, GAP = 2000;
// ---- permanent archive: every message is also kept in one blob per day ("arch/YYYY-MM-DD"), never trimmed ----
const dayOf = t => new Date(t).toISOString().slice(0, 10);
const idTime = id => { const n = parseInt(String(id).slice(0, 8), 36); return Number.isFinite(n) ? n : 0; };
async function archAdd(s, msgs) {
  const by = {}; for (const m of msgs) (by[dayOf(m.t)] ||= []).push(m);
  for (const [d, add] of Object.entries(by)) {
    const cur = (await s.get("arch/" + d, { type: "json" })) || [], seen = new Set(cur.map(m => m.id));
    for (const m of add) if (!seen.has(m.id)) cur.push(m);
    cur.sort((a, b) => a.t - b.t); await s.setJSON("arch/" + d, cur);
  }
}
async function migrate(s) { // one time: copy whatever is in the live list into the archive
  if (await s.get("arch-migrated", { type: "json" })) return;
  const list = (await s.get("chat", { type: "json" })) || []; if (list.length) await archAdd(s, list);
  await s.setJSON("arch-migrated", { t: Date.now() });
}
async function logMod(s, e) { const l = (await s.get("modlog", { type: "json" })) || []; l.push({ t: Date.now(), ...e }); await s.setJSON("modlog", l.slice(-1000)); }
async function userLog(s, key, max) { // every message one account has posted, oldest first (owner only)
  const uidKey = /^[a-f0-9]{16}$/.test(key), nm = key.toLowerCase();
  const hit = m => uidKey ? m.uid === key : String(m.name || "").toLowerCase() === nm;
  let out = [], uid = uidKey ? key : "", name = "";
  const take = arr => { for (const m of arr) if (m.uid && hit(m)) { uid = uid || m.uid; name = m.name; out.push(m); } };
  await migrate(s);
  const { blobs } = await s.list({ prefix: "arch/" });
  for (const d of blobs.map(b => b.key).sort().reverse()) { take((await s.get(d, { type: "json" })) || []); if (out.length >= max) break; }
  const seen = new Set(); out = out.filter(m => !seen.has(m.id) && seen.add(m.id)).sort((a, b) => a.t - b.t).slice(-max);
  return { uid, name, out };
}
const clearedAt = async s => ((await s.get("clearedAt", { type: "json" })) || {}).t || 0;
async function archBefore(s, before, limit) { // newest first walk back through the day files
  await migrate(s); const cut = await clearedAt(s);
  const { blobs } = await s.list({ prefix: "arch/" });
  const days = blobs.map(b => b.key.slice(5)).filter(d => d <= dayOf(before) && d >= dayOf(cut)).sort().reverse();
  let out = [], more = false;
  for (let i = 0; i < days.length; i++) {
    const arr = ((await s.get("arch/" + days[i], { type: "json" })) || []).filter(m => m.t < before && m.t > cut);
    out = arr.concat(out);
    if (out.length >= limit) { more = out.length > limit || i < days.length - 1; out = out.slice(-limit); break; }
  }
  return { out, more };
}

async function sessionUser(req, s) {
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)ouri_sess=([a-f0-9]{64})/); if (!m) return null;
  const se = await s.get("sess/" + sha(m[1]), { type: "json" }); if (!se || se.exp < Date.now()) return null;
  const u = await s.get("acct/" + se.e, { type: "json" }); if (!u) return null; let k = { kc: 0, kn: "" }; try { k = await kcFor(u.id); } catch {} return { id: u.id, name: u.name, kc: k.kc, kn: k.kn };
}
// ---- extras: settings, badges, name colors, reactions, presence ----
const EMOJI = ["🔥","😂","❤️","👍","💀","👀"];
const COLORS = ["#ff5c5c","#ff9f43","#ffd23f","#53fc18","#2ee6a6","#35c9ff","#6c8cff","#b57bff","#ff6bd6","#ffffff","#ff8fab","#ff6b35","#ffb703","#ffe66d","#c7f464","#7bed9f","#00d9a6","#00c2ff","#4d9fff","#7a7cff","#9b5de5","#d66bff","#ff5fa2","#e0aaff","#c0c8d4","#9aa6b8"];
const BADGES = ["MOD","VIP","SUB","OG","VERIFIED","OURI"];
const getCfg = async s => { const c = (await s.get("cfg", { type: "json" })) || {}; return { slow: Math.max(0, Math.min(Number(c.slow) || 0, 300)), words: Array.isArray(c.words) ? c.words.slice(0, 300) : [], pin: c.pin || null }; };
const norm = t => String(t).toLowerCase().replace(/[@4]/g, "a").replace(/0/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/[$5]/g, "s").replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
function badWord(text, words) {
  const t = norm(text), sq = t.replace(/ /g, "");
  for (const w of words) {
    const n = norm(w); if (!n) continue;
    if ((" " + t + " ").includes(" " + n + " ")) return true;
    if (n.replace(/ /g, "").length >= 5 && sq.includes(n.replace(/ /g, ""))) return true;
  }
  return false;
}
const snip = t => String(t).replace(/\s+/g, " ").slice(0, 70);
// ---- points + levels: +2 per message (every 20s, up to 200/day), daily check-in with a streak bonus ----
const etDay = (off = 0) => new Date(Date.now() - off).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const lvOf = p => 1 + Math.floor(Math.sqrt(Math.max(0, p) / 40));
// weekly (Monday start, New York time) and monthly point + message counters; they roll over by themselves
const wkKey = () => { const d = new Date(etDay() + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
const moKey = () => etDay().slice(0, 7);
const bump = (r, n, m) => { const w = wkKey(), mo = moKey(); if (!r.w || r.w.k !== w) r.w = { k: w, p: 0, m: 0 }; if (!r.mo || r.mo.k !== mo) r.mo = { k: mo, p: 0, m: 0 }; r.w.p += n; r.mo.p += n; r.w.m += m; r.mo.m += m; };
const addP = (r, n) => { r.p += n; bump(r, n, 0); };
// day streak: any day you chat or check in counts; miss a whole day and it starts over (New York time)
// prevDay works on the calendar date itself, so daylight-saving days can't skip or repeat a day
const prevDay = d => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
const yday = () => prevDay(etDay());
const streakNow = r => { if (!r) return 0; const d = etDay(); return (r.sd === d || r.sd === prevDay(d)) ? (r.sk || 0) : 0; };
// count one active day (d = YYYY-MM-DD) toward the streak; older days than the last one counted are ignored
const dayHit = (r, d) => { if (!d || (r.sd && d <= r.sd)) return false; r.sk = r.sd === prevDay(d) ? (r.sk || 0) + 1 : 1; r.sd = d; r.bs = Math.max(r.bs || 0, r.sk, r.st || 0); return true; };
const touchStreak = r => { dayHit(r, etDay()); };
// each person's streak is also kept in its own little record (stk/<id>) so a busy chat can't overwrite it
const stkMerge = (r, k) => { if (!k || !k.sd) return; if (!r.sd || k.sd > r.sd) { r.sd = k.sd; r.sk = k.sk || 0; } else if (k.sd === r.sd) r.sk = Math.max(r.sk || 0, k.sk || 0); r.bs = Math.max(r.bs || 0, k.bs || 0, r.sk || 0); };
async function stkSync(s, r, id) { try { const k = await s.get("stk/" + id, { type: "json" }); stkMerge(r, k); if (!k || k.sd !== r.sd || k.sk !== r.sk) await s.setJSON("stk/" + id, { sd: r.sd || "", sk: r.sk || 0, bs: r.bs || 0 }); } catch {} }
const newRec = () => ({ p: 0, st: 0, ci: "", d: "", dp: 0, t: 0, n: "", vids: [], upc: 0, mc: 0, j: Date.now(), q: { d: "", m: 0, v: [], u: 0, pm: 0, pv: 0, pu: 0 } });
const recOf = (pt, me) => { const r = (pt[me.id] ||= newRec()); r.n = me.name; r.kc = me.kc || 0; r.kn = me.kn || ""; r.vids ||= []; r.upc ||= 0; const day = etDay(); if (!r.q || r.q.d !== day) r.q = { d: day, m: 0, v: [], u: 0, pm: 0, pv: 0, pu: 0 }; return r; };
const Q_M = 30, Q_V = 5, Q_U = 5, PT_M = 5, PT_V = 20, PT_U = 20;   // daily quests: points per message / clip vote / clip upload, and the daily cap of each
const questPay = r => { let g = 0; const q = r.q; q.pm = q.pm || 0; q.pv = q.pv || 0; q.pu = q.pu || 0;   // paid-so-far counters (they used to be reset on every call, which re-paid the same quests over and over)
  const m = Math.min(q.m, Q_M), v = Math.min(q.v.length, Q_V), u = Math.min(q.u, Q_U);
  if (m > q.pm) { g += (m - q.pm) * PT_M; q.pm = m; } if (v > q.pv) { g += (v - q.pv) * PT_V; q.pv = v; } if (u > q.pu) { g += (u - q.pu) * PT_U; q.pu = u; }
  addP(r, g); return g; };
// ---- streak bonuses, weekly goals + chest, come-back bonus, Kick chat points ----
const STREAK_B = [[3, 50], [7, 150], [14, 300], [30, 750]];   // check-in streak day -> bonus points (then +750 every 30 days)
const streakBonus = d => { const x = STREAK_B.find(y => y[0] === d); return x ? x[1] : (d > 30 && d % 30 === 0 ? 750 : 0); };
const WG = { days: 5, votes: 10, kick: 100, chest: 500 };
const wgOf = r => { const k = wkKey(); if (!r.wg || r.wg.k !== k) r.wg = { k, days: [], v: 0, km: 0, ch: 0 }; return r.wg; };
const wgCheck = r => { const w = wgOf(r); if (!w.ch && w.days.length >= WG.days && w.v >= WG.votes && w.km >= WG.kick) { w.ch = 1; addP(r, WG.chest); return WG.chest; } return 0; };
const dayDiff = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
// move points parked by the Kick webhook (kp/<id>) into the real record; returns true if anything moved
const foldKp = (r, kp, ks) => {
  let ch = false; r.p = r.p || 0;
  if (kp.a) { addP(r, kp.a); kp.a = 0; ch = true; }
  if (kp.sp) { r.sp = (r.sp || 0) + kp.sp; kp.sp = 0; ch = true; }
  const w = wgOf(r);
  if (kp.wm) { w.km += kp.wm; kp.wm = 0; ch = true; }
  if (kp.days && kp.days.length) { for (const d of kp.days) if (d >= w.k && !w.days.includes(d)) w.days.push(d); kp.days = []; ch = true; }
  if (kp.ad && kp.ad.length) { for (const d of kp.ad.slice().sort()) dayHit(r, d); kp.ad = []; ch = true; }
  r.kch = { sid: kp.sid || "", n: kp.n || 0 }; r.kcur = ks && ks.sid ? String(ks.sid) : ""; r.kliv = ks ? ks.live : undefined;
  if (wgCheck(r)) ch = true;
  return ch;
};
async function applyKp(s, pt, r, id) {
  try { const kp = await kpGet(id), ks = await kstateGet(); if (foldKp(r, kp, ks)) { await s.setJSON("points", pt); await kpPut(id, kp); } } catch {}
  await stkSync(s, r, id);
}
const REWARDS = [{ lv: 5, t: "Premium name colors" }, { lv: 10, t: "REGULAR badge" }, { lv: 15, t: "Crimson badge & name" }, { lv: 20, t: "Rose badge & name" }, { lv: 25, t: "ELITE badge + Angel badge & name" }, { lv: 30, t: "Emerald badge & name" }, { lv: 40, t: "Tidal badge & name" }, { lv: 50, t: "LEGEND badge + Arcane badge & name" }, { lv: 60, t: "Inferno badge & name" }, { lv: 75, t: "Frost badge & name" }, { lv: 90, t: "Galaxy badge & name" }, { lv: 100, t: "Rainbow badge & name" }, { lv: 110, t: "Chrome badge & name" }, { lv: 125, t: "Radioactive badge & name" }, { lv: 150, t: "Void badge & name" }, { lv: 175, t: "Nebula badge & name" }, { lv: 200, t: "Eclipse badge & name" }];
const PREM = [["#ffe066", 5], ["#7df9ff", 5], ["#ff4d9d", 15], ["#a6ff00", 15]];
// rare animated name colors, unlocked by level (the site draws each one as an animated gradient)
const RARE = [["fx-golden", 15], ["fx-aqua", 20], ["fx-toxic", 25], ["fx-sunset", 30], ["fx-ice", 40], ["fx-royal", 50], ["fx-blood", 60], ["fx-rainbow", 75], ["fx-galaxy", 90], ["fx-diamond", 100], ["fx-chrome", 110], ["fx-solar", 125], ["fx-void", 150], ["fx-nebula", 175], ["fx-eclipse", 200]];
const RBADGE = RARE.map(([k, l]) => ["FX" + k.slice(3).toUpperCase(), l]);   // rare chat badges that go with the rare name colors (fx-ember -> FXEMBER)
const rbOk = (t, lv) => RBADGE.some(([n, l]) => n === t && lv >= l);
const autoBadge = lv => lv >= 50 ? "LEGEND" : lv >= 25 ? "ELITE" : lv >= 10 ? "REGULAR" : "";
const ptsInfo = (r, day) => { const p = (r && r.p) || 0, lv = lvOf(p), lo = 40 * (lv - 1) * (lv - 1), hi = 40 * lv * lv, q = r && r.q && r.q.d === day ? r.q : { m: 0, v: [], u: 0, pm: 0, pv: 0, pu: 0 }, nr = REWARDS.find(x => x.lv > lv);
  const o = { p, kc: (r && r.kc) || 0, kn: (r && r.kn) || "", bal: p + ((r && r.kc) || 0) - ((r && r.sp) || 0), lv, cur: p - lo, need: hi - lo, st: Math.max((r && (r.ci === day || r.ci === prevDay(day))) ? (r.st || 0) : 0, streakNow(r)), can: !(r && r.ci === day), linked: !!(r && r.vids && r.vids.length),
    quests: [{ k: "m", l: "Send " + Q_M + " messages (" + PT_M + " OLC Bucks each)", n: Math.min(q.m, Q_M), max: Q_M, pts: PT_M, each: 1, done: q.m >= Q_M }, { k: "v", l: "Vote on " + Q_V + " clips (" + PT_V + " OLC Bucks each)", n: Math.min(q.v.length, Q_V), max: Q_V, pts: PT_V, each: 1, done: q.v.length >= Q_V }, { k: "u", l: "Upload " + Q_U + " clips (" + PT_U + " OLC Bucks each)", n: Math.min(q.u, Q_U), max: Q_U, pts: PT_U, each: 1, done: q.u >= Q_U }],
    next: nr ? { lv: nr.lv, t: nr.t } : null,
    kch: r && r.kch && r.kch.sid && r.kch.sid === r.kcur ? Math.min(r.kch.n || 0, KCHAT_CAP) : 0, kcap: KCHAT_CAP, kliv: r ? r.kliv : undefined,
    wg: (() => { const w = r && r.wg && r.wg.k === wkKey() ? r.wg : { days: [], v: 0, km: 0, ch: 0 }; return { goals: [{ l: "Check in on " + WG.days + " days", n: Math.min(w.days.length, WG.days), max: WG.days }, { l: "Vote on " + WG.votes + " clips", n: Math.min(w.v, WG.votes), max: WG.votes }, { l: "Send " + WG.kick + " Kick chat messages", n: Math.min(w.km, WG.kick), max: WG.kick }], chest: WG.chest, got: !!w.ch }; })() };
  { const sbn = STREAK_B.find(x => x[0] > o.st); o.sb = sbn ? { d: sbn[0], pts: sbn[1] } : { d: (Math.floor(o.st / 30) + 1) * 30, pts: 750 }; }
  return o; };
// +1 point for every upvote on one of your clips from somebody else (your own votes never count),
// and +REACT_PTS once for each of your clips that Ouri reacts to (moved to Reacted). Clips are matched by the account name or a linked voting id.
const REACT_PTS = 50;
async function syncUps(r) {
  const nm = String(r.n || "").trim(), mine = new Set(r.vids), owns = new Set(r.vids); if (nm) owns.add(nm);
  if (!owns.size) return 0;
  const db = getStore("ouri"), clips = (await db.get("clips", { type: "json" })) || {}, votes = (await db.get("votes", { type: "json" })) || {}, reacts = (await db.get("reactions", { type: "json" })) || {};
  const ids = Object.keys(clips).filter(id => owns.has(clips[id] && clips[id].by)); let U = 0;
  for (const [voter, d] of Object.entries(votes)) { if (mine.has(voter)) continue; const v = (d && d.v) || {}; for (const id of ids) if (v[id] === 1) U++; }
  let gain = Math.max(0, U - (r.upc || 0)); if (gain) { addP(r, gain); r.upc = U; }
  r.rcp ||= []; const fresh = ids.filter(id => reacts[id] && reacts[id].done && !r.rcp.includes(id));
  if (fresh.length) { addP(r, fresh.length * REACT_PTS); gain += fresh.length * REACT_PTS; r.rcp.push(...fresh); if (r.rcp.length > 3000) r.rcp = r.rcp.slice(-3000); }
  return gain;
}
const fmtMs = ms => { const m = Math.floor(ms / 60000), h = Math.floor(m / 60); return h ? h + "h " + (m % 60) + "m" : m + "m"; };
async function botReply(cmd, c) {
  const { me, pt, pr, req, s } = c, day = etDay(), info = ptsInfo(pr, day), at = "@" + me.name + ": ", rank = () => Object.values(pt).filter(x => (x.p || 0) > pr.p).length + 1;
  switch (cmd) {
    case "points": case "level": case "lvl": case "rank": return at + "Level " + info.lv + " · " + info.p.toLocaleString() + " OLC Bucks · #" + rank() + " on the OLC Bucks board · " + (info.need - info.cur) + " OLC Bucks to level " + (info.lv + 1) + ".";
    case "streak": return at + (info.st > 0 ? "🔥 " + info.st + "-day check-in streak." : "No streak yet. Hit the daily check-in to start one!");
    case "daily": case "quests": return at + info.quests.map(x => x.l + " " + x.n + "/" + x.max + (x.done ? " ✓" : "")).join(" · ") + " · Check-in " + (info.can ? "ready" : "done ✓");
    case "top": { const t = Object.values(pt).filter(x => x.n && x.p > 0).sort((a, b) => b.p - a.p).slice(0, 3).map((x, i) => (i + 1) + ". " + x.n + " (Lv " + lvOf(x.p) + ")").join("   "); return t ? "Top OLC Bucks: " + t : "Nobody is on the OLC Bucks board yet. Be the first!"; }
    case "uptime": try { const j = await (await fetch(new URL("/api/status", req.url))).json(); if (j && j.live) { const ms = j.started ? Date.now() - j.started : 0; return "Ouri is LIVE" + (ms > 60000 ? " and has been streaming for " + fmtMs(ms) : "") + (j.viewers != null ? " · " + j.viewers + " watching" : "") + "."; } return "Ouri is offline right now."; } catch { return "Couldn’t check the stream right now."; }
    case "clip": { const k = await s.get("kickclips", { type: "json" }).catch(() => null), x = k && k.clips && k.clips[0]; return x ? "Latest clip: " + x.title + " " + x.url : "Check the Clips tab for the latest clips!"; }
    case "socials": return "Kick: kick.com/ouri · Twitch: twitch.tv/ouri · YouTube: @OuriTheKid · TikTok, X and Instagram: OuriTheKid";
    case "lurk": return "@" + me.name + " is lurking 👀 Thanks for hanging out!";
    case "commands": case "help": return "Commands: !points !streak !daily !top !uptime !clip !socials !lurk · In Kick chat: !checkin (+50) · !song name (250 OLC Bucks) · !link CODE";
  }
  return null;
}
async function dispRec(rec, me) { const rr = Object.assign({}, rec, { kc: me.kc || 0, kn: me.kn || "" }); try { foldKp(rr, Object.assign({}, await kpGet(me.id)), await kstateGet()); } catch {} try { stkMerge(rr, await st().get("stk/" + me.id, { type: "json" })); } catch {} return rr; }
async function maps(s) { return { hb: (await s.get("hidebd", { type: "json" })) || {}, badges: (await s.get("badges", { type: "json" })) || {}, colors: (await s.get("colors", { type: "json" })) || {}, rb: (await s.get("rbadge", { type: "json" })) || {}, reacts: (await s.get("reacts", { type: "json" })) || {}, pts: (await s.get("points", { type: "json" })) || {} }; }
const rxOf = (r, id, uid) => { const o = {}; const e = (r || {})[id]; if (!e) return undefined; for (const [k, a] of Object.entries(e)) if (a.length) o[k] = [a.length, uid ? a.includes(uid) : false]; return Object.keys(o).length ? o : undefined; };
const pubMsg = (m, mp, uid, owner) => { const lv = m.uid === "bot" ? 0 : lvOf(((mp.pts || {})[m.uid] || {}).p || 0); let badge = m.badge === "OWNER" ? "OWNER" : (mp.badges[m.uid] || m.badge || ""); const ab = (m.badge === "OWNER" || m.uid === "bot") ? "" : autoBadge(lv); if (ab && !badge.split(",").includes(ab)) badge = badge ? badge + "," + ab : ab;
  { const rbx = (mp.rb || {})[m.uid]; if (rbx && m.uid !== "bot" && rbOk(rbx, lv) && !badge.split(",").includes(rbx)) badge = badge ? badge + "," + rbx : rbx; }
  { const hb = (mp.hb || {})[m.uid]; if (hb && hb.length && m.uid !== "bot") badge = badge.split(",").filter(x => x && !hb.includes(x)).join(","); }   // viewer chose to hide some of their badges
  const o = { id: m.id, name: m.name, text: m.text, t: m.t, badge, color: mp.colors[m.uid] || "" }; if (lv) o.lv = lv;
  if (m.reply) o.reply = m.reply; const rx = rxOf(mp.reacts, m.id, uid); if (rx) o.rx = rx; if (owner) o.uid = m.uid; return o; };
const pubPoll = (p, uid) => { if (!p || !p.q) return null; const n = p.opts.map(() => 0); for (const v of Object.values(p.votes || {})) if (n[v] != null) n[v]++; return { id: p.id, q: p.q, opts: p.opts.map((t, i) => ({ t, n: n[i] })), total: n.reduce((a, b) => a + b, 0), open: !!p.open, mine: uid && p.votes && p.votes[uid] != null ? p.votes[uid] : -1, by: p.by || "" }; };
const badgeAll = (uid, mp) => { const r = mp.pts[uid] || {}, lv = lvOf(r.p || 0); let b = mp.badges[uid] || ""; const ab = autoBadge(lv); if (ab && !b.split(",").includes(ab)) b = b ? b + "," + ab : ab; return b; };
const badgeOf = (uid, mp) => { const hb = (mp.hb || {})[uid] || [], lv = lvOf((((mp.pts || {})[uid]) || {}).p || 0), rb = (mp.rb || {})[uid]; let l = badgeAll(uid, mp).split(",").filter(x => x && !hb.includes(x)); if (rb && rbOk(rb, lv) && !l.includes(rb)) l.push(rb); return l.join(","); };
function spotOf(pt, mp, sp) {
  const wk = wkKey(), ents = Object.entries(pt).filter(([, x]) => x.n);
  let hit = null, manual = false;
  if (sp && sp.n) { hit = ents.find(([, x]) => x.n.toLowerCase() === sp.n.toLowerCase()) || null; manual = !!hit; }
  if (!hit) { hit = ents.filter(([, x]) => x.w && x.w.k === wk && x.w.p > 0).sort((a, b) => b[1].w.p - a[1].w.p)[0] || null; }
  if (!hit) return null; const [id, x] = hit;
  return { n: x.n, lv: lvOf(x.p), p: x.p, wp: x.w && x.w.k === wk ? x.w.p : 0, wm: x.w && x.w.k === wk ? x.w.m : 0, badge: badgeOf(id, mp), color: mp.colors[id] || "", note: manual ? String(sp.note || "") : "", manual };
}
async function presence(s, sid, uid, recent) {
  try {
    const now = Date.now(); const p = (await s.get("presence", { type: "json" })) || {}; let dirty = false;
    const cur = p[sid]; const t0 = cur && typeof cur === "object" ? cur.t : cur;
    if (sid && (!t0 || now - t0 > 25000 || (cur && typeof cur === "object" && cur.u !== (uid || "")))) { p[sid] = { t: now, u: uid || "" }; dirty = true; }
    for (const k of Object.keys(p)) { const t = p[k] && typeof p[k] === "object" ? p[k].t : p[k]; if (now - t > 90000) { delete p[k]; dirty = true; } }
    if (dirty) await s.setJSON("presence", p);
    const who = new Set();
    for (const [k, v] of Object.entries(p)) { const t = v && typeof v === "object" ? v.t : v, u = v && typeof v === "object" ? v.u : ""; if (now - t < 70000) who.add(u ? "u" + u : "s" + k); }
    for (const u of recent || []) who.add("u" + u);   // people who wrote in the last 5 minutes count too
    return who.size;
  } catch { return 0; }
}
const activeMutes = m => { const out = {}, now = Date.now(); for (const [k, v] of Object.entries(m || {})) if (!v.until || v.until > now) out[k] = v; return out; };

export default async (req) => {
  const s = st();
  const owner = isOwnerReq(req);

  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    if (q.has("board")) {
      const pt = (await s.get("points", { type: "json" })) || {}, mp = await maps(s), wk = wkKey(), mk = moKey();
      const per = (f, key) => Object.values(pt).filter(x => x.n && x[f] && x[f].k === key && x[f].p > 0).sort((a, b) => b[f].p - a[f].p).slice(0, 10).map(x => ({ n: x.n, p: x[f].p, lv: lvOf(x.p) }));
      const chat = (f, key) => Object.values(pt).filter(x => x.n && x[f] && x[f].k === key && x[f].m > 0).sort((a, b) => b[f].m - a[f].m).slice(0, 10).map(x => ({ n: x.n, m: x[f].m }));
      return J({ board: Object.values(pt).filter(x => x.n && x.p > 0).sort((a, b) => b.p - a.p).slice(0, 10).map(x => ({ n: x.n, p: x.p, lv: lvOf(x.p) })), week: per("w", wk), month: per("mo", mk), chatWeek: chat("w", wk), chatMonth: chat("mo", mk), wk, mk, spot: spotOf(pt, mp, await s.get("spot", { type: "json" })) });
    }
    if (q.has("clipstyles")) {   // badge + name color for the people who sent clips (computed here so nobody can fake a rare name)
      const want = new Set(String(q.get("clipstyles") || "").split(",").map(x => x.trim().toLowerCase().slice(0, 24)).filter(Boolean).slice(0, 60)), out = {};
      if (want.size) { const pt = (await s.get("points", { type: "json" })) || {}, mp = await maps(s); for (const [id, x] of Object.entries(pt)) if (x.n && want.has(x.n.toLowerCase())) out[x.n.toLowerCase()] = { n: x.n, lv: lvOf(x.p), badge: badgeOf(id, mp), color: mp.colors[id] || "" }; }
      return J({ ok: true, styles: out });
    }
    if (q.has("clipnow")) {   // the clip Ouri is reacting to right now, for the stream overlay
      const db = getStore("ouri"), [clips, reacts, votes, rates] = await Promise.all(["clips", "reactions", "votes", "rates"].map(k => db.get(k, { type: "json" }).then(v => v || {})));
      const hdr = { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" };
      const id = Object.keys(reacts).find(k => reacts[k] && reacts[k].now && clips[k]);
      if (!id) return new Response(JSON.stringify({ ok: true, clip: null }), { headers: hdr });
      const c = clips[id]; let up = 0, down = 0; const rt = { f: 0, c: 0, x: 0 };
      for (const d of Object.values(votes)) { const v = d && d.v && d.v[id]; if (v === 1) up++; else if (v === -1) down++; }
      for (const d of Object.values(rates)) { const v = d && d.v && d.v[id]; if (v === 1) rt.f++; else if (v === 2) rt.c++; else if (v === 3) rt.x++; }
      let who = { n: String(c.by || ""), badge: "", color: "" }; const pt = (await s.get("points", { type: "json" })) || {}, hit = Object.entries(pt).find(([, x]) => x.n && x.n === c.by);
      if (hit) { const mp = await maps(s); who = { n: hit[1].n, badge: badgeOf(hit[0], mp), color: mp.colors[hit[0]] || "" }; }
      return new Response(JSON.stringify({ ok: true, clip: { id, title: c.title, streamer: c.streamer, by: who.n, badge: who.badge, color: who.color, up, down, rates: rt } }), { headers: hdr });
    }
    if (q.has("announce")) { const a = (await s.get("announce", { type: "json" })) || null; return J({ ok: true, a: a && a.on && a.text ? a : null }); }
    if (q.has("profile")) {
      const nm = String(q.get("profile") || "").trim().toLowerCase().slice(0, 24); if (!nm) return J({ error: "name" }, 400);
      const pt = (await s.get("points", { type: "json" })) || {}, mp = await maps(s), hit = Object.entries(pt).find(([, x]) => x.n && x.n.toLowerCase() === nm);
      if (!hit) return J({ ok: true, found: false });
      const [id, x] = hit, wk = wkKey(), rank = Object.values(pt).filter(y => (y.p || 0) > x.p).length + 1;
      return J({ ok: true, found: true, name: x.n, lv: lvOf(x.p), p: x.p, rank, wp: x.w && x.w.k === wk ? x.w.p : 0, msgs: x.mc || 0, st: ptsInfo(x, etDay()).st, bs: Math.max(x.bs || 0, ptsInfo(x, etDay()).st), act: x.sd === etDay(), ups: x.upc || 0, badge: badgeOf(id, mp), color: mp.colors[id] || "", joined: x.j || 0 });
    }
    if (q.has("log")) {
      if (!owner) return J({ error: "owner only" }, 403);
      const key = String(q.get("log") || "").trim().slice(0, 40); if (!key) return J({ error: "name" }, 400);
      const { uid, name, out } = await userLog(s, key, 400);
      if (!uid) return J({ ok: true, found: false });
      const mutes = activeMutes(await s.get("mutes", { type: "json" })), hist = ((await s.get("modlog", { type: "json" })) || []).filter(e => e.uid === uid).slice(-50);
      const bmap = (await s.get("badges", { type: "json" })) || {};
      return J({ ok: true, found: true, uid, name, badge: bmap[uid] || "", messages: out, mute: mutes[uid] ? { until: mutes[uid].until || 0, ban: !!mutes[uid].ban } : null, history: hist });
    }
    if (q.has("before")) {
      const before = Number(q.get("before")) || Date.now(), limit = Math.max(1, Math.min(Number(q.get("limit")) || 50, 100));
      const { out, more } = await archBefore(s, before, limit);
      const mp = await maps(s), me0 = await sessionUser(req, s);
      return J({ older: out.map(m => pubMsg(m, mp, me0 && me0.id, owner)), more });
    }
    const me = await sessionUser(req, s);
    if (q.get("ping")) {   // lightweight "I'm on the site" beacon from any tab
      const psid = String(q.get("sid") || "");
      const recent = ((await s.get("chat", { type: "json" })) || []).filter(m => Date.now() - m.t < 70000 && m.uid).map(m => m.uid);
      return J({ online: await presence(s, /^[a-z0-9]{6,20}$/.test(psid) ? psid : "", me && me.id, recent) });
    }
    const mutes = activeMutes(await s.get("mutes", { type: "json" }));
    const cut = await clearedAt(s);
    const msgs = ((await s.get("chat", { type: "json" })) || []).filter(m => m.t > cut).slice(-SHOW);
    const mp = await maps(s), cfg = await getCfg(s);
    const out = msgs.map(m => pubMsg(m, mp, me && me.id, owner));
    const sid = String(q.get("sid") || ""), online = await presence(s, /^[a-z0-9]{6,20}$/.test(sid) ? sid : "", me && me.id, ((await s.get("chat", { type: "json" })) || []).filter(m => Date.now() - m.t < 70000 && m.uid).map(m => m.uid));
    const r = { messages: out, slow: cfg.slow, pin: cfg.pin, online, me: me ? { id: me.id, name: me.name, color: mp.colors[me.id] || "", mutedUntil: mutes[me.id] ? (mutes[me.id].until || -1) : 0, banned: !!(mutes[me.id] && mutes[me.id].ban), mod: String(mp.badges[me.id] || "").split(",").includes("MOD"), bd: badgeAll(me.id, mp), hb: (mp.hb || {})[me.id] || [], rb: (mp.rb || {})[me.id] || "", pts: Object.assign(ptsInfo(await dispRec(mp.pts[me.id], me), etDay()), { rk: Object.values(mp.pts).filter(x => (x.p || 0) > (((mp.pts[me.id]) || {}).p || 0)).length + 1 }) } : null, poll: pubPoll(await s.get("poll", { type: "json" }), me && me.id) };
    if (owner) { r.words = cfg.words; }
    if (owner) r.mutes = Object.entries(mutes).map(([uid, v]) => ({ uid, name: v.name, until: v.until || 0, ban: !!v.ban }));
    return J(r);
  }
  if (req.method !== "POST") return J({ error: "method" }, 405);
  if (!sameOrigin(req)) return J({ error: "forbidden" }, 403);
  const raw = await req.text(); if (raw.length > (raw.startsWith('{"op":"sfxadd"') && owner ? 8300000 : raw.startsWith('{"op":"sfxpart"') && owner ? 1000000 : 4000)) return J({ error: "Too big. Keep sounds under about 6 MB." }, 413);
  let b; try { b = JSON.parse(raw); } catch { return J({ error: "Bad request." }, 400); }
  if (!b || typeof b !== "object") return J({ error: "Bad request." }, 400);

  // ---- give site points: owner, or the Ouri account ----
  if (b.op === "givepts") {
    let ok = owner; if (!ok) { const a = await sessionUser(req, s); ok = !!a && String(a.name || "").toLowerCase() === "ouri"; }
    if (!ok) return J({ error: "Only Ouri can give OLC Bucks." }, 403);
    const amt = Math.round(Number(b.amount)), nm = String(b.name || "").trim().toLowerCase().slice(0, 24);
    if (!(amt >= 1 && amt <= 1000000)) return J({ error: "Enter a number of OLC Bucks from 1 to 1,000,000." }, 400);
    const pt = (await s.get("points", { type: "json" })) || {}, hit = Object.entries(pt).find(([, x]) => x.n && x.n.toLowerCase() === nm);
    if (!hit) return J({ error: "That person has no account OLC Bucks yet." }, 404);
    hit[1].p = (hit[1].p || 0) + amt; await s.setJSON("points", pt);
    return J({ ok: true, name: hit[1].n, gave: amt, p: hit[1].p, lv: lvOf(hit[1].p) });
  }
  // ---- song requests from Kick chat (owner only) ----
  if (b.op === "songs" || b.op === "songdone" || b.op === "songdel" || b.op === "songclear") {
    if (!owner) return J({ error: "owner only" }, 403);
    if (b.op === "songdone") await songEdit("done", b.id); else if (b.op === "songdel") await songEdit("del", b.id); else if (b.op === "songclear") await songEdit("clear");
    return J({ ok: true, items: (await songList()).slice(-100) });
  }
  // ---- moderation (owner key required) ----
  if (["delete", "mute", "unmute", "clear", "erase", "purge", "cfg", "pin", "unpin", "badge", "poll", "pollend", "pollclear", "spotlight", "announce", "sfxadd", "sfxpart", "sfxfin", "sfxdel", "sfxedit", "sfxrestore", "sfxlist", "sfxvol"].includes(b.op)) {
    let isMod = false, actor = null, bmap0 = null;
    if (!owner && ["delete", "mute", "unmute", "pin", "unpin", "poll", "pollend", "pollclear"].includes(b.op)) {   // site moderators (accounts with the MOD badge)
      actor = await sessionUser(req, s); bmap0 = (await s.get("badges", { type: "json" })) || {};
      isMod = !!actor && String(bmap0[actor.id] || "").split(",").includes("MOD");
    }
    if (!owner && !isMod) return J({ error: "owner only" }, 403);
    if (isMod && b.op === "mute") {
      if (b.ban === true) return J({ error: "Only the owner can ban." }, 403);
      const tu = String(b.uid || "");
      if (tu === actor.id || String(bmap0[tu] || "").split(",").includes("MOD")) return J({ error: "You can't time out a moderator." }, 403);
      b.minutes = Math.max(1, Math.min(Number(b.minutes) || 10, 60));
    }
    if (b.op === "sfxlist") return J({ ok: true, sounds: await sfxList(true), vol: await sfxVol() });
    if (b.op === "sfxvol") { const v = Number(b.vol); if (!(v >= 0 && v <= 200)) return J({ error: "Volume is 0 to 200." }, 400); await sfxSetVol(v); return J({ ok: true, vol: Math.round(v) }); }
    if (b.op === "sfxadd") {   // owner uploads a custom sound
      const name = String(b.name || "").replace(/[\u0000-\u001f\u007f<>]/g, " ").trim().slice(0, 24), price = Math.round(Number(b.price) || 0), mime = String(b.mime || "");
      const data = String(b.data || ""); if (!name) return J({ error: "Give the sound a name." }, 400);
      if (!(price >= 1 && price <= 5000)) return J({ error: "Price must be 1 to 5000 OLC Bucks." }, 400);
      if (!/^audio\/(mpeg|mp3|wav|x-wav|wave|ogg|webm|mp4|x-m4a|aac)$/.test(mime)) return J({ error: "Use an MP3, WAV, OGG or M4A file." }, 400);
      if (!/^[A-Za-z0-9+/=]+$/.test(data) || data.length > 8000000) return J({ error: "That file is too big. Keep it under about 6 MB." }, 413);
      const list = await customSounds(); if (list.length >= 500) return J({ error: "500 custom sounds is the max. Delete one first." }, 400);
      const id = Date.now().toString(36) + crypto.randomBytes(2).toString("hex"), P = getStore({ name: "ouri", consistency: "strong" });
      { const mm = mime === "audio/mp3" ? "audio/mpeg" : mime, CH = 1500000;   // big sounds are split across several rows (each row holds about 1.5 MB)
        if (data.length <= CH) await P.setJSON("sfx/" + id, { mime: mm, data });
        else { const n = Math.ceil(data.length / CH); for (let i = 0; i < n; i++) await P.setJSON("sfx/" + id + "~" + i, { d: data.slice(i * CH, (i + 1) * CH) }); await P.setJSON("sfx/" + id, { mime: mm, n }); } } list.push({ id, name, price, t: Date.now() }); await P.setJSON("sfxlist", list);
      return J({ ok: true, sounds: await sfxList(true) });
    }
    if (b.op === "sfxpart") {   // owner uploads a big sound in pieces (any size): piece i of the sound whose temporary id is up
      const up = String(b.up || ""), i = Number(b.i), d = String(b.data || "");
      if (!/^[a-z0-9]{8,20}$/.test(up) || !(i >= 0 && i < 20000 && Number.isInteger(i))) return J({ error: "Bad upload piece." }, 400);
      if (!d || d.length > 900000 || d.length % 4 || !/^[A-Za-z0-9+/=]+$/.test(d.slice(0, 64) + d.slice(-64))) return J({ error: "Bad upload piece." }, 400);
      await getStore({ name: "ouri", consistency: "strong" }).setJSON("sfx/" + up + "~" + i, { d }); return J({ ok: true });
    }
    if (b.op === "sfxfin") {   // all pieces are up: make it a sound
      const up = String(b.up || ""), n = Number(b.n), name = String(b.name || "").replace(/[\u0000-\u001f\u007f<>]/g, " ").trim().slice(0, 24), price = Math.round(Number(b.price) || 0), mime = String(b.mime || "");
      if (!/^[a-z0-9]{8,20}$/.test(up) || !(n >= 1 && n <= 20000 && Number.isInteger(n))) return J({ error: "Bad upload." }, 400);
      if (!name) return J({ error: "Give the sound a name." }, 400); if (!(price >= 1 && price <= 5000)) return J({ error: "Price must be 1 to 5000 OLC Bucks." }, 400);
      if (!/^audio\/(mpeg|mp3|wav|x-wav|wave|ogg|webm|mp4|x-m4a|aac)$/.test(mime)) return J({ error: "Use an MP3, WAV, OGG or M4A file." }, 400);
      const P = getStore({ name: "ouri", consistency: "strong" }), list = await customSounds(); if (list.length >= 500) return J({ error: "500 custom sounds is the max. Delete one first." }, 400);
      for (const i of [...new Set([0, 1, Math.floor(n / 2), n - 2, n - 1])].filter(k => k >= 0 && k < n)) { const c = await P.get("sfx/" + up + "~" + i, { type: "json" }); if (!c || !c.d) return J({ error: "Upload was incomplete (piece " + (i + 1) + " of " + n + " missing). Try again." }, 400); }
      let szb = 0; const pcs = Number(b.pc); if (Number.isInteger(pcs) && pcs >= 3000 && pcs <= 450000 && pcs % 3 === 0 && Number(b.sz) > 0) { const last = await P.get("sfx/" + up + "~" + (n - 1), { type: "json" }), ld = String(last.d || ""), lb = Math.floor(ld.length / 4) * 3 - (ld.endsWith("==") ? 2 : ld.endsWith("=") ? 1 : 0); szb = (n - 1) * pcs + lb; }
      await P.setJSON("sfx/" + up, szb ? { mime: mime === "audio/mp3" ? "audio/mpeg" : mime, n, pc: pcs, sz: szb } : { mime: mime === "audio/mp3" ? "audio/mpeg" : mime, n }); list.push({ id: up, name, price, t: Date.now() }); await P.setJSON("sfxlist", list);
      return J({ ok: true, sounds: await sfxList(true) });
    }
    if (b.op === "sfxedit" || b.op === "sfxdel" || b.op === "sfxrestore") {   // rename / reprice / delete (custom) / hide or restore (built-in)
      const id = String(b.id || ""), P = getStore({ name: "ouri", consistency: "strong" }), list = await customSounds(), it = list.find(x => x.id === id), pre = PRESETS.find(x => x.id === id);
      if (!it && !pre) return J({ error: "Not found." }, 404);
      if (b.op === "sfxedit") {
        const name = String(b.name || "").replace(/[\u0000-\u001f\u007f<>]/g, " ").trim().slice(0, 24), price = Math.round(Number(b.price) || 0);
        if (!name) return J({ error: "The name can't be empty." }, 400); if (!(price >= 1 && price <= 5000)) return J({ error: "Price must be 1 to 5000 OLC Bucks." }, 400);
        if (it) { it.name = name; it.price = price; await P.setJSON("sfxlist", list); } else await sfxSetOv(id, { name, price });
      } else if (b.op === "sfxrestore") { if (pre) await sfxSetOv(id, { hide: false }); }
      else if (it) { await P.setJSON("sfxlist", list.filter(x => x.id !== id)); const meta = await P.get("sfx/" + id, { type: "json" }); if (meta && meta.n) for (let i = 0; i < meta.n; i++) await P.setJSON("sfx/" + id + "~" + i, {}); await P.setJSON("sfx/" + id, {}); }
      else await sfxSetOv(id, { hide: true });
      return J({ ok: true, sounds: await sfxList(true) });
    }
    if (b.op === "announce") {   // owner sets the site-wide announcement bar
      const text = String(b.text || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200), on = b.on !== false && !!text;
      let link = String(b.link || "").trim().slice(0, 300); if (link && !/^https:\/\/[^\s]+$/i.test(link)) link = "";
      const style = ["info", "live", "alert"].includes(b.style) ? b.style : "info";
      const a = { id: Date.now().toString(36), text, link, style, on, t: Date.now() }; await s.setJSON("announce", a); return J({ ok: true, a: on ? a : null });
    }
    if (b.op === "delete") {
      const list = (await s.get("chat", { type: "json" })) || [];
      await s.setJSON("chat", list.filter(m => m.id !== String(b.id)));
      const d = dayOf(idTime(b.id) || Date.now()), day = (await s.get("arch/" + d, { type: "json" })) || [];
      if (day.length) await s.setJSON("arch/" + d, day.filter(m => m.id !== String(b.id)));
      return J({ ok: true });
    }
    if (b.op === "cfg") {
      const cur = await getCfg(s), slow = b.slow == null ? cur.slow : Math.max(0, Math.min(Number(b.slow) || 0, 300));
      const words = b.words == null ? cur.words : String(Array.isArray(b.words) ? b.words.join("\n") : b.words).split(/[\n,]+/).map(x => x.trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 300);
      await s.setJSON("cfg", { slow, words, pin: cur.pin }); return J({ ok: true, slow, words });
    }
    if (b.op === "pin" || b.op === "unpin") {
      const cur = await getCfg(s); let pin = null;
      if (b.op === "pin") { const text = String(b.text || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300); if (!text) return J({ error: "Type something to pin." }, 400); pin = { text, by: String(isMod && actor ? actor.name : (b.name || "")).slice(0, 20), t: Date.now() }; }
      await s.setJSON("cfg", { slow: cur.slow, words: cur.words, pin }); return J({ ok: true, pin });
    }
    if (b.op === "poll") {
      const q = String(b.q || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120), opts = (Array.isArray(b.opts) ? b.opts : []).map(x => String(x || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 40)).filter(Boolean).slice(0, 5);
      if (!q || opts.length < 2) return J({ error: "A poll needs a question and at least 2 options." }, 400);
      const p = { id: Date.now().toString(36), q, opts, votes: {}, open: true, by: String(isMod && actor ? actor.name : "Ouri").slice(0, 20), t: Date.now() };
      await s.setJSON("poll", p); return J({ ok: true, poll: pubPoll(p, null) });
    }
    if (b.op === "pollend") { const p = await s.get("poll", { type: "json" }); if (!p) return J({ ok: true }); p.open = false; await s.setJSON("poll", p); return J({ ok: true, poll: pubPoll(p, null) }); }
    if (b.op === "pollclear") { await s.delete("poll"); return J({ ok: true }); }
    if (b.op === "spotlight") {
      const nm = String(b.name || "").trim().slice(0, 24); if (!nm) { await s.delete("spot"); return J({ ok: true, auto: true }); }
      const pt = (await s.get("points", { type: "json" })) || {}, hit = Object.values(pt).find(x => x.n && x.n.toLowerCase() === nm.toLowerCase());
      if (!hit) return J({ error: "No chat account with that name has OLC Bucks yet." }, 404);
      await s.setJSON("spot", { n: hit.n, note: String(b.note || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 80), t: Date.now() }); return J({ ok: true, name: hit.n });
    }
    if (b.op === "badge") {
      const uid = String(b.uid || ""); if (!/^[a-f0-9]{16}$/.test(uid)) return J({ error: "uid" }, 400);
      const bd = (await s.get("badges", { type: "json" })) || {}, parts = String(b.badge || "").toUpperCase().split(",").map(x => x.trim()).filter(Boolean);
      if (parts.some(x => !BADGES.includes(x))) return J({ error: "badge" }, 400);
      const v = [...new Set(parts)].join(",");
      if (v) bd[uid] = v; else delete bd[uid]; await s.setJSON("badges", bd); return J({ ok: true });
    }
    if (b.op === "clear") { await s.setJSON("clearedAt", { t: Date.now() }); return J({ ok: true }); } // hides everything older; archive is kept
    if (b.op === "erase") { // wipes the live chat AND the permanent history
      await s.setJSON("chat", []); await s.setJSON("clearedAt", { t: Date.now() });
      const { blobs } = await s.list({ prefix: "arch/" }); for (const x of blobs) await s.delete(x.key);
      return J({ ok: true });
    }
    if (b.op === "purge") { // remove every message from one person
      const uid = String(b.uid || ""); if (!/^[a-f0-9]{16}$/.test(uid)) return J({ error: "uid" }, 400);
      await s.setJSON("chat", ((await s.get("chat", { type: "json" })) || []).filter(m => m.uid !== uid));
      const { blobs } = await s.list({ prefix: "arch/" });
      for (const x of blobs) { const arr = (await s.get(x.key, { type: "json" })) || []; const keep = arr.filter(m => m.uid !== uid); if (keep.length !== arr.length) await s.setJSON(x.key, keep); }
      return J({ ok: true });
    }
    const mutes = (await s.get("mutes", { type: "json" })) || {};
    if (b.op === "mute") {
      const uid = String(b.uid || ""); if (!/^[a-f0-9]{16}$/.test(uid)) return J({ error: "uid" }, 400);
      const mins = Math.max(0, Math.min(Number(b.minutes) || 0, 525600));
      const ban = b.ban === true, nm = String(b.name || "").slice(0, 20);
      mutes[uid] = { name: nm, until: !ban && mins ? Date.now() + mins * 60000 : 0, ban, t: Date.now() };
      await logMod(s, { uid, name: nm, op: ban ? "ban" : "timeout", mins: ban ? 0 : mins });
    } else { const uid = String(b.uid || ""); if (isMod && mutes[uid] && mutes[uid].ban) return J({ error: "Only the owner can lift a ban." }, 403); await logMod(s, { uid, name: (mutes[uid] || {}).name || "", op: "lift" }); delete mutes[uid]; }
    await s.setJSON("mutes", activeMutes(mutes)); return J({ ok: true });
  }

  // ---- posting (account required) ----
  if (limited(req, "chat", 40, 60000)) return J({ error: "Slow down a little." }, 429);
  const me = await sessionUser(req, s);
  if (!me) return J({ error: "Log in to chat." }, 401);
  const mutes = activeMutes(await s.get("mutes", { type: "json" }));
  if (mutes[me.id]) return J({ error: mutes[me.id].ban ? "You’ve been banned from chat." : "You’re timed out for a bit. Try again soon.", muted: true }, 403);
  if (b.op === "rbset") {   // equip (or remove) one rare chat badge; it has to be unlocked by level
    const tk = String(b.badge || "").toUpperCase(), rbm = (await s.get("rbadge", { type: "json" })) || {};
    if (tk) { const lvR = lvOf((((await s.get("points", { type: "json" })) || {})[me.id] || {}).p || 0); if (!rbOk(tk, lvR)) return J({ error: "That badge unlocks at a higher level." }, 400); rbm[me.id] = tk; } else delete rbm[me.id];
    await s.setJSON("rbadge", rbm); return J({ ok: true, rb: rbm[me.id] || "" });
  }
  if (b.op === "bdhide") {   // show / hide one of my own badges in chat
    const bn = String(b.badge || "").toUpperCase(); if (!/^[A-Z]{2,12}$/.test(bn)) return J({ error: "badge" }, 400);
    const hb = (await s.get("hidebd", { type: "json" })) || {}, cur = (hb[me.id] || []).filter(x => x !== bn); if (b.hide) cur.push(bn);
    if (cur.length) hb[me.id] = cur; else delete hb[me.id]; await s.setJSON("hidebd", hb); return J({ ok: true, hb: cur });
  }
  if (b.op === "color") {
    const col = String(b.color || ""); const cs = (await s.get("colors", { type: "json" })) || {};
    if (col && !COLORS.includes(col)) { const lvC = lvOf((((await s.get("points", { type: "json" })) || {})[me.id] || {}).p || 0); if (!PREM.concat(RARE).some(([pc, pl]) => pc === col && lvC >= pl)) return J({ error: "That color unlocks at a higher level." }, 400); }
    if (col) cs[me.id] = col; else delete cs[me.id]; await s.setJSON("colors", cs); return J({ ok: true, color: col });
  }
  if (b.op === "pollvote") {
    const p = await s.get("poll", { type: "json" }), i = Number(b.i);
    if (!p || !p.open) return J({ error: "That poll is closed." }, 400);
    if (!Number.isInteger(i) || i < 0 || i >= p.opts.length) return J({ error: "Bad option." }, 400);
    p.votes[me.id] = i; await s.setJSON("poll", p); return J({ ok: true, poll: pubPoll(p, me.id) });
  }
  if (b.op === "react") {
    const id = String(b.id || ""), em = String(b.emoji || ""); if (!/^[a-z0-9]{6,24}$/.test(id) || !EMOJI.includes(em)) return J({ error: "Bad request." }, 400);
    const rx = (await s.get("reacts", { type: "json" })) || {}, e = (rx[id] ||= {}), a = (e[em] ||= []), i = a.indexOf(me.id);
    if (i >= 0) a.splice(i, 1); else if (a.length < 300) a.push(me.id);
    if (!a.length) delete e[em]; if (!Object.keys(e).length) delete rx[id];
    const keys = Object.keys(rx); if (keys.length > 800) for (const k of keys.sort((x, y) => idTime(x) - idTime(y)).slice(0, keys.length - 800)) delete rx[k];
    await s.setJSON("reacts", rx); return J({ ok: true, rx: rxOf(rx, id, me.id) || {} });
  }
  if (["checkin", "link", "sync", "quest", "sfx", "klink"].includes(b.op)) {
    const pt = (await s.get("points", { type: "json" })) || {}, r = recOf(pt, me), day = etDay();
    await applyKp(s, pt, r, me.id);
    if (b.op !== "klink" && b.op !== "link" && dayHit(r, day)) { await stkSync(s, r, me.id); await s.setJSON("points", pt); }
    if (b.op === "klink") return J({ ok: true, code: await kickLinkNew(me.id), pts: ptsInfo(r, day) });
    if (b.op === "sfx") {   // spend points to play a sound on Ouri's stream (only while he is live)
      const id = String(b.id || ""), it = (await sfxList()).find(x => x.id === id); if (!it) return J({ error: "That sound isn't available." }, 404);
      const now = Date.now(), isOwner = owner;
      if (!isOwner) {
        let live = false; try { const j = await (await fetch(new URL("/api/status", req.url))).json(); live = !!(j && j.live); } catch {}
        if (!live) return J({ error: "Sounds only work while Ouri is live." }, 400);
        const bal = ptsInfo(r, day).bal; if (bal < it.price) return J({ error: "Not enough OLC Bucks. You have " + bal.toLocaleString() + ", this costs " + it.price + "." }, 400);
        if (!r.sx || r.sx.d !== day) r.sx = { d: day, n: 0 };
        r.sp = (r.sp || 0) + it.price; r.sx.n++; r.sxT = now;
      }
      await sfxPush(it.id, it.name, me.name); if (!isOwner) addP(r, 1); await s.setJSON("points", pt);   // playing a sound gives 1 point back
      return J({ ok: true, name: it.name, pts: ptsInfo(r, day), left: isOwner ? 99 : 15 - r.sx.n });
    }
    if (b.op === "checkin") {
      if (r.ci === day) return J({ error: "You already checked in today. Come back tomorrow!" }, 400);
      const prev = r.ci;
      r.st = r.ci === yday() ? (r.st || 0) + 1 : 1; r.ci = day; touchStreak(r); r.st = Math.max(r.st, r.sk || 0); await stkSync(s, r, me.id);
      const base = 150, sbn = streakBonus(r.st), cbn = prev && dayDiff(prev, day) >= 7 ? 100 : 0;   // flat 150 + streak bonus + come-back bonus (7+ days away)
      const w = wgOf(r); if (!w.days.includes(day)) w.days.push(day);
      addP(r, base + sbn + cbn); const chest = wgCheck(r), gain = base + sbn + cbn + chest;
      await s.setJSON("points", pt); return J({ ok: true, gain, base, sb: sbn, cb: cbn, chest, st: r.st, pts: ptsInfo(r, day) });
    }
    if (b.op === "link") {   // ties this browser's clip-voting id to the account so clip upvotes can earn points
      const vid = String(b.vid || ""); if (!/^[A-Za-z0-9_-]{4,60}$/.test(vid)) return J({ error: "vid" }, 400);
      const lk = (await s.get("links", { type: "json" })) || {};
      if (lk[vid] && lk[vid] !== me.id) return J({ ok: false }, 200);
      if (!r.vids.includes(vid) && r.vids.length < 3) { r.vids.push(vid); lk[vid] = me.id; await s.setJSON("links", lk); await s.setJSON("points", pt); }
      return J({ ok: true, pts: ptsInfo(r, day) });
    }
    if (b.op === "sync") {
      if (Date.now() - (r.sy || 0) < 20000) return J({ ok: true, gain: 0, pts: ptsInfo(r, day) });
      r.sy = Date.now(); const gain = await syncUps(r); await s.setJSON("points", pt); return J({ ok: true, gain, pts: ptsInfo(r, day) });
    }
    if (b.op === "quest") {
      if (!r.vids.length && !(b.q === "upload" && r.n)) return J({ ok: false }, 200);
      const db = getStore("ouri");
      if (b.q === "vote") {
        r.pc ||= []; const id = String(b.id || ""); if (!/^[A-Za-z0-9_-]{1,60}$/.test(id) || r.q.v.includes(id) || r.pc.includes(id) || r.q.v.length >= Q_V) return J({ ok: true, pts: ptsInfo(r, day) });   // each clip pays once, ever
        const votes = (await db.get("votes", { type: "json" })) || {};
        if (r.vids.some(v => votes[v] && votes[v].v && votes[v].v[id])) { r.q.v.push(id); wgOf(r).v++; r.pc.push(id); if (r.pc.length > 3000) r.pc = r.pc.slice(-3000); }
      } else if (b.q === "upload") {
        const clips = (await db.get("clips", { type: "json" })) || {};
        r.q.u = Math.min(Q_U, Object.values(clips).filter(x => x && (r.vids.includes(x.by) || (r.n && x.by === r.n)) && etDay(Date.now() - x.created) === day).length);
      }
      const gain = questPay(r) + wgCheck(r); await s.setJSON("points", pt); return J({ ok: true, gain, pts: ptsInfo(r, day) });
    }
  }
  const cfg = await getCfg(s);
  const last = (await s.get("last/" + me.id, { type: "json" })) || { t: 0 };
  const gap = owner ? 0 : Math.max(GAP, cfg.slow * 1000), wait = gap - (Date.now() - last.t);
  if (wait > 0) return J({ error: cfg.slow ? "Slow mode is on. Wait " + Math.ceil(wait / 1000) + "s." : "Slow down a little.", wait: Math.ceil(wait / 1000) }, 429);
  const text = String(b.text || "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!text) return J({ error: "Type a message first." }, 400);
  if (!owner && hasLink(text)) return J({ error: "Only Kick clip links are allowed in chat." }, 400);
  if (!owner && cfg.words.length && badWord(text, cfg.words)) return J({ error: "That message has a word that isn’t allowed here." }, 400);
  let reply = null;
  if (b.reply && /^[a-z0-9]{6,24}$/.test(String(b.reply))) { const src = ((await s.get("chat", { type: "json" })) || []).find(x => x.id === String(b.reply)); if (src) reply = { id: src.id, name: src.name, text: snip(src.text) }; }
  await s.setJSON("last/" + me.id, { t: Date.now() });
  const msg = { id: Date.now().toString(36) + crypto.randomBytes(3).toString("hex"), uid: me.id, name: me.name, text, t: Date.now(), badge: owner ? "OWNER" : "" }; if (reply) msg.reply = reply;
  const list = (await s.get("chat", { type: "json" })) || [];
  list.push(msg); await s.setJSON("chat", list.slice(-KEEP));
  await migrate(s); await archAdd(s, [msg]);
  const pt = (await s.get("points", { type: "json" })) || {}, pr = recOf(pt, me), pday = etDay();
  await applyKp(s, pt, pr, me.id);
  if (pr.d !== pday) { pr.d = pday; pr.dp = 0; }
  if (Date.now() - (pr.t || 0) >= 20000 && pr.dp < 200) { addP(pr, 2); pr.dp += 2; pr.t = Date.now(); }
  touchStreak(pr); await stkSync(s, pr, me.id); pr.mc = (pr.mc || 0) + 1; bump(pr, 0, 1); pr.q.m++; questPay(pr); await s.setJSON("points", pt);
  let bot = null; const cm = /^!([a-z]{2,12})(?:\s|$)/i.exec(text);
  if (cm) { const reply = await botReply(cm[1].toLowerCase(), { me, pt, pr, req, s }); if (reply) { bot = { id: (Date.now() + 1).toString(36) + crypto.randomBytes(3).toString("hex"), uid: "bot", name: "OuriBot", text: reply, t: Date.now() + 1, badge: "BOT" }; const l2 = (await s.get("chat", { type: "json" })) || []; l2.push(bot); await s.setJSON("chat", l2.slice(-KEEP)); await archAdd(s, [bot]); } }
  const mp = { badges: (await s.get("badges", { type: "json" })) || {}, colors: (await s.get("colors", { type: "json" })) || {}, reacts: {}, pts: pt };
  return J({ ok: true, message: pubMsg(msg, mp, me.id, false), bot: bot ? pubMsg(bot, mp, me.id, false) : undefined });
};
