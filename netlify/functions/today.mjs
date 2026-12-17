import crypto from "node:crypto";
import { todayState, todayAdd, todayReset } from "./todaylib.mjs";
export const config = { path: "/api/today" };
// OBS Browser Source:  https://streamgrind.com/api/today        (style A: outline card)
//                      https://streamgrind.com/api/today?style=b (style B: big numbers, no box)
//   options: ?scale=1.2  ?rows=5 (how many names to show)  ?demo=1 (fake data, no server)
// Owner test: /api/today?test=KEY&kind=sub&n=2&name=Bob  (kind = sub | resub | kicks)   reset: /api/today?test=KEY&reset=1
// It resets by itself every time your Kick stream goes live.
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const eqSafe = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export default async (req) => {
  const q = new URL(req.url).searchParams;
  if (q.get("test")) {
    if (!process.env.OWNER_KEY || !eqSafe(q.get("test"), process.env.OWNER_KEY)) return J({ error: "no" }, 401);
    if (q.get("reset")) return J({ ok: true, reset: true, st: await todayReset() });
    const kind = ["sub", "resub", "kicks"].includes(q.get("kind")) ? q.get("kind") : "sub";
    return J({ ok: true, st: await todayAdd(kind, q.get("name") || "TestUser", Number(q.get("n")) || (kind === "kicks" ? 100 : 1)) });
  }
  if (q.get("state")) return J({ ok: true, st: await todayState() });
  return new Response(PAGE, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
};

const PAGE = String.raw`<!doctype html><html><head><meta charset="utf-8"><title>Today</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@500;700;800&family=Anton&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box}html,body{margin:0;background:transparent;overflow:hidden;color:#fff;font-family:Poppins,"Segoe UI",Arial,sans-serif}
#w{position:fixed;left:18px;top:18px;transform:scale(var(--s,1));transform-origin:top left}
.k{color:#53fc18}.g{color:#ffc83a}
/* ---- A: thin white outline card ---- */
.A .card{display:inline-block;min-width:330px;border:2px solid rgba(255,255,255,.9);border-radius:12px;padding:12px 18px 12px;background:rgba(0,0,0,.28);font:500 18px/1.6 Poppins,sans-serif;text-shadow:0 1px 3px rgba(0,0,0,.7)}
.A .tot{display:flex;gap:26px;align-items:flex-end;padding-bottom:8px;margin-bottom:6px;border-bottom:1px solid rgba(255,255,255,.35)}
.A .n{font:700 30px/1 Poppins,sans-serif}.A .l{font:700 12px Poppins,sans-serif;letter-spacing:.16em;margin-top:4px;opacity:.95}
/* ---- B: big numbers, no box ---- */
.B .card{font:500 19px/1.55 Poppins,sans-serif;text-shadow:0 2px 8px rgba(0,0,0,.85),0 0 2px rgba(0,0,0,.9)}
.B .tot{display:flex;gap:34px;margin-bottom:6px}.B .n{font:400 92px/.9 Anton,Impact,sans-serif;letter-spacing:.01em}.B .l{font:700 14px Poppins,sans-serif;letter-spacing:.24em;margin-top:6px}
/* rows */
.row{display:flex;gap:10px;justify-content:space-between;white-space:nowrap;transition:transform .45s cubic-bezier(.2,.9,.2,1),opacity .45s}
.row.new{opacity:0;transform:translateX(-16px)}.row b{font-weight:700}.row i{font-style:normal;font-weight:700}
.bump{animation:bump .6s cubic-bezier(.2,.9,.2,1)}@keyframes bump{0%{transform:scale(1)}35%{transform:scale(1.22)}100%{transform:scale(1)}}
.empty{opacity:.75;font-size:.9em}
</style></head><body><div id="w"></div>
<script>
(function(){
var Q=new URLSearchParams(location.search),ST=(Q.get("style")||"a").toUpperCase()==="B"?"B":"A",ROWS=Math.max(1,Math.min(10,+Q.get("rows")||5));
document.documentElement.style.setProperty("--s",Q.get("scale")||1);var w=document.getElementById("w");w.className=ST;
w.innerHTML='<div class="card"><div class="tot"><div><div class="n" id="ns">0</div><div class="l">SUBS TODAY</div></div><div><div class="n k" id="nk">0</div><div class="l">KICKS TODAY</div></div></div><div id="rows"></div></div>';
var fmt=function(n){return Number(n||0).toLocaleString()};
function line(r){var p=[];if(r.g)p.push(r.g+" gifted sub"+(r.g>1?"s":""));if(r.s)p.push(r.s>1?r.s+" subs":"subscribed");if(r.k)p.push(fmt(r.k)+" KICKs");return p.join(" + ")}
var last={s:-1,k:-1,keys:""},shown={};
function render(st){
  var ns=document.getElementById("ns"),nk=document.getElementById("nk");
  if(st.subs!==last.s){ns.textContent=fmt(st.subs);if(last.s>=0){ns.classList.remove("bump");void ns.offsetWidth;ns.classList.add("bump")}last.s=st.subs}
  if(st.kicks!==last.k){nk.textContent=fmt(st.kicks);if(last.k>=0){nk.classList.remove("bump");void nk.offsetWidth;nk.classList.add("bump")}last.k=st.kicks}
  var box=document.getElementById("rows"),list=(st.list||[]).slice(0,ROWS);box.textContent="";
  if(!list.length){var e=document.createElement("div");e.className="empty";e.textContent="No subs or KICKs yet today";box.appendChild(e);return}
  list.forEach(function(r){var d=document.createElement("div"),key=r.n+"|"+r.g+"|"+r.s+"|"+r.k;d.className="row"+(shown[key]?"":" new");
    var b=document.createElement("b");b.className="g";b.textContent=r.n;var i=document.createElement("i");i.className=r.k&&!r.g&&!r.s?"k":"";i.textContent=line(r);d.appendChild(b);d.appendChild(i);box.appendChild(d);
    if(!shown[key]){shown[key]=1;requestAnimationFrame(function(){requestAnimationFrame(function(){d.classList.remove("new")})})}});
}
if(Q.has("demo")){var D={subs:4,kicks:3000,list:[{n:"Luna",g:2,s:0,k:0},{n:"BigKicker",g:0,s:0,k:2500},{n:"GiftKing",g:0,s:1,k:0},{n:"Tony",g:0,s:0,k:500}]};render(D);
  setInterval(function(){var names=["Mo","Dex","Kayla","Zeke","Rico"],n=names[(Math.random()*5)|0];if(Math.random()<.5){D.subs+=1;D.list.unshift({n:n,g:1,s:0,k:0})}else{var a=[100,250,500,1000][(Math.random()*4)|0];D.kicks+=a;D.list.unshift({n:n,g:0,s:0,k:a})}render(D)},4000);return}
function poll(){fetch("/api/today?state=1",{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){if(j&&j.st)render(j.st)}).catch(function(){})}
poll();setInterval(poll,2500);
})();
</script></body></html>`;
