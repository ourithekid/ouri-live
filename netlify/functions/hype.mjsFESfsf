import crypto from "node:crypto";
import { hypeState, hypeAdd, hypeReset, hypeCore, HYPE } from "./hypelib.mjs";
export const config = { path: "/api/hype" };
// OBS Browser Source:  https://streamgrind.com/api/hype
//   options: ?pos=tc|tl|tr|bl|br (default tc)  ?scale=1.2  ?mute=1  ?demo=1 (fake train, no server)
// Owner test (put your OWNER_KEY in the link): /api/hype?test=KEY&kind=sub&n=5&name=Bob   (kind = sub | resub | kicks)   /api/hype?test=KEY&reset=1
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const eqSafe = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const view = st => ({ on: !!st.on, level: st.level || 0, pts: st.pts || 0, goal: st.goal || 0, end: st.end || 0, started: st.started || 0, subs: st.subs || 0, kicks: st.kicks || 0, last: st.last || [], ended: st.ended || null, best: st.best || null, seq: st.seq || 0, ev: st.ev || [],
  top: Object.keys(st.who || {}).map(k => ({ n: k, p: st.who[k].p })).sort((a, b) => b.p - a.p).slice(0, 3) });

export default async (req) => {
  const url = new URL(req.url), q = url.searchParams;
  if (q.get("test")) {
    if (!process.env.OWNER_KEY || !eqSafe(q.get("test"), process.env.OWNER_KEY)) return J({ error: "no" }, 401);
    if (q.get("reset")) { await hypeReset(); return J({ ok: true, reset: true }); }
    const kind = ["sub", "resub", "kicks"].includes(q.get("kind")) ? q.get("kind") : "sub";
    return J({ ok: true, st: view(await hypeAdd(kind, q.get("name") || "TestUser", Number(q.get("n")) || 1)) });
  }
  if (q.get("state")) return J({ ok: true, now: Date.now(), cfg: { levelSec: HYPE.levelSec, endShowSec: HYPE.endShowSec }, st: view(await hypeState()) });
  return new Response(PAGE.replace("/*CORE*/", hypeCore.toString()).replace("/*CFG*/", JSON.stringify(HYPE)), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
};

const PAGE = String.raw`<!doctype html><html><head><meta charset="utf-8"><title>Hype Train</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Poppins:wght@600;700;800&family=Inter:wght@600;800&display=swap" rel="stylesheet">
<style>
:root{--red:#e0121b;--red2:#8e0710;--gold:#ffc83a;--gold2:#b87414;--neon:#53fc18;--ink:#f4f6fa;--s:1}
*{box-sizing:border-box}html,body{margin:0;background:transparent;overflow:hidden;font-family:Inter,Segoe UI,Arial,sans-serif;color:var(--ink)}
#stage{position:fixed;left:50%;top:18px;transform:translateX(-50%) scale(var(--s));transform-origin:top center;width:720px}
body.tl #stage{left:18px;transform:scale(var(--s));transform-origin:top left}body.tr #stage{left:auto;right:18px;transform:scale(var(--s));transform-origin:top right}
body.bl #stage{top:auto;bottom:18px;left:18px;transform:scale(var(--s));transform-origin:bottom left}body.br #stage{top:auto;bottom:18px;left:auto;right:18px;transform:scale(var(--s));transform-origin:bottom right}
.card{position:relative;border-radius:26px;padding:16px 20px 18px;background:linear-gradient(165deg,rgba(14,52,26,.96),rgba(3,18,9,.97));border:2px solid var(--gold);
 box-shadow:0 12px 40px rgba(0,0,0,.55),0 0 0 1px rgba(0,0,0,.6),inset 0 0 0 2px rgba(0,0,0,.35),0 0 38px rgba(255,200,58,.28);overflow:hidden;
 transform:translateY(-170%);opacity:0;transition:transform .7s cubic-bezier(.2,1.1,.3,1),opacity .4s}
.card.in{transform:none;opacity:1}
.card:before{content:"";position:absolute;inset:0;background:linear-gradient(115deg,transparent 35%,rgba(255,255,255,.07) 50%,transparent 65%);background-size:300% 100%;animation:sweep 4s linear infinite;pointer-events:none}
@keyframes sweep{from{background-position:150% 0}to{background-position:-150% 0}}
.hd{display:flex;align-items:center;gap:14px;position:relative}
.logo{width:64px;height:64px;border-radius:16px;flex:none;box-shadow:0 0 0 2px var(--gold),0 0 18px rgba(255,200,58,.55);animation:rock 1.6s ease-in-out infinite}
@keyframes rock{50%{transform:translateY(-3px) scale(1.04)}}
.ttl{font:400 38px/1 Anton,Impact,sans-serif;letter-spacing:.06em;color:#fff;text-shadow:0 3px 0 rgba(0,0,0,.5)}
.sub{font:800 13px Inter;letter-spacing:.18em;color:var(--gold);margin-top:5px}
.lvl{font:400 34px/1 Anton,Impact,sans-serif;letter-spacing:.04em;padding:9px 18px 6px;border-radius:14px;color:#2a0a00;background:linear-gradient(180deg,#ffe48a,var(--gold) 45%,var(--gold2));box-shadow:0 0 22px rgba(255,200,58,.6),inset 0 2px 0 rgba(255,255,255,.7)}
.lvl.pop{animation:pop .7s cubic-bezier(.2,1.6,.4,1)}@keyframes pop{0%{transform:scale(1)}40%{transform:scale(1.55) rotate(-4deg)}100%{transform:scale(1)}}
.sp{flex:1}
.tw{text-align:right}.tl{font:800 12px Inter;letter-spacing:.2em;color:#c7d6cc}
.time{font:400 54px/1 Anton,Impact,sans-serif;letter-spacing:.04em;font-variant-numeric:tabular-nums;text-shadow:0 3px 0 rgba(0,0,0,.5)}.time.low{color:#ff5a5a;animation:blink .6s steps(2) infinite}@keyframes blink{50%{opacity:.5}}
.bar{position:relative;height:50px;border-radius:25px;margin-top:14px;background:#04120a;overflow:hidden;border:2px solid rgba(255,200,58,.55);box-shadow:inset 0 3px 10px rgba(0,0,0,.8)}
.fill{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:25px;background:linear-gradient(180deg,#ff5a55 0%,var(--red) 38%,var(--red2) 100%);transition:width .8s cubic-bezier(.2,.9,.3,1);box-shadow:0 0 22px rgba(224,18,27,.9)}
.fill:before{content:"";position:absolute;left:10px;right:10px;top:4px;height:30%;border-radius:20px;background:linear-gradient(180deg,rgba(255,255,255,.55),rgba(255,255,255,0))}
.fill:after{content:"";position:absolute;right:0;top:0;bottom:0;width:46px;border-radius:0 25px 25px 0;background:linear-gradient(90deg,rgba(255,226,140,0),rgba(255,226,140,.95))}
.ptxt{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:800 24px Inter,sans-serif;letter-spacing:.04em;color:#fff;text-shadow:0 2px 0 rgba(0,0,0,.85),0 0 10px rgba(0,0,0,.8)}
.ft{display:flex;gap:18px;margin-top:14px;align-items:flex-start;position:relative}
.tick{flex:1;min-height:68px;font:600 19px/1.4 Inter,sans-serif;color:#dfe9e2}
.tick div{opacity:0;transform:translateX(-14px);animation:tin .5s forwards;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tick div:nth-child(n+3){opacity:.5!important}
.tick b{color:var(--gold);font-weight:800}.tick i{font-style:normal;color:var(--neon);font-weight:800}
@keyframes tin{to{opacity:1;transform:none}}
.top{display:flex;gap:6px;flex-direction:column;width:225px}
.top div{display:flex;align-items:center;gap:9px;font:800 17px Inter,sans-serif;padding:5px 10px 5px 6px;border-radius:12px;background:rgba(255,255,255,.08)}
.top div:first-child{background:linear-gradient(90deg,rgba(255,200,58,.38),rgba(255,200,58,.08));box-shadow:0 0 14px rgba(255,200,58,.3)}
.top u{width:24px;height:24px;border-radius:50%;flex:none;display:grid;place-items:center;font:400 15px Anton;text-decoration:none;color:#2a0a00;background:linear-gradient(180deg,#fff,#aab0bb)}.top div:first-child u{background:linear-gradient(180deg,#ffe48a,var(--gold2))}.top div:nth-child(3) u{background:linear-gradient(180deg,#f0b27a,#9a5b2a)}
.top span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.top em{font-style:normal;color:var(--gold)}
.banner{position:absolute;left:0;right:0;top:calc(100% + 10px);text-align:center;pointer-events:none;z-index:5}
.banner div{display:inline-block;font:400 76px/1 Anton,Impact,sans-serif;letter-spacing:.05em;background:linear-gradient(180deg,#fff2b0,var(--gold) 50%,var(--gold2));-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 4px 0 rgba(0,0,0,.65)) drop-shadow(0 0 22px rgba(224,18,27,.9));animation:ban 2.6s cubic-bezier(.2,1.4,.4,1) forwards;opacity:0}
.banner small{display:block;font:800 24px Inter,sans-serif;letter-spacing:.12em;color:#fff;margin-top:6px;text-shadow:0 2px 0 #000,0 0 12px #000}
@keyframes ban{0%{opacity:0;transform:scale(.3) rotate(-6deg)}14%{opacity:1;transform:scale(1.15) rotate(2deg)}24%{transform:scale(1)}82%{opacity:1}100%{opacity:0;transform:scale(1.05) translateY(-20px)}}
.rec{display:none;text-align:center;position:relative}.rec .hd2{display:flex;align-items:center;justify-content:center;gap:14px}.rec h2{margin:0;font:400 38px Anton,Impact,sans-serif;letter-spacing:.07em}.rec p{margin:4px 0;font:600 21px Inter;color:#dfe9e2}
.rec .big{font:400 78px/1.05 Anton,Impact,sans-serif;background:linear-gradient(180deg,#fff2b0,var(--gold) 50%,var(--gold2));-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 3px 0 rgba(0,0,0,.6))}.rec .row{display:flex;justify-content:center;gap:10px;margin-top:10px;flex-wrap:wrap}
.rec .row div{padding:7px 15px;border-radius:12px;background:rgba(255,255,255,.1);font:800 18px Inter}.rec .row div:first-child{background:linear-gradient(90deg,rgba(255,200,58,.45),rgba(255,200,58,.15))}
#cf{position:fixed;inset:0;pointer-events:none}
/* NEON OUTLINE look (matches the sub / follower overlays) */
.card{background:rgba(6,8,12,.34);border:2px solid var(--gold);border-radius:22px;
 box-shadow:0 0 0 1px rgba(255,200,58,.25),0 0 18px rgba(255,200,58,.55),0 0 46px rgba(255,200,58,.25),inset 0 0 22px rgba(255,200,58,.10)}
.card:before{background:linear-gradient(115deg,transparent 38%,rgba(255,255,255,.09) 50%,transparent 62%);background-size:300% 100%}
.logo{border-radius:50%;box-shadow:0 0 0 2px var(--gold),0 0 16px rgba(255,200,58,.7)}
.ttl{font:700 34px/1 Poppins,Inter,sans-serif;letter-spacing:.04em;color:#fff;text-shadow:0 0 14px rgba(255,200,58,.75),0 2px 4px rgba(0,0,0,.8)}
.sub{font:700 13px Poppins,Inter,sans-serif;letter-spacing:.16em;color:var(--gold);text-shadow:0 0 10px rgba(255,200,58,.6),0 1px 3px #000}
.lvl{font:700 28px/1 Poppins,Inter,sans-serif;letter-spacing:.03em;padding:9px 18px;border-radius:999px;color:#fff;background:rgba(255,200,58,.12);border:2px solid var(--gold);text-shadow:0 0 12px rgba(255,200,58,.9),0 2px 3px #000;box-shadow:0 0 14px rgba(255,200,58,.6),inset 0 0 12px rgba(255,200,58,.25)}
.tl{font:700 12px Poppins,Inter,sans-serif;letter-spacing:.2em;color:var(--gold);text-shadow:0 0 8px rgba(255,200,58,.6),0 1px 3px #000}
.time{font:700 56px/1 Poppins,Inter,sans-serif;letter-spacing:.01em;color:#fff;text-shadow:0 0 18px rgba(255,200,58,.7),0 3px 6px rgba(0,0,0,.85)}.time.low{color:#ff6a6a;text-shadow:0 0 18px rgba(255,40,40,.9),0 3px 6px #000}
.bar{background:rgba(0,0,0,.35);border:2px solid var(--gold);box-shadow:0 0 14px rgba(255,200,58,.45),inset 0 0 14px rgba(0,0,0,.6)}
.fill{background:linear-gradient(90deg,var(--red2),var(--red) 55%,#ff8a3a);box-shadow:0 0 20px rgba(255,90,40,.85)}
.fill:before{background:linear-gradient(180deg,rgba(255,255,255,.35),rgba(255,255,255,0))}
.fill:after{background:linear-gradient(90deg,rgba(255,226,140,0),rgba(255,226,140,.9))}
.ptxt{font:700 24px Poppins,Inter,sans-serif;text-shadow:0 2px 4px rgba(0,0,0,.95),0 0 10px rgba(0,0,0,.9)}
.tick{font:600 19px/1.4 Poppins,Inter,sans-serif;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.95)}.tick b{color:var(--gold);font-weight:700;text-shadow:0 0 10px rgba(255,200,58,.6),0 1px 3px #000}.tick i{text-shadow:0 0 10px rgba(83,252,24,.6),0 1px 3px #000}
.top div{font:700 17px Poppins,Inter,sans-serif;background:rgba(255,255,255,.05);border:1px solid rgba(255,200,58,.35);text-shadow:0 1px 3px #000}
.top div:first-child{background:rgba(255,200,58,.14);border-color:var(--gold);box-shadow:0 0 12px rgba(255,200,58,.45)}
.top u{font:700 14px Poppins,sans-serif}
.banner div{font:800 70px/1 Poppins,Inter,sans-serif;letter-spacing:.03em;background:none;-webkit-background-clip:initial;color:#fff;filter:none;text-shadow:0 0 12px var(--gold),0 0 30px rgba(255,200,58,.9),0 4px 8px #000}
.banner small{font:700 24px Poppins,Inter,sans-serif;color:var(--gold)}
.rec h2{font:700 32px Poppins,Inter,sans-serif;letter-spacing:.04em;color:#fff;text-shadow:0 0 14px rgba(255,200,58,.75),0 2px 4px #000}.rec p{font:600 21px Poppins,Inter,sans-serif;color:#fff;text-shadow:0 1px 4px #000}
.rec .big{font:800 72px/1.05 Poppins,Inter,sans-serif;background:none;-webkit-background-clip:initial;color:#fff;filter:none;text-shadow:0 0 14px var(--gold),0 0 34px rgba(255,200,58,.8),0 4px 8px #000}
.rec .row div{font:700 18px Poppins,Inter,sans-serif;background:rgba(255,255,255,.05);border:1px solid rgba(255,200,58,.4)}.rec .row div:first-child{background:rgba(255,200,58,.16);border-color:var(--gold);box-shadow:0 0 12px rgba(255,200,58,.4)}

.sub,#ptxt,.ptxt,.top{display:none!important}
.ft{margin-top:12px}.tick{min-height:0;font:600 21px/1.45 Poppins,Inter,sans-serif;text-align:center}.tick i{display:none}.tick div{transform:none}.tick b{font-weight:700}
.card{padding:18px 22px 20px}

.logo{display:none}
.hd{align-items:flex-end;gap:0}
.hd>div:nth-child(2){position:absolute;left:0;top:-4px}.ttl{font-size:20px;letter-spacing:.14em}
.lvl{font:800 78px/1 Poppins,sans-serif;padding:14px 34px;margin-top:30px;border-radius:26px}
.tw{margin-top:30px}.time{font-size:96px}.tl{font-size:15px}
.bar{height:54px;border-radius:27px;margin-top:18px}.fill{border-radius:27px}
.card{padding:26px 28px 24px}
</style></head><body>
<div id="dbg" style="position:fixed;left:0;top:0;right:0;z-index:99999;background:#b00;color:#fff;font:700 16px Arial;padding:6px;display:none"></div>
<script data-cfasync="false">window.__name=function(f){return f};window.onerror=function(m,u,l,c){var d=document.getElementById("dbg");d.style.display="block";d.textContent="HYPE ERROR: "+m+" (line "+l+")"};window.addEventListener("unhandledrejection",function(e){var d=document.getElementById("dbg");d.style.display="block";d.textContent="HYPE ERROR: "+(e.reason&&e.reason.message||e.reason)})</script>
<div id="stage"><div class="card" id="card">
 <div id="live">
  <div class="hd">
   <img class="logo" src="/IMG_4818.png" alt="">
   <div><div class="ttl">HYPE TRAIN</div><div class="sub">OLC GIFTED SUB TRAIN</div></div><div class="lvl" id="lvl">LVL 1</div><div class="sp"></div><div class="tw"><div class="tl">TIME LEFT</div><div class="time" id="time">3:00</div></div>
  </div>
  <div class="bar"><div class="fill" id="fill"></div><div class="ptxt" id="ptxt">0 / 500</div></div>
  <div class="ft"><div class="tick" id="tick"></div><div class="top" id="top"></div></div>
 </div>
 <div class="rec" id="rec"><div class="hd2"><img class="logo" src="/IMG_4818.png" alt=""><h2>HYPE TRAIN COMPLETE</h2></div><div class="big" id="rlvl">LEVEL 1</div><p id="rsum"></p><div class="row" id="rtop"></div></div>
</div><div class="banner" id="ban"></div></div><canvas id="cf"></canvas>
<script data-cfasync="false">
var Q=new URLSearchParams(location.search),CFG=/*CFG*/;
var hypeCore=/*CORE*/;
document.documentElement.style.setProperty("--s",Number(Q.get("scale"))||1);if(Q.get("pos"))document.body.className=Q.get("pos");
var MUTE=Q.get("mute")==="1",DEMO=Q.get("demo")==="1",card=document.getElementById("card"),off=0,S=null,lastSeq=null,shownEnd=0,tickKey="";
var $=function(i){return document.getElementById(i)},esc=function(t){return String(t).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})};
var AC=null;function tone(seq){if(MUTE)return;try{AC=AC||new (window.AudioContext||window.webkitAudioContext)();var t=AC.currentTime;seq.forEach(function(n,i){var o=AC.createOscillator(),g=AC.createGain();o.type=n[2]||"sawtooth";o.frequency.value=n[0];g.gain.setValueAtTime(0,t+i*.13);g.gain.linearRampToValueAtTime(.16,t+i*.13+.02);g.gain.exponentialRampToValueAtTime(.001,t+i*.13+n[1]);o.connect(g);g.connect(AC.destination);o.start(t+i*.13);o.stop(t+i*.13+n[1]+.05)})}catch(e){}}
var SND={start:[[392,.35],[392,.35],[523,.7]],level:[[523,.2,"square"],[659,.2,"square"],[784,.2,"square"],[1047,.6,"square"]],end:[[392,.3,"triangle"],[330,.3,"triangle"],[262,.8,"triangle"]]};
function banner(t,s){var b=$("ban");b.innerHTML="";var d=document.createElement("div");d.innerHTML=esc(t)+(s?"<small>"+esc(s)+"</small>":"");b.appendChild(d)}
// confetti
var cv=$("cf"),cx=cv.getContext("2d"),P=[];function rs(){cv.width=innerWidth;cv.height=innerHeight}rs();onresize=rs;
function burst(n){var r=card.getBoundingClientRect(),X=r.left+r.width/2,Y=r.top+60,col=["#e0121b","#ffc83a","#ffffff","#53fc18","#ffe48a"];for(var i=0;i<n;i++){var a=Math.random()*Math.PI*2,v=4+Math.random()*9;P.push({x:X,y:Y,vx:Math.cos(a)*v,vy:Math.sin(a)*v-5,r:3+Math.random()*5,c:col[i%5],l:1,w:Math.random()*6})}}
(function loop(){cx.clearRect(0,0,cv.width,cv.height);P=P.filter(function(p){return p.l>0});P.forEach(function(p){p.x+=p.vx;p.y+=p.vy;p.vy+=.28;p.vx*=.99;p.l-=.011;p.w+=.25;cx.globalAlpha=Math.max(0,p.l);cx.fillStyle=p.c;cx.save();cx.translate(p.x,p.y);cx.rotate(p.w);cx.fillRect(-p.r,-p.r/2,p.r*2,p.r);cx.restore()});requestAnimationFrame(loop)})();
function fmtT(ms){ms=Math.max(0,ms);var s=Math.ceil(ms/1000);return Math.floor(s/60)+":"+("0"+s%60).slice(-2)}
function what(l){return l.k==="sub"?"gifted "+l.a+" sub"+(l.a>1?"s":""):l.k==="resub"?"subscribed":"sent "+l.a.toLocaleString()+" KICKs"}
function events(st){var e=st.ev||[];if(lastSeq===null){lastSeq=st.seq||0;return}e.forEach(function(x){if(x.seq<=lastSeq)return;
 if(x.type==="start"){banner("HYPE TRAIN!","STARTED BY "+String(x.name).toUpperCase());tone(SND.start);burst(60)}
 else if(x.type==="level"){banner("LEVEL "+x.level+"!","THANKS "+String(x.name).toUpperCase());tone(SND.level);burst(140);var l=$("lvl");l.classList.remove("pop");void l.offsetWidth;l.classList.add("pop")}
 else if(x.type==="end"){tone(SND.end)}});lastSeq=st.seq||lastSeq}
function render(st,now){
 events(st);
 var live=st.on,showRec=!live&&st.ended&&(now-st.ended.at)<CFG.endShowSec*1000;
 card.classList.toggle("in",live||showRec);
 $("live").style.display=live||!showRec?"block":"none";$("rec").style.display=showRec&&!live?"block":"none";
 if(live){
  $("lvl").textContent="LEVEL "+st.level;var left=st.end-now;$("time").textContent=fmtT(left);$("time").classList.toggle("low",left<30000);
  $("fill").style.width=Math.min(100,st.pts/st.goal*100)+"%";$("ptxt").textContent=st.pts.toLocaleString()+" / "+st.goal.toLocaleString();
  var key=(st.last||[]).map(function(l){return l.t}).join(",");if(key!==tickKey){tickKey=key;$("tick").innerHTML=(st.last||[]).slice(0,3).map(function(l){return"<div><b>"+esc(l.n)+"</b> "+what(l)+" <i>+"+l.p.toLocaleString()+"</i></div>"}).join("")}
  var top=st.top||(function(){var w=st.who||{};return Object.keys(w).map(function(k){return{n:k,p:w[k].p}}).sort(function(a,b){return b.p-a.p}).slice(0,3)})();
  $("top").innerHTML=top.map(function(t,i){return"<div><u>"+(i+1)+"</u><span>"+esc(t.n)+"</span><em>"+t.p.toLocaleString()+"</em></div>"}).join("")
 }else if(showRec){var e=st.ended;$("rlvl").textContent="REACHED LEVEL "+e.level;$("rsum").textContent=e.subs+" gifted sub"+(e.subs===1?"":"s")+"  •  "+e.kicks.toLocaleString()+" KICKs  •  "+Math.floor(e.secs/60)+" min";
  $("rtop").innerHTML=(e.top||[]).slice(0,3).map(function(t,i){return"<div>"+(i+1)+".  "+esc(t.n)+"  "+t.p.toLocaleString()+"</div>"}).join("")}
}
if(DEMO){ // fake train for previews: runs by itself, no server needed
 var D=null,t0=Date.now(),F=Number(Q.get("fast"))||1,script=[[1,"sub","Ouri_Fan",1],[6,"kicks","BigKicker",400],[10,"sub","GiftKing",5],[16,"sub","Luna",3],[20,"kicks","xXShadowXx",900],[24,"resub","Nate",1],[28,"sub","GiftKing",10],[34,"kicks","BigKicker",2500],[38,"sub","Luna",5],[46,"sub","OLC_Mike",5]],si=0;
 setInterval(function(){var n=(Date.now()-t0)/1000*F,fake=t0+n*1000;while(si<script.length&&script[si][0]<=n){var s=script[si++];D=hypeCore(D,{kind:s[1],name:s[2],amt:s[3]},fake,CFG)}D=hypeCore(D||{},null,fake,CFG);render(D,fake)},250);
}else{
 function poll(){fetch("/api/hype?state=1",{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){if(!j||!j.ok)return;off=j.now-Date.now();S=j.st;CFG.endShowSec=j.cfg.endShowSec;render(S,Date.now()+off)}).catch(function(){})}
 setInterval(poll,1000);poll();setInterval(function(){if(S)render(S,Date.now()+off)},250);
}
</script></body></html>`;
