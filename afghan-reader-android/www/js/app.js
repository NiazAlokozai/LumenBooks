"use strict";
/* Afghan Reader — premium dark library frontend.
   Developer: Niaz Ur Rehman Alokozai.
   Dark by default; light is an option in Settings. No lamp, no mascot. */
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let token=localStorage.getItem("lumen_token")||sessionStorage.getItem("lumen_token")||"", me="", books=[], shelves=[], dash=null, settings={};
let view="dashboard", filter={status:"",shelf:"",format:"",genre:"",author:"",sort:"added",mode:"grid",q:""};
let navSeq=0, readerState=null, timerInt=null;
/* Appearance: dark default for everyone; only an explicit saved "light" stays light. */
let theme=localStorage.getItem("lumen_theme")==="light"?"light":"dark";
function applyTheme(){document.documentElement.dataset.theme=theme;localStorage.setItem("lumen_theme",theme)}
function setTheme(t){theme=t==="light"?"light":"dark";applyTheme();render()}
applyTheme();
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove("show"),3400)}
async function api(path,opts={}){
  const ctrl=opts.timeoutMs?new AbortController():null;
  const timer=ctrl?setTimeout(()=>ctrl.abort(),opts.timeoutMs):null;
  let r;
  try{
    r=await fetch(path,{method:opts.method||"GET",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},
      body:opts.body?JSON.stringify(opts.body):undefined,signal:ctrl?ctrl.signal:undefined});
  }catch(e){
    if(e&&e.name==="AbortError")throw new Error("took too long (stuck or very large)");
    throw e;
  }finally{if(timer)clearTimeout(timer)}
  const d=await r.json().catch(()=>({}));
  if(!r.ok){const e=new Error(d.error||"Something went wrong");e.status=r.status;throw e}
  return d;
}
async function apiBlob(path){
  const r=await fetch(path,{headers:{Authorization:"Bearer "+token}});
  if(!r.ok){const d=await r.json().catch(()=>({}));throw new Error(d.error||"Could not open file")}
  return r.blob();
}
function downloadBlob(blob,name){const a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),4000)}
/* Human file size: small backups show KB, never a misleading "0.00 MB". */
function fmtSize(bytes){
  const n=Number(bytes)||0;
  if(n<1024)return n+" B";
  if(n<1024*1024)return (n/1024).toFixed(n<10240?1:0)+" KB";
  if(n<1024*1024*1024)return (n/1048576).toFixed(2)+" MB";
  return (n/1073741824).toFixed(2)+" GB";
}
/* ---------- icons (inline SVG, offline) ---------- */
const ICON_PATHS={
  search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  home:'<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v10h12V10"/>',
  books:'<path d="M5 4v16M9 4v16M5 4h4M5 20h4"/><path d="m13.5 5 4.6 14.6M17 4.2l4.4 14"/>',
  authors:'<circle cx="9" cy="8" r="3.4"/><path d="M3.5 20c.7-3.4 2.9-5 5.5-5s4.8 1.6 5.5 5"/><path d="M16 5.4a3.4 3.4 0 0 1 0 5.9M17.8 15.4c1.7.7 2.7 2.2 3.1 4.6"/>',
  notebook:'<path d="M6 3h13v18H6z"/><path d="M6 3v18M10 8h6M10 12h6"/>',
  shelf:'<path d="M4 20h16"/><path d="M6 20V9M10 20V9M6 9h4"/><path d="m14.5 20 3-10 3.4 1-3 9"/>',
  reading:'<path d="M12 6c-2-1.6-4.6-2-8-2v14c3.4 0 6 .4 8 2 2-1.6 4.6-2 8-2V4c-3.4 0-6 .4-8 2z"/><path d="M12 6v14"/>',
  want:'<path d="M7 4h10v16l-5-3.6L7 20z"/>',
  finished:'<circle cx="12" cy="12" r="8.6"/><path d="m8.4 12.4 2.5 2.5 4.7-5.2"/>',
  heart:'<path d="M12 20.3C6.4 16.6 3.6 13.4 3.6 9.9A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8.4 2.9c0 3.5-2.8 6.7-8.4 10.4z"/>',
  settings:'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
  grid:'<rect x="4" y="4" width="7" height="7" rx="1.4"/><rect x="13" y="4" width="7" height="7" rx="1.4"/><rect x="4" y="13" width="7" height="7" rx="1.4"/><rect x="13" y="13" width="7" height="7" rx="1.4"/>',
  list:'<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.6" cy="6" r="1.1"/><circle cx="4.6" cy="12" r="1.1"/><circle cx="4.6" cy="18" r="1.1"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  upload:'<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 20h16"/>',
  folder:'<path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.4h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  tools:'<path d="M14.5 6.5a4 4 0 0 1 5.3-3.7l-2.9 2.9 1 2.4 2.4 1a4 4 0 0 1-5.2 4.4L7 21.5a2.1 2.1 0 0 1-3-3l8-8a4 4 0 0 1 2.5-4z"/>',
  stats:'<path d="M5 20V11M12 20V4M19 20v-7"/>',
  backup:'<path d="M12 4v11M7.5 11 12 15.5 16.5 11"/><path d="M4 20h16"/>',
  signout:'<path d="M14 4h-7v16h7"/><path d="m11 12 8.5 0M16.5 8l4 4-4 4"/>',
  recent:'<circle cx="12" cy="12" r="8.6"/><path d="M12 7.5V12l3.2 2"/>',
};
const ic=n=>`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[n]||""}</svg>`;
/* ---------- generated covers: rich artwork, typeset like a real book ---------- */
const PALETTES=[
  ["#6d3b16","#2a1405"],["#173f3a","#071c19"],["#4a1f3d","#1d0a18"],["#1e3a5f","#0a1626"],
  ["#5f1f1f","#260a0a"],["#3d4a1a","#161c07"],["#54401c","#211605"],["#26355e","#0d1428"],
  ["#6b2d4f","#2a0f1e"],["#14532d","#06210f"],["#7c4a12","#331c04"],["#3b2a63","#150e2c"],
  ["#0f4c5c","#052029"],["#713f12","#2c1804"],["#581c36","#220a14"],["#274156","#0e1a26"]];
const GENRE_PAT={fiction:3,philosophy:1,psychology:4,business:5,science:4,history:6,
  "computer science":7,"english learning":0,"personal development":3,poetry:1,religion:0};
function hashStr(s){let h=0;for(const c of String(s||""))h=(h*31+c.charCodeAt(0))>>>0;return h}
function coverHtml(b){
  const h=hashStr((b.title||"")+"|"+(b.author||""));
  const [c1,c2]=PALETTES[h%PALETTES.length];
  const pat=GENRE_PAT[String(b.genre||"").toLowerCase()]??(h%8);
  const initial=(String(b.title||"L").replace(/^the\s+/i,"").trim()[0]||"L").toUpperCase();
  const author=esc(b.author||"Unknown author");
  const pub=esc(b.publisher||b.genre||"Afghan Reader");
  if(b.cover_name){
    return `<div class="cover real-cover" style="--c1:${c1};--c2:${c2}">
      <img class="real" loading="lazy" decoding="async" data-cover-id="${b.id}" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="${esc(b.title)}">
      <div class="spine"></div></div>`;
  }
  return `<div class="cover pat-${pat}" style="--c1:${c1};--c2:${c2}">
    <div class="art"></div><div class="frame"></div>
    <div class="c-author">${author}</div>
    <div class="c-orn"><div class="glyph">${esc(initial)}</div><div class="dia">◆◆◆</div></div>
    <div class="band"><div class="rule"></div><div class="ct">${esc(b.title)}</div>
    <div class="ca">${author}</div><div class="pub">${pub}</div></div>
    <div class="spine"></div></div>`;
}
function statusLabel(s){return {want:"Want to Read",reading:"Currently Reading",completed:"Finished"}[s]||s}
function bookCard(b,opts={}){
  const prog=Math.round(b.progress||0);
  const pill=b.status==="reading"?`<span class="status-pill reading">Reading</span>`
    :b.status==="completed"?`<span class="status-pill finished">Finished ✓</span>`:"";
  return `<article class="book-card ${typeof selectedBooks!=="undefined"&&selectedBooks.has(b.id)?"picked":""}" style="animation-delay:${Math.min(opts.i||0,12)*35}ms" onclick="bookCardClick(${b.id})">
    <div class="cover-wrap">${coverHtml(b)}
      ${typeof selectMode!=="undefined"&&selectMode?`<span class="sel-check ${selectedBooks.has(b.id)?"on":""}">${selectedBooks.has(b.id)?"✓":""}</span>`:""}
      <span class="fmt-chip">${esc(b.format.toUpperCase())}</span>
      <button class="dots-btn" title="Book menu" aria-label="Book menu"
        onclick="openBookMenu(event,${b.id})">⋯</button>
      <button class="fav-btn ${b.favorite?"on":""}" title="Favorite"
        onclick="event.stopPropagation();toggleFav(${b.id})">${b.favorite?"♥":"♡"}</button>
      ${pill}
      ${prog>0?`<div class="cover-progress"><i style="width:${prog}%"></i></div>`:""}
      ${opts.continue?`<button class="btn small continue-btn"
        onclick="event.stopPropagation();openReader(${b.id})">Continue Reading</button>`:""}
    </div>
    <div class="book-under"><div class="t">${esc(b.title)}</div>
      <div class="a">${esc(b.author||"Unknown author")}</div>
      <div class="s"><span>${esc(statusLabel(b.status))}</span>${prog>0?` · <b>${prog}%</b>`:""}${b.rating?` · ${"★".repeat(b.rating)}`:""}</div>
    </div></article>`;
}
/* ---------- book completion celebration 🎉 ---------- */
const celebratedBooks=new Set();
function confettiBurst(){
  if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  const cv=document.createElement("canvas");cv.id="confettiCanvas";
  cv.width=innerWidth;cv.height=innerHeight;document.body.appendChild(cv);
  const ctx=cv.getContext("2d");
  const colors=["#f2b04e","#2dd4bf","#f472b6","#a78bfa","#ffffff","#34d399"];
  const parts=[];
  for(let burst=0;burst<3;burst++){
    const cx=innerWidth*(0.25+burst*0.25),cy=innerHeight*0.32;
    for(let i=0;i<70;i++){
      const a=Math.random()*Math.PI*2,sp=3+Math.random()*8;
      parts.push({x:cx,y:cy,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp-3,
        s:4+Math.random()*6,c:colors[i%colors.length],r:Math.random()*Math.PI,
        vr:(Math.random()-0.5)*0.3,life:110+Math.random()*50,delay:burst*16});
    }
  }
  let frame=0;
  (function tick(){
    ctx.clearRect(0,0,cv.width,cv.height);frame++;
    let alive=false;
    for(const p of parts){
      if(frame<p.delay){alive=true;continue}
      if(p.life--<=0)continue;alive=true;
      p.x+=p.vx;p.y+=p.vy;p.vy+=0.16;p.vx*=0.99;p.r+=p.vr;
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.r);
      ctx.globalAlpha=Math.min(1,p.life/40);ctx.fillStyle=p.c;
      ctx.fillRect(-p.s/2,-p.s/2,p.s,p.s*0.62);ctx.restore();
    }
    if(alive)requestAnimationFrame(tick);else cv.remove();
  })();
  setTimeout(()=>cv.remove(),6000);
}
function celebrateBook(book,extraCount){
  if(!book)return;
  confettiBurst();
  const d=dash||{};
  const finished=(books||[]).filter(b=>b.status==="completed").length;
  const mins=d.minutes_total?Math.round(d.minutes_total):0;
  modal(`<div class="celebrate">
    <div class="celebrate-emoji">🎉🏆🎉</div>
    <h2 style="margin:6px 0 2px">Congratulations!</h2>
    <p class="celebrate-ps" dir="rtl">مبارک شه! تاسو یو بل کتاب بشپړ کړ. پوهه مو زیاته شوه، همداسې مخکې لاړ شئ!</p>
    <p class="muted" style="margin:4px 0 16px">You finished a book. Knowledge grows page by page — keep going, Afghanistan is proud of you. 🇦🇫</p>
    <div class="celebrate-book">
      <div class="cover-wrap celebrate-cover">${coverHtml(book)}</div>
      <div style="text-align:start">
        <b class="serif" style="font-size:21px">${esc(book.title)}</b>
        <div class="muted">${esc(book.author||"Unknown author")}</div>
        <div class="celebrate-stats">
          <span>📖 ${book.pages||"?"} pages</span>
          ${mins?`<span>⏱ ${mins} min total reading</span>`:""}
          <span>🔥 ${d.streak||0} day streak</span>
          <span>🏆 ${finished} book${finished===1?"":"s"} finished</span>
          ${extraCount?`<span>🎉 +${extraCount} more finished</span>`:""}
        </div>
      </div>
    </div>
    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:20px">
      <button class="btn" onclick="shareAchievement(${book.id})">↗ Share achievement</button>
      <button class="btn ghost" onclick="closeModal();go('library')">Choose next book</button>
      <button class="btn ghost" onclick="closeModal()">Close</button>
    </div>
  </div>`);
  if(typeof applyLanguage==="function")applyLanguage();
}
async function shareAchievement(id){
  const b=books.find(x=>x.id===id);if(!b)return;
  const text=`🎉 I finished reading "${b.title}"${b.author?" by "+b.author:""} in Afghan Reader! `+
    `مبارک شه! 150,000 words offline, free for Afghanistan. `+
    `https://github.com/NiazAlokozai/LumenBooks/releases`;
  try{
    if(navigator.share){await navigator.share({title:"Afghan Reader achievement",text});return}
    throw new Error("no share");
  }catch(e){
    try{await navigator.clipboard.writeText(text);toast("Achievement copied — paste it anywhere to share ✓")}
    catch(e2){downloadBlob(new Blob([text],{type:"text/plain"}),"afghan-reader-achievement.txt");
      toast("Achievement saved as a text file")}
  }
}
function maybeCelebrate(id,wasCompleted){
  if(wasCompleted||celebratedBooks.has(id))return;
  celebratedBooks.add(id);
  const b=books.find(x=>x.id===id);
  if(b)setTimeout(()=>celebrateBook(b),350);
}
/* ---------- Quote of the Day ✨ ---------- */
function quoteHtml(d){
  const q=d&&d.quote;if(!q||!q.text)return "";
  return `<div class="quote-card">
    <div class="quote-label">✨ Quote of the Day</div>
    <blockquote>“${esc(q.text)}”</blockquote>
    <div class="muted small">— ${esc(q.title||"")}${q.author?" · "+esc(q.author):""}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <button class="btn ghost small" onclick="saveQuote()">📓 Save to Notebook</button>
      <button class="btn ghost small" onclick="shareQuoteCard()">↗ Share quote card</button>
    </div></div>`;
}
async function saveQuote(){
  const q=dash&&dash.quote;if(!q)return;
  try{await api("/api/notes/vocabulary",{method:"POST",
    body:{quote:q.text,text:`Quote of the Day — ${q.title||""}${q.author?" · "+q.author:""}`}});
    toast("Quote saved to Notebook 📓");await loadAll();render()}
  catch(e){toast(e.message)}
}
async function shareQuoteCard(){
  const q=dash&&dash.quote;if(!q)return;
  const cv=document.createElement("canvas");cv.width=1200;cv.height=630;
  const x=cv.getContext("2d");
  const g=x.createLinearGradient(0,0,0,630);g.addColorStop(0,"#1d1712");g.addColorStop(1,"#2b1f10");
  x.fillStyle=g;x.fillRect(0,0,1200,630);
  x.strokeStyle="#f2b04e";x.lineWidth=3;x.strokeRect(28,28,1144,574);
  x.fillStyle="#f2b04e";x.font="700 34px Georgia,serif";
  x.fillText("✨ Quote of the Day",64,92);
  x.fillStyle="#f3e7cf";x.font="italic 44px Georgia,serif";
  const words=("“"+q.text+"”").split(" ");let line="",y=180;
  for(const w of words){if(x.measureText(line+" "+w).width>1060){x.fillText(line,64,y);y+=58;line=w}
    else line=line?line+" "+w:w}
  if(line)x.fillText(line,64,y);
  x.fillStyle="#d8c49c";x.font="30px Georgia,serif";
  x.fillText("— "+(q.title||"")+(q.author?" · "+q.author:""),64,Math.min(y+80,500));
  x.fillStyle="#f2b04e";x.font="700 28px sans-serif";
  x.fillText("AFGHAN READER · 150,000 words offline · Free for Afghanistan",64,566);
  const blob=await new Promise(r=>cv.toBlob(r,"image/png"));
  const file=new File([blob],"afghan-reader-quote.png",{type:"image/png"});
  try{
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      await navigator.share({files:[file],title:"Quote of the Day — Afghan Reader"});return}
    throw new Error("no file share");
  }catch(e){downloadBlob(blob,"afghan-reader-quote.png");toast("Quote card saved as image ✓")}
}

/* ---------- Listen: text-to-speech with speed, voice, sleep timer 🎧 ---------- */
let tts={sentences:[],idx:0,playing:false,rate:1,voiceURI:"",sleepMin:0,sleepUntil:0,chapter:-1};
try{const p=JSON.parse(localStorage.getItem("afghan_tts")||"{}");
  tts.rate=p.rate||1;tts.voiceURI=p.voiceURI||"";tts.sleepMin=p.sleepMin||0}catch(e){}
function ttsSavePrefs(){localStorage.setItem("afghan_tts",
  JSON.stringify({rate:tts.rate,voiceURI:tts.voiceURI,sleepMin:tts.sleepMin}))}
function ttsVoices(){
  if(!window.speechSynthesis)return [];
  const vs=speechSynthesis.getVoices();
  return vs.filter(v=>/^en/i.test(v.lang)).concat(vs.filter(v=>!/^en/i.test(v.lang)));
}
function ttsPanelHtml(){
  const vs=ttsVoices();
  return `<div class="tts-bar" id="ttsBar">
    <button class="btn small" id="ttsPlayBtn" onclick="ttsToggle()">${tts.playing?"⏸ Pause":"▶ Listen"}</button>
    <button class="btn ghost small" onclick="ttsStep(-1)" title="Previous sentence">⏮</button>
    <button class="btn ghost small" onclick="ttsStep(1)" title="Next sentence">⏭</button>
    <button class="btn ghost small" onclick="ttsStop()">⏹ Stop</button>
    <label class="small muted">Speed
      <select onchange="tts.rate=parseFloat(this.value);ttsSavePrefs();if(tts.playing)ttsSpeakCurrent()">
      ${[0.7,0.85,1,1.15,1.3,1.5,1.75,2].map(r=>`<option value="${r}" ${tts.rate===r?"selected":""}>${r}×</option>`).join("")}
      </select></label>
    <label class="small muted">Voice
      <select onchange="tts.voiceURI=this.value;ttsSavePrefs();if(tts.playing)ttsSpeakCurrent()" style="max-width:190px">
      <option value="">Device default voice</option>
      ${vs.map(v=>`<option value="${esc(v.voiceURI)}" ${tts.voiceURI===v.voiceURI?"selected":""}>${esc(v.name)} (${esc(v.lang)})</option>`).join("")}
      </select></label>
    <label class="small muted">Sleep
      <select onchange="tts.sleepMin=parseInt(this.value);ttsSavePrefs();ttsArmSleep()">
      ${[[0,"Off"],[5,"5 min"],[10,"10 min"],[15,"15 min"],[30,"30 min"],[45,"45 min"],[60,"60 min"]]
        .map(([v,l])=>`<option value="${v}" ${tts.sleepMin===v?"selected":""}>${l}</option>`).join("")}
      </select></label>
    <span class="small muted" id="ttsStatus">${tts.sentences.length?`Sentence ${tts.idx+1} / ${tts.sentences.length}`:"Press Listen — the chapter is read aloud."}</span>
    <div class="tts-current" id="ttsCurrent"></div>
  </div>`;
}
function ttsChapterSentences(){
  const r=readerState;if(!r||r.content.kind!=="chapters")return [];
  const ch=r.content.chapters[Math.min(r.chapter,r.content.chapters.length-1)];
  const tmp=document.createElement("div");tmp.innerHTML=ch.html||"";
  const text=(tmp.textContent||"").replace(/\s+/g," ").trim();
  return text.split(/(?<=[.!?])\s+/).map(x=>x.trim()).filter(x=>x.length>1);
}
function ttsArmSleep(){
  tts.sleepUntil=tts.sleepMin?Date.now()+tts.sleepMin*60000:0;
  if(tts.sleepMin)toast(`Sleep timer: listening stops in ${tts.sleepMin} minutes 🌙`);
}
function ttsToggle(){
  if(!window.speechSynthesis){toast("No voice on this device. Install an English voice in device Settings → Text-to-speech.");return}
  if(tts.playing){speechSynthesis.pause();tts.playing=false;ttsRefresh();return}
  if(speechSynthesis.paused&&tts.sentences.length){speechSynthesis.resume();tts.playing=true;ttsRefresh();return}
  const r=readerState;
  if(!tts.sentences.length||tts.chapter!==r.chapter){
    tts.sentences=ttsChapterSentences();tts.idx=0;tts.chapter=r.chapter}
  if(!tts.sentences.length){toast("No readable text in this chapter.");return}
  if(tts.sleepMin&&!tts.sleepUntil)ttsArmSleep();
  tts.playing=true;ttsSpeakCurrent();
}
function ttsSpeakCurrent(){
  if(!tts.playing)return;
  if(tts.sleepUntil&&Date.now()>tts.sleepUntil){
    ttsStop();toast("Sleep timer finished. Good night 🌙");return}
  if(tts.idx>=tts.sentences.length){
    const r=readerState;
    if(r&&r.chapter<r.content.chapters.length-1){
      gotoChapter(r.chapter+1);
      setTimeout(()=>{tts.sentences=ttsChapterSentences();tts.idx=0;tts.chapter=readerState.chapter;
        if(tts.playing)ttsSpeakCurrent()},600);
    }else{ttsStop();toast("End of book 🎉")}
    return}
  speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(tts.sentences[tts.idx]);
  u.lang="en-US";u.rate=tts.rate;
  const v=ttsVoices().find(x=>x.voiceURI===tts.voiceURI)||ttsVoices()[0];
  if(v)u.voice=v;
  u.onend=()=>{if(tts.playing){tts.idx++;ttsSpeakCurrent()}};
  u.onerror=()=>{if(tts.playing){tts.idx++;ttsSpeakCurrent()}};
  speechSynthesis.speak(u);
  ttsHighlight();ttsRefresh();ttsMediaSession();
}
function ttsStep(d){
  if(!tts.sentences.length){tts.sentences=ttsChapterSentences();tts.chapter=readerState.chapter}
  tts.idx=Math.max(0,Math.min(tts.sentences.length-1,tts.idx+d));
  if(tts.playing)ttsSpeakCurrent();else{ttsHighlight();ttsRefresh()}
}
function ttsStop(){
  tts.playing=false;tts.sleepUntil=0;
  if(window.speechSynthesis)speechSynthesis.cancel();
  document.querySelectorAll("mark.tts-hl").forEach(m=>m.replaceWith(document.createTextNode(m.textContent)));
  ttsRefresh();
}
function ttsRefresh(){
  const b=document.getElementById("ttsPlayBtn");
  if(b)b.textContent=tts.playing?"⏸ Pause":"▶ Listen";
  const st=document.getElementById("ttsStatus");
  if(st&&tts.sentences.length)st.textContent=`Sentence ${Math.min(tts.idx+1,tts.sentences.length)} / ${tts.sentences.length}`;
  const cur=document.getElementById("ttsCurrent");
  if(cur)cur.textContent=tts.sentences[tts.idx]||"";
}
function ttsHighlight(){
  document.querySelectorAll("mark.tts-hl").forEach(m=>m.replaceWith(document.createTextNode(m.textContent)));
  const sent=(tts.sentences[tts.idx]||"").slice(0,90);
  const page=document.getElementById("pageText");if(!page||sent.length<12)return;
  const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT);
  let node;
  while(node=walker.nextNode()){
    const i=node.textContent.replace(/\s+/g," ").indexOf(sent.slice(0,50));
    if(i>=0){
      try{const range=document.createRange();
        range.setStart(node,i);range.setEnd(node,Math.min(node.length,i+sent.length));
        const mark=document.createElement("mark");mark.className="tts-hl";
        range.surroundContents(mark);
        mark.scrollIntoView({block:"center",behavior:"smooth"});
      }catch(e){}
      return}
  }
}
function ttsMediaSession(){
  try{
    if(!("mediaSession" in navigator))return;
    const b=readerState&&readerState.book;
    navigator.mediaSession.metadata=new MediaMetadata({
      title:b?b.title:"Afghan Reader",artist:b?(b.author||"Afghan Reader"):"Afghan Reader",
      album:"Afghan Reader — Listen"});
    navigator.mediaSession.setActionHandler("play",()=>ttsToggle());
    navigator.mediaSession.setActionHandler("pause",()=>ttsToggle());
    navigator.mediaSession.setActionHandler("stop",()=>ttsStop());
    navigator.mediaSession.setActionHandler("nexttrack",()=>ttsStep(1));
    navigator.mediaSession.setActionHandler("previoustrack",()=>ttsStep(-1));
  }catch(e){}
}
if(window.speechSynthesis&&speechSynthesis.onvoiceschanged!==undefined)
  speechSynthesis.onvoiceschanged=()=>{if(document.getElementById("ttsBar"))renderReader()};

/* ---------- Audiobooks 🎧 ---------- */
const AUDIO_FORMATS=["mp3","m4a","m4b","ogg","wav"];
let audioSleepUntil=0,audioSaveInt=null;
function fmtTime(sec){
  if(!isFinite(sec)||sec<0)sec=0;
  const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=Math.floor(sec%60);
  return (h?h+":":"")+String(m).padStart(h?2:1,"0")+":"+String(s).padStart(2,"0");
}
function audioPlayerHtml(b){
  const marks=(readerState.notes||[]).filter(n=>n.kind==="bookmark");
  return `<div class="audio-wrap">
    <div class="cover-wrap audio-cover">${coverHtml(b)}</div>
    <h2 class="serif" style="margin:16px 0 2px">${esc(b.title)}</h2>
    <div class="muted">${esc(b.author||"Unknown author")} · 🎧 Audiobook · ${esc((b.format||"").toUpperCase())}</div>
    <audio id="audioEl" controls preload="auto" playsinline style="width:min(640px,92vw);margin:22px auto 6px;display:block"></audio>
    <div class="audio-times"><span id="audioNow">0:00</span>
      <input type="range" id="audioSeek" min="0" max="1000" value="0" style="flex:1"
        oninput="audioSeekTo(this.value)">
      <span id="audioDur">--:--</span></div>
    <div class="audio-controls">
      <button class="btn ghost small" onclick="audioSkip(-30)">⏪ 30s</button>
      <button class="btn small" id="audioPlayBtn" onclick="audioToggle()">▶ Play</button>
      <button class="btn ghost small" onclick="audioSkip(30)">30s ⏩</button>
      <label class="small muted">Speed
        <select id="audioSpeed" onchange="audioSetSpeed(this.value)">
        ${[0.75,1,1.25,1.5,1.75,2].map(r=>`<option value="${r}">${r}×</option>`).join("")}
        </select></label>
      <label class="small muted">Sleep
        <select onchange="audioSetSleep(this.value)">
        ${[[0,"Off"],[5,"5 min"],[10,"10 min"],[15,"15 min"],[30,"30 min"],[45,"45 min"],[60,"60 min"]]
          .map(([v,l])=>`<option value="${v}">${l}</option>`).join("")}
        </select></label>
      <button class="btn ghost small" onclick="audioBookmark()">🔖 Bookmark here</button>
    </div>
    <p class="muted small" id="audioStatus">Loading audio… position is remembered automatically.</p>
    ${marks.length?`<div class="audio-marks"><h3>Bookmarks</h3>
      ${marks.map(n=>`<button class="btn ghost small" onclick="audioGoto(${n.page||0})">🔖 ${fmtTime(n.page||0)}</button>`).join(" ")}
      </div>`:""}
  </div>`;
}
const AUDIO_MIME={mp3:"audio/mpeg",m4a:"audio/mp4",m4b:"audio/mp4",ogg:"audio/ogg",wav:"audio/wav",aac:"audio/aac",flac:"audio/flac",amr:"audio/amr",webm:"audio/webm",wma:"audio/x-ms-wma"};
async function setupAudio(){
  const r=readerState,b=r.book,el=document.getElementById("audioEl");
  if(!el)return;
  try{
    if(window.__afghanAndroid){
      /* Phone: file lives in IndexedDB. Give the blob the real audio type —
         application/octet-stream makes Android WebView refuse to play. */
      const blob=await apiBlob(`/api/books/${b.id}/file`);
      const mime=(r.content&&r.content.mime)||AUDIO_MIME[(r.content&&r.content.format)||b.format]||blob.type||"audio/mpeg";
      el.src=URL.createObjectURL(blob.type===mime?blob:new Blob([blob],{type:mime}));
    }else{
      /* Computer: stream straight from the local server with Range support,
         so a long audiobook starts at once and seeking works. Downloading
         the whole file as a blob first made Play appear to do nothing. */
      el.src=`/api/books/${b.id}/file?token=${encodeURIComponent(token)}`;
    }
  }catch(e){toast("Audio file could not be loaded: "+e.message);return}
  let audioRetried=0;
  el.addEventListener("error",async()=>{
    if(audioRetried===0){audioRetried=1;
      try{const blob=await apiBlob(`/api/books/${b.id}/file`);
        const mime=(r.content&&r.content.mime)||AUDIO_MIME[(r.content&&r.content.format)||b.format]||"audio/mpeg";
        el.src=URL.createObjectURL(new Blob([blob],{type:mime}));el.load();
        const p=el.play();if(p&&p.catch)p.catch(()=>{});return}catch(e){}}
    if(audioRetried===1&&!window.__afghanAndroid){audioRetried=2;
      /* Weird MP3 variant the codec rejects: server re-encodes to plain MP3 */
      el.src=`/api/books/${b.id}/file?transcode=1&token=${encodeURIComponent(token)}`;el.load();
      const p=el.play();if(p&&p.catch)p.catch(()=>{});return}
    const st=document.getElementById("audioStatus");
    const det=(r.content&&r.content.detected)||(b.format||"").toUpperCase();
    const msg=`This audio could not be played (detected format: ${det||"unknown"}). It may be damaged or in a codec this device cannot decode — MP3 and M4A work best.`;
    if(st)st.textContent=msg;toast(msg)});
  const savedSpeed=parseFloat(localStorage.getItem("afghan_audio_speed")||"1");
  el.playbackRate=savedSpeed;
  const sel=document.getElementById("audioSpeed");if(sel)sel.value=String(savedSpeed);
  setTimeout(()=>{if(el.isConnected&&!el.duration&&el.readyState<1)el.dispatchEvent(new Event("error"))},8000);
  el.addEventListener("loadedmetadata",()=>{
    const pos=b.position&&b.position.audioTime;
    if(pos&&pos<el.duration-5)el.currentTime=pos;
    const d=document.getElementById("audioDur");if(d)d.textContent=fmtTime(el.duration);
    const st=document.getElementById("audioStatus");
    if(st)st.textContent=pos?`Resumed at ${fmtTime(pos)} — position is remembered automatically.`
      :"Position is remembered automatically. Sleep timer and speed are above.";
  });
  el.addEventListener("timeupdate",()=>{
    const now=document.getElementById("audioNow"),seek=document.getElementById("audioSeek");
    if(now)now.textContent=fmtTime(el.currentTime);
    if(seek&&el.duration)seek.value=Math.round(el.currentTime/el.duration*1000);
    if(audioSleepUntil&&Date.now()>audioSleepUntil){
      el.pause();audioSleepUntil=0;toast("Sleep timer finished. Good night 🌙")}
  });
  el.addEventListener("play",()=>{const p=document.getElementById("audioPlayBtn");if(p)p.textContent="⏸ Pause";audioMediaSession()});
  el.addEventListener("pause",()=>{const p=document.getElementById("audioPlayBtn");if(p)p.textContent="▶ Play";audioSavePosition()});
  el.addEventListener("ended",async()=>{
    await audioSavePosition(true);
    const bb=books.find(x=>x.id===b.id);if(bb){bb.status="completed";bb.progress=100;celebrateBook(bb)}
  });
  clearInterval(audioSaveInt);
  audioSaveInt=setInterval(()=>{if(!el.paused)audioSavePosition()},8000);
}
async function audioSavePosition(finished){
  const r=readerState,el=document.getElementById("audioEl");
  if(!r||!el||!el.duration)return;
  const prog=finished?100:Math.round(el.currentTime/el.duration*100);
  const was=(r.book.progress||0)>=100||r.book.status==="completed";
  await api(`/api/books/${r.book.id}/update`,{method:"POST",body:{
    progress:Math.max(r.book.progress||0,prog),
    status:prog>=100?"completed":"reading",
    position:{...(r.book.position||{}),audioTime:Math.floor(el.currentTime)}}}).catch(()=>{});
  r.book.progress=Math.max(r.book.progress||0,prog);
  r.book.position={...(r.book.position||{}),audioTime:Math.floor(el.currentTime)};
  if(prog>=100&&!was)maybeCelebrate(r.book.id,false);
}
function audioToggle(){const el=document.getElementById("audioEl");if(!el)return;
  if(el.paused){const p=el.play();if(p&&p.catch)p.catch(e=>{
    const st=document.getElementById("audioStatus");
    if(st)st.textContent="Tap Play again — audio is still loading…";
    toast("Audio could not start: "+(e&&e.message||e))})}else el.pause()}
function audioSkip(d){const el=document.getElementById("audioEl");if(el)el.currentTime=Math.max(0,el.currentTime+d)}
function audioSeekTo(v){const el=document.getElementById("audioEl");
  if(el&&el.duration)el.currentTime=el.duration*v/1000}
function audioGoto(sec){const el=document.getElementById("audioEl");
  if(el){el.currentTime=sec;const p=el.play();if(p&&p.catch)p.catch(()=>{})}}
function audioSetSpeed(v){const el=document.getElementById("audioEl");
  if(el)el.playbackRate=parseFloat(v);localStorage.setItem("afghan_audio_speed",v)}
function audioSetSleep(min){
  audioSleepUntil=parseInt(min)?Date.now()+parseInt(min)*60000:0;
  if(parseInt(min))toast(`Sleep timer: audio stops in ${min} minutes 🌙`);
}
async function audioBookmark(){
  const r=readerState,el=document.getElementById("audioEl");if(!r||!el)return;
  await api(`/api/books/${r.book.id}/notes`,{method:"POST",
    body:{kind:"bookmark",page:Math.floor(el.currentTime),chapter:0,
      text:"Audio bookmark at "+fmtTime(el.currentTime)}}).catch(e=>toast(e.message));
  r.notes=(await api(`/api/books/${r.book.id}/notes`)).notes;
  toast("Bookmark saved at "+fmtTime(el.currentTime)+" 🔖");renderReader();
}
function audioMediaSession(){
  try{
    if(!("mediaSession" in navigator))return;
    const b=readerState&&readerState.book,el=document.getElementById("audioEl");
    navigator.mediaSession.metadata=new MediaMetadata({
      title:b?b.title:"Audiobook",artist:b?(b.author||"Afghan Reader"):"Afghan Reader",
      album:"Afghan Reader — Audiobooks"});
    navigator.mediaSession.setActionHandler("play",()=>el&&el.play());
    navigator.mediaSession.setActionHandler("pause",()=>el&&el.pause());
    navigator.mediaSession.setActionHandler("seekbackward",()=>audioSkip(-30));
    navigator.mediaSession.setActionHandler("seekforward",()=>audioSkip(30));
  }catch(e){}
}
async function toggleFav(id){const b=books.find(x=>x.id===id);await api(`/api/books/${id}/update`,{method:"POST",body:{favorite:b.favorite?0:1}});await loadBooks();render()}

/* ---------- three-dot book menu (card, list row and detail) ---------- */
function closeBookMenu(){$("#bookMenu")?.remove()}
document.addEventListener("click",e=>{if(!e.target.closest("#bookMenu")&&!e.target.closest(".dots-btn"))closeBookMenu()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeBookMenu()});
function openBookMenu(ev,id){
  ev.stopPropagation();ev.preventDefault();closeBookMenu();
  const b=books.find(x=>x.id===id);if(!b)return;
  const m=document.createElement("div");m.id="bookMenu";m.className="book-menu";m.setAttribute("role","menu");
  const item=(label,fn,cls="")=>`<button class="bm-item ${cls}" onclick="closeBookMenu();${fn}">${label}</button>`;
  m.innerHTML=`<div class="bm-title">${esc(b.title)}</div>`
    +item("📖 Open / Read",`openReader(${id})`)
    +item("ℹ️ Details",`openDetail(${id})`)
    +item("✏️ Edit details",`editBook(${id})`)
    +item("📝 Summary / Great Reader Notes",`openBookSummary(${id})`)
    +item("💬 Ask this book (Offline AI)",`openAskBook(${id})`)
    +item("🃏 Flashcards / ❓ Quiz / 🗓 Reading plan",`openBookAi(${id},'flashcards')`)
    +item(b.favorite?"♥ Remove from Favorites":"♡ Add to Favorites",`toggleFav(${id})`)
    +`<div class="bm-sep"></div><div class="bm-label">Reading status</div>`
    +["want","reading","completed"].map(s=>item((b.status===s?"✓ ":"")+statusLabel(s),`setStatusMenu(${id},'${s}')`)).join("")
    +`<div class="bm-sep"></div>`
    +item("🗂 Add to shelf…",`shelfPicker(${id})`)
    +(typeof shareBook==="function"?item("↗ Share book",`shareBook(${id})`):item("⬇ Download a copy",`downloadBook(${id})`))
    +`<div class="bm-sep"></div>`
    +item("🗑 Remove from library…",`removeBook(${id})`,"danger");
  document.body.appendChild(m);
  const r=ev.currentTarget.getBoundingClientRect();
  const mw=248,mh=m.offsetHeight;
  let x=Math.min(r.right-mw,innerWidth-mw-10); if(x<10)x=10;
  let y=r.bottom+6; if(y+mh>innerHeight-10)y=Math.max(10,r.top-mh-6);
  m.style.left=x+"px";m.style.top=y+"px";applyLanguage();
}
async function setStatusMenu(id,s){
  const was=(books.find(x=>x.id===id)||{}).status==="completed";
  await api(`/api/books/${id}/update`,{method:"POST",body:{status:s,progress:s==="completed"?100:undefined}});
  await loadAll();render();toast(statusLabel(s));
  if(s==="completed")maybeCelebrate(id,was);
}
function shelfPicker(id){
  const b=books.find(x=>x.id===id);if(!b)return;
  modal(`<h3 style="margin-top:0">Add to shelf</h3>
  <p class="muted">${esc(b.title)}</p>
  <div id="sp_shelves_box" style="display:flex;flex-direction:column;gap:8px;margin:14px 0">
  ${shelves.map(s=>`<label class="chip" style="justify-content:flex-start;padding:11px 14px">
    <input type="checkbox" class="sp_shelf" value="${esc(s.name)}" ${b.shelves.includes(s.name)?"checked":""}> ${esc(s.name)}</label>`).join("")||'<p class="muted">No shelves yet.</p>'}
  </div>
  ${newShelfRow("sp")}
  <div style="display:flex;gap:10px"><button class="btn" onclick="saveShelves(${id})">Save</button>
  <button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
}
async function saveShelves(id){
  await api(`/api/books/${id}/update`,{method:"POST",body:{shelves:$$(".sp_shelf:checked").map(x=>x.value)}});
  await loadAll();closeModal();render();toast("Shelves saved");
}
function removeBook(id){
  const b=books.find(x=>x.id===id);if(!b)return;
  modal(`<h3 style="margin-top:0">Remove this book?</h3>
  <p style="line-height:1.65"><b>${esc(b.title)}</b><br>
  <span class="muted">The copy inside Afghan Reader will be removed. Your original file outside the app is not touched.</span></p>
  <div style="display:flex;flex-direction:column;gap:10px;margin-top:18px">
    <button class="btn ghost" style="justify-content:flex-start;padding:13px 16px" onclick="doRemoveBook(${id},true)">
      Remove from library only <span class="muted small">— keep my notes & saved words</span></button>
    <button class="btn danger" style="justify-content:flex-start;padding:13px 16px" onclick="doRemoveBook(${id},false)">
      Delete book, its file and notes</button>
    <button class="btn ghost" onclick="closeModal()">Cancel — keep the book</button>
  </div>`);
}
async function doRemoveBook(id,keepNotes){
  try{
    await api(`/api/books/${id}/delete`,{method:"POST",body:{keep_notes:!!keepNotes}});
    closeModal();closeDetail();await loadAll();render();
    toast(keepNotes?"Removed from library — notes kept":"Book deleted");
  }catch(e){toast(e.message)}
}
/* ---------- auth: minimal premium dark welcome ---------- */
async function boot(){
  const st=await api("/api/status").catch(()=>({setup_done:false}));
  if(!st.setup_done) return renderAuth(true);
  if(!token) return renderAuth(false);
  try{await loadAll();render();processPendingOpenFile()}catch(e){token="";localStorage.removeItem("lumen_token");sessionStorage.removeItem("lumen_token");renderAuth(false)}
}
async function loadBooks(){const d=await api("/api/books");books=d.books;shelves=d.shelves}
async function loadAll(){await loadBooks();const d=await api("/api/dashboard");dash=d.dashboard;settings=d.settings;
  setTimeout(backfillPdfCovers,600);setTimeout(()=>checkUpdates(false),1200)}
/* ---------- update reminder (GitHub Releases; never auto-installs) ---------- */
let updateInfo=null, updateCheckedThisSession=false;
async function checkUpdates(force){
  if(!token)return null;
  if(!force&&updateCheckedThisSession)return updateInfo;
  updateCheckedThisSession=true;
  try{
    updateInfo=await api("/api/update/check"+(force?"?force=1":""));
    if(updateInfo.last_checked)settings.update_last_checked=updateInfo.last_checked;
    renderUpdateBanner();
    return updateInfo;
  }catch(e){return null} /* offline: stay silent */
}
function renderUpdateBanner(){
  const host=$("#updateBanner");if(!host)return;
  const u=updateInfo;
  if(!u||!u.should_show){host.innerHTML="";return}
  host.innerHTML=`<div class="update-banner" role="status">
    <div class="ub-icon">✦</div>
    <div class="ub-text"><b>New version ${esc(u.latest_version)} is available</b>
      <span class="muted">You have version ${esc(u.current_version)}.</span>
      ${u.notes?`<div class="ub-notes">${esc(u.notes)}</div>`:""}</div>
    <div class="ub-actions">
      <button class="btn small" onclick="downloadUpdate()">Download update</button>
      <button class="btn ghost small" onclick="snoozeUpdate()">Remind me later</button>
      <button class="btn ghost small" onclick="skipUpdate()">Skip this version</button>
    </div></div>`;
  applyLanguage();
}
function downloadUpdate(){
  const url=updateInfo&&(updateInfo.download_url||updateInfo.release_url);
  if(url)window.open(url,"_blank"); /* Electron shell opens this in the system browser */
}
async function snoozeUpdate(){
  await api("/api/update/action",{method:"POST",body:{action:"snooze",version:updateInfo?.latest_version}}).catch(()=>{});
  if(updateInfo)updateInfo.should_show=false;renderUpdateBanner();
  toast("We will remind you again in 3 days");
}
async function skipUpdate(){
  await api("/api/update/action",{method:"POST",body:{action:"skip",version:updateInfo?.latest_version}}).catch(()=>{});
  if(updateInfo)updateInfo.should_show=false;renderUpdateBanner();
  toast("This version will not be shown again");
}
async function manualUpdateCheck(){
  const msg=$("#updateMsg");if(msg)msg.textContent="Checking for updates…";
  const u=await checkUpdates(true);
  if(view==="settings")render();
  const m2=$("#updateMsg");if(!m2)return;
  if(!u||u.offline)m2.textContent="Could not check — no internet connection. Try again later.";
  else if(u.update_available)m2.innerHTML=`<b>New version ${esc(u.latest_version)} is available.</b> `+
    `<button class="btn small" onclick="downloadUpdate()">Download update</button>`;
  else m2.textContent=`You are up to date — version ${u.current_version} is the latest.`;
}
/* ---------- real PDF covers: render page 1 with bundled Mozilla pdf.js ----------
   Runs after import and on library load, one book at a time so the library
   never freezes. Existing PDF books without a real cover are backfilled
   automatically — no re-import needed. Failures keep the generated cover. */
let pdfjsLib=null, coverQueueRunning=false;
const coverAttempted=new Set();
async function loadPdfJs(){
  if(pdfjsLib)return pdfjsLib;
  const lib=await import("../vendor/pdfjs/pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc="vendor/pdfjs/pdf.worker.min.mjs";
  pdfjsLib=lib;return lib;
}
function needsCover(b){
  return b.format==="pdf"&&!coverAttempted.has(b.id)&&
    (!b.cover_name&&b.cover_source!=="failed"||b.cover_source==="pdf-image");
}
async function renderPdfCover(b){
  const lib=await loadPdfJs();
  const blob=await apiBlob(`/api/books/${b.id}/file`);
  const data=new Uint8Array(await blob.arrayBuffer());
  const doc=await lib.getDocument({data,useSystemFonts:true}).promise;
  try{
    const page=await doc.getPage(1);
    const base=page.getViewport({scale:1});
    const scale=Math.min(2.2,640/base.width);
    const vp=page.getViewport({scale});
    const canvas=document.createElement("canvas");
    canvas.width=Math.round(vp.width);canvas.height=Math.round(vp.height);
    const ctx=canvas.getContext("2d");
    ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
    await page.render({canvasContext:ctx,viewport:vp}).promise;
    return canvas.toDataURL("image/jpeg",0.88);
  }finally{doc.destroy()}
}
async function backfillPdfCovers(){
  if(coverQueueRunning||!token||importState)return;
  const queue=books.filter(needsCover);
  if(!queue.length)return;
  coverQueueRunning=true;
  let done=0;
  const note=document.createElement("div");note.className="cover-note";
  note.textContent=`Making real covers… 0/${queue.length}`;
  document.body.appendChild(note);
  for(const b of queue){
    coverAttempted.add(b.id);
    try{
      if((b.file_size||0)>60*1024*1024)continue; /* huge PDF: generated cover stays */
      const cover_data=await Promise.race([renderPdfCover(b),
        new Promise((_,rej)=>setTimeout(()=>rej(new Error('cover timeout')),25000))]);
      await api(`/api/books/${b.id}/update`,{method:"POST",body:{cover_data,cover_source:"pdf-page"}});
      done++;
    }catch(e){
      await api(`/api/books/${b.id}/update`,{method:"POST",
        body:{cover_source:b.cover_name?"pdf-image-final":"failed"}}).catch(()=>{});
    }
    note.textContent=`Making real covers… ${done}/${queue.length}`;
    await new Promise(r=>setTimeout(r,60)); /* yield: keep UI responsive */
  }
  note.remove();coverQueueRunning=false;
  if(done){await loadBooks();render();toast(`Real book covers added: ${done}`)}
}
/* ---------- golden Afghanistan map for the welcome screen ----------
   Natural Earth border coordinates, simplified and projected (Wakhan corridor preserved), layered SVG:
   land + graticule, rivers, animated routes, Hindu Kush, trees, cities.
   Subtle 3D tilt + parallax follows the mouse; the form stays on top. */
function afghanMapSvg(){
  const land="M98.5 144.6 L132.5 159.9 L157.7 154.5 L164.6 136.3 L191.0 130.2 L209.7 118.0 L216.4 85.9 L244.6 78.1 L249.8 63.8 L265.5 74.5 L275.6 75.8 L294.2 76.1 L319.3 84.5 L329.5 89.4 L353.7 76.5 L364.9 84.3 L375.7 65.9 L395.6 66.7 L400.8 60.8 L404.3 44.6 L418.7 30.6 L436.7 39.8 L433.1 52.1 L443.2 53.9 L440.1 87.7 L453.3 100.9 L464.9 92.5 L479.7 88.4 L500.5 70.5 L523.5 73.4 L557.9 73.5 L563.9 85.0 L544.4 89.5 L527.5 97.0 L489.2 101.6 L453.3 110.1 L433.9 127.6 L441.8 144.6 L445.6 164.6 L429.0 181.5 L430.4 196.9 L421.2 211.4 L389.4 210.2 L402.6 236.8 L381.3 247.0 L367.2 271.2 L369.0 295.4 L355.9 306.7 L343.6 302.9 L318.1 308.2 L314.4 319.4 L289.6 319.3 L271.0 342.1 L269.8 376.3 L226.5 393.0 L203.2 389.5 L196.5 398.3 L176.5 393.2 L143.1 399.2 L87.2 378.7 L117.5 342.2 L114.7 316.3 L89.5 309.6 L86.9 284.0 L75.9 251.9 L90.2 229.9 L75.7 224.0 L84.8 194.7 L98.5 144.6 Z";
  const mt=(x,y,s=1)=>`<g class="map-mt" transform="translate(${x} ${y}) scale(${s})">
    <path d="M-13 9 L0 -13 L13 9 Z"/><path class="snow" d="M-4.5 -5 L0 -13 L4.5 -5 L1.8 -7 L0 -4.6 L-1.8 -7 Z"/></g>`;
  const tree=(x,y)=>`<g class="map-tree" transform="translate(${x} ${y})">
    <circle cx="0" cy="-7" r="6"/><circle cx="-5" cy="-3" r="4"/><circle cx="5" cy="-3" r="4"/>
    <path d="M0 -2 V7"/></g>`;
  const city=(x,y,name,anchor="middle",dy=-11)=>`<g class="map-city">
    <circle cx="${x}" cy="${y}" r="3.4"/><text x="${x}" y="${y+dy}" text-anchor="${anchor}">${name}</text></g>`;
  return `<div class="auth-map" aria-hidden="true"><div class="map-stage">
  <svg viewBox="0 0 640 430" role="img" aria-label="Golden map of Afghanistan">
    <defs>
      <radialGradient id="landFill" cx="58%" cy="38%" r="85%">
        <stop offset="0%" stop-color="#8a5a1d" stop-opacity=".55"/>
        <stop offset="55%" stop-color="#5c3c14" stop-opacity=".38"/>
        <stop offset="100%" stop-color="#2e1e0b" stop-opacity=".5"/>
      </radialGradient>
      <linearGradient id="landEdge" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#ffe1a1"/><stop offset="45%" stop-color="#f2b04e"/>
        <stop offset="100%" stop-color="#b96f16"/>
      </linearGradient>
      <clipPath id="landClip"><path d="${land}"/></clipPath>
      <filter id="landGlow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="7" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>
    <g class="map-layer" style="--d:4px">
      <path class="map-land" d="${land}" filter="url(#landGlow)"/>
      <g clip-path="url(#landClip)" class="map-grid">
        ${[70,140,210,280,350].map(y=>`<path d="M0 ${y} H640"/>`).join("")}
        ${[100,200,300,400,500].map(x=>`<path d="M${x} 0 V430"/>`).join("")}
      </g>
    </g>
    <g class="map-layer" style="--d:9px">
      <path class="map-river" d="M216.6 85.9 L249.9 63.8 L294.3 75.9 L329.7 89.6 L353.7 76.7 L375.7 65.8 L404.4 44.5 L418.8 30.5 L436.8 39.7 L443.1 53.8 L464.8 92.4 L500.5 70.3 L557.9 73.5"/>
      <path class="map-river" d="M348.4 188.9 L318.3 215.0 L288.3 251.2 L254.9 283.3 L231.6 307.5 L204.9 331.6 L174.8 343.7 L138.1 335.6 L118.1 331.6"/>
      <path class="map-river" d="M345.0 182.8 L365.4 188.5 L388.4 192.9 L406.8 193.7 L430.5 196.9"/>
      ${mt(192,143,.8)}${mt(242,131,.95)}${mt(292,123,1.05)}${mt(342,131,1.15)}${mt(385,119,1.05)}${mt(425,106,.9)}${mt(465,90,.8)}${mt(509,78,.65)}
      ${tree(135,211)}${tree(172,223)}${tree(258,324)}${tree(335,243)}${tree(415,163)}${tree(432,151)}${tree(375,251)}
    </g>
    <g class="map-layer" style="--d:15px">
      <path class="map-route" d="M365.4 188.5 L321.7 178.8 L264.9 174.8 L208.2 186.9 L131.5 196.9"/>
      <path class="map-route" d="M365.4 188.5 L338.4 227.1 L308.3 267.3 L271.6 295.4 L248.6 306.3"/>
      <path class="map-route" d="M365.4 188.5 L351.7 154.7 L325.0 126.6 L295.3 102.0"/>
      <path class="map-route" d="M365.4 188.5 L388.4 192.9 L406.8 193.7"/>
      ${city(131.6,196.8,"Herat")}${city(248.6,306.3,"Kandahar","middle",20)}
      ${city(295.3,102.1,"Mazar-i-Sharif","middle",-12)}${city(406.8,193.5,"Jalalabad","middle",20)}
      <g class="map-kabul">
        <circle class="pulse p1" cx="365.3" cy="188.7" r="10"/>
        <circle class="pulse p2" cx="365.3" cy="188.7" r="10"/>
        <path class="star" d="M365.3 176.7 l3.2 7.6 8.2.7 -6.2 5.4 1.9 8 -7.1-4.3 -7.1 4.3 1.9-8 -6.2-5.4 8.2-.7 Z"/>
        <text x="365.3" y="168" text-anchor="middle">KABUL</text>
      </g>
    </g>
  </svg>
  <div class="map-caption">AFGHANISTAN · افغانستان</div>
  </div></div>`;
}
function wireAuthMap(){
  const auth=$(".auth");if(!auth)return;
  if(matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  if(!matchMedia("(hover: hover) and (pointer: fine)").matches)return;
  let raf=0;
  auth.addEventListener("mousemove",e=>{
    if(raf)return;
    raf=requestAnimationFrame(()=>{raf=0;
      const r=auth.getBoundingClientRect();
      auth.style.setProperty("--mx",(((e.clientX-r.left)/r.width)-.5).toFixed(3));
      auth.style.setProperty("--my",(((e.clientY-r.top)/r.height)-.5).toFixed(3));
    });
  });
  auth.addEventListener("mouseleave",()=>{
    auth.style.setProperty("--mx",0);auth.style.setProperty("--my",0)});
}
function renderAuth(setup){
  $("#app").innerHTML=`<div class="auth"><div class="auth-lang">${langSelectHtml()}</div>${afghanMapSvg()}
  <div class="auth-card">
    <div class="wm">AFGHAN <b>READER</b></div>
    <div class="wm-sub">Personal Library</div>
    <div class="wm-rule"></div>
    <p class="tagline">${setup?"Begin your library — your books, reading and notes, kept on this phone only."
      :"Welcome back to your library."}</p>
    ${setup?`<div class="onboard">
      <div>1 · Create your library &nbsp; <span dir="rtl">خپل کتابتون جوړ کړئ</span></div>
      <div>2 · Import a book (PDF / ePUB) &nbsp; <span dir="rtl">کتاب وارد کړئ</span></div>
      <div>3 · Tap any word for its Pashto meaning &nbsp; <span dir="rtl">په هره کلمه ټک وکړئ</span></div>
      <div class="onboard-note">Works offline — no internet needed. <span dir="rtl">آفلاین کار کوي، انټرنېټ ته اړتیا نشته.</span></div>
    </div>`:""}
    ${setup?`<label class="f">Your name</label><input class="input" id="au_name" placeholder="Reader">
    <label class="f">Library name</label><input class="input" id="au_app" value="My Library">`:""}
    <label class="f">Username</label><input class="input" id="au_user" value="${esc(localStorage.getItem("lumen_username")||"admin")}" autocomplete="username">
    <label class="f">Password</label><input class="input" id="au_pass" type="password" autocomplete="${setup?"new-password":"current-password"}"
      onkeydown="if(event.key==='Enter')doAuth(${setup})">
    <label style="display:flex;gap:9px;align-items:flex-start;margin-top:18px;cursor:pointer;line-height:1.5;text-align:left">
      <input type="checkbox" id="au_keep" checked style="margin-top:3px;width:17px;height:17px;accent-color:#f5a623">
      <span>Keep me signed in on this phone<br>
      <span class="small" style="color:#8d7a5c">No password needed next time. Untick on a shared phone.</span></span></label>
    <button class="btn" style="width:100%;margin-top:20px;padding:13px" onclick="doAuth(${setup})">${setup?"Create my library":"Sign in"}</button>
    <p class="small" style="color:#8d7a5c;margin-top:18px">Private and offline — nothing leaves this phone.</p>
  </div></div>`;
  applyLanguage();wireAuthMap();
}
async function doAuth(setup){
  try{
    const keep=$("#au_keep")?$("#au_keep").checked:true;
    const body={username:$("#au_user").value,password:$("#au_pass").value,keep_signed_in:keep};
    if(setup){body.name=$("#au_name").value;body.app_name=$("#au_app").value}
    const d=await api(setup?"/api/setup":"/api/login",{method:"POST",body});
    token=d.token;me=d.name;
    localStorage.setItem("lumen_username",body.username.trim());
    if(keep){localStorage.setItem("lumen_token",token);sessionStorage.removeItem("lumen_token")}
    else{sessionStorage.setItem("lumen_token",token);localStorage.removeItem("lumen_token")}
    await loadAll();view="dashboard";render();toast("Welcome to your library");processPendingOpenFile();
  }catch(e){toast(e.message)}
}
async function signOut(){await api("/api/logout",{method:"POST",body:{}}).catch(()=>{});
  token="";localStorage.removeItem("lumen_token");sessionStorage.removeItem("lumen_token");renderAuth(false)}
async function signOutEverywhere(){
  if(!confirm("Sign out on this phone? You will need your password next time, everywhere."))return;
  await api("/api/logout-all",{method:"POST",body:{}}).catch(()=>{});
  token="";localStorage.removeItem("lumen_token");sessionStorage.removeItem("lumen_token");renderAuth(false)}
/* ---------- shell: dark library sidebar (wide screens) + bottom navigation (phones) ---------- */
let focusSearchNext=false;
function bottomNavHtml(){
  const libViews=["dashboard","library","reading","want","finished","favorites","recent"];
  const active=v=>{
    if(v==="library")return (libViews.includes(view)||view.startsWith("shelf:"))?"active":"";
    if(v==="search")return (view==="search"||view==="authors"||view.startsWith("author:"))?"active":"";
    return view===v?"active":""};
  const item=(v,icon,label,fn)=>`<button class="bnav-item ${active(v)}" aria-label="${label}"
    ${active(v)?'aria-current="page"':""} onclick="${fn}">${ic(icon)}<span>${label}</span></button>`;
  return `<nav class="bottom-nav" aria-label="Main">
    ${item("library","books","Library","go('library')")}
    ${item("search","search","Search","goSearch()")}
    ${item("notes","notebook","Notebook","go('notes')")}
    ${item("stats","stats","Stats","go('stats')")}
    ${item("settings","settings","Settings","go('settings')")}
  </nav>`;
}
function quickChipsHtml(){
  /* Every sidebar destination stays reachable on a phone, as swipeable chips. */
  const chip=(v,label,fn)=>`<button class="qchip ${view===v?"active":""}" onclick="${fn||`go('${v}')`}">${label}</button>`;
  return `<div class="quick-chips" aria-label="Library sections">
    ${chip("dashboard","Dashboard")}${chip("library","All Books")}
    ${chip("reading","Currently Reading")}${chip("want","Want to Read")}
    ${chip("finished","Finished")}${chip("favorites","Favorites")}
    ${chip("authors","Authors")}
    ${shelves.map(s=>`<button class="qchip ${view==="shelf:"+s.name?"active":""}"
      onclick="goShelf('${esc(s.name).replace(/'/g,"\\'")}')">${esc(s.name)}</button>`).join("")}
    <button class="qchip" onclick="addShelf()">＋ New shelf</button>
  </div>`;
}
function navBtn(v,icon,label,count){
  return `<button class="nav-item ${view===v?"active":""}" title="${label}" aria-label="${label}" onclick="go('${v}')">${ic(icon)}<span>${label}</span>
  ${count!==undefined?`<span class="count">${count}</span>`:""}</button>`;
}
function authorsList(){
  const m=new Map();
  for(const b of books){const a=(b.author||"").trim()||"Unknown author";m.set(a,(m.get(a)||0)+1)}
  return [...m.entries()].sort((x,y)=>x[0].localeCompare(y[0]));
}
function shell(content,title){
  const reading=books.filter(b=>b.status==="reading").length,
        want=books.filter(b=>b.status==="want").length,
        done=books.filter(b=>b.status==="completed").length,
        favs=books.filter(b=>b.favorite).length,
        notesTotal=books.reduce((n,b)=>n+(b.notes_count||0),0);
  const libraryName=settings.app_name||"My Library";
  $("#app").innerHTML=`<div class="shell">
   <aside class="sidebar">
    <div class="wordmark">
      <div class="wm">AFGHAN <b>READER</b></div>
      <div class="wm-sub">${esc(libraryName)}</div><div class="wm-rule"></div>
    </div>
    <button class="nav-item" onclick="focusSearch()">${ic("search")}<span>Search</span></button>
    ${navBtn("dashboard","home","Dashboard")}
    ${navBtn("library","books","All Books",books.length)}
    ${navBtn("audiobooks","books","🎧 Audiobooks",books.filter(b=>AUDIO_FORMATS.includes(b.format)).length)}
    ${navBtn("authors","authors","Authors",authorsList().length)}
    ${navBtn("notes","notebook","Notebook",notesTotal)}
    <div class="nav-sec">Libraries</div>
    ${shelves.map(s=>`<button class="nav-item ${view==="shelf:"+s.name?"active":""}" title="${esc(s.name)}" aria-label="${esc(s.name)}"
      onclick="goShelf('${esc(s.name).replace(/'/g,"\\'")}')">
      <span class="dot" style="background:${esc(s.color)}"></span><span>${esc(s.name)}</span>
      <span class="count">${books.filter(b=>b.shelves.includes(s.name)).length}</span></button>`).join("")}
    <button class="nav-item" onclick="addShelf()">${ic("plus")}<span>New shelf</span></button>
    <div class="nav-sec">Reading</div>
    ${navBtn("reading","reading","Currently Reading",reading)}
    ${navBtn("want","want","Want to Read",want)}
    ${navBtn("finished","finished","Finished",done)}
    ${navBtn("favorites","heart","Favorites",favs)}
    <div class="nav-sec">Workspace</div>
    
    ${navBtn("stats","stats","Statistics")}
    ${navBtn("backup","backup","Backup & Restore")}
    <div class="side-foot">
      <div class="user-row"><div class="avatar">${esc((me||"R").trim()[0]?.toUpperCase()||"R")}</div>
        <div><div class="un">${esc(me||"Reader")}</div><div class="ur">Library owner</div></div></div>
      ${langSelectHtml()}
      ${navBtn("settings","settings","Settings")}
      <button class="nav-item" onclick="signOut()">${ic("signout")}<span>Sign out</span></button>
    </div>
   </aside>
   <main class="main" id="mainView">
    <div class="topbar">
      <button class="m-brand m-only" onclick="go('dashboard')" aria-label="Afghan Reader">
        <span class="wm">AFGHAN <b>READER</b></span></button>
      <h2><span class="lib-pre"><span>Library</span>:</span> <span>${esc(title)}</span></h2>
      <div class="sp"></div>
      <div class="view-toggle" title="Grid / List">
        <button class="${filter.mode==="grid"?"active":""}" title="Grid view" onclick="setMode('grid')">${ic("grid")}</button>
        <button class="${filter.mode==="list"?"active":""}" title="List view" onclick="setMode('list')">${ic("list")}</button>
      </div>
      <div class="searchbox">${ic("search")}<input class="input" id="globalSearch"
        placeholder="Title, Author, Series, Genre, or ISBN..." value="${esc(filter.q)}"
        onkeydown="if(event.key==='Enter')doSearch(this.value)"></div>
      <button class="btn ghost desk-only" title="Import Folder" onclick="document.getElementById('folderPicker').click()">${ic("folder")}</button>
      <button class="m-icon-btn m-only" onclick="goSearch()" aria-label="Search">${ic("search")}</button>
      <button class="btn ghost" title="Auto-Organize All Books" onclick="openAutoOrganize()">✨</button>
      <button class="btn import-btn" onclick="openImport()">${ic("upload")}<span>Import Books</span></button>
    </div>
    ${quickChipsHtml()}
    ${view==="search"?`<div class="m-searchbar">
      <div class="searchbox m-searchbox">${ic("search")}<input class="input" id="mobileSearch" type="search"
        placeholder="Search books, authors…" value="${esc(filter.q)}" autocomplete="off"
        onkeydown="if(event.key==='Enter')doSearch(this.value)"></div>
      <button class="btn" onclick="doSearch(document.getElementById('mobileSearch').value)">Search</button>
    </div>`:""}
    <div id="updateBanner"></div>
    <div id="viewBody">${content}</div>
   </main>
   <button class="fab m-only" onclick="openImport()" aria-label="Import Books" title="Import Books">${ic("plus")}</button>
   ${bottomNavHtml()}</div>`;
  renderUpdateBanner();
  applyLanguage();
  if(focusSearchNext){focusSearchNext=false;
    const s=$("#mobileSearch")||$("#globalSearch");if(s){s.focus();s.select()}}
  window.scrollTo(0,0);
}
function focusSearch(){goSearch()}
function goSearch(){view="search";focusSearchNext=true;
  if(!filter.q)window._searchResults=books;render()}
function setMode(m){filter.mode=m;
  if(!["library","reading","want","finished","favorites","recent","search"].includes(view)&&!view.startsWith("shelf:")&&!view.startsWith("author:"))view="library";
  render()}
function go(v){view=v;filter.q="";render()}
function goShelf(name){view="shelf:"+name;render()}
function goAuthor(name){view="author:"+name;render()}
async function doSearch(q){
  filter.q=q;view="search";
  if(!q.trim()){await loadBooks();window._searchResults=books;return render()}
  const needle=q.trim().toLowerCase();
  const local=books.filter(b=>[b.title,b.author,b.genre,b.isbn,b.publisher,b.file_name]
    .some(x=>String(x||"").toLowerCase().includes(needle)));
  try{
    const d=await api("/api/search?q="+encodeURIComponent(q));
    const ids=new Set(local.map(b=>b.id));
    window._searchResults=[...local,...d.books.filter(b=>!ids.has(b.id))];
  }catch(e){window._searchResults=local}
  render();
}
function render(){
  navSeq++;
  const views={dashboard:vDashboard,
    library:()=>vLibrary(books,"All Books"),
    reading:()=>vLibrary(books.filter(b=>b.status==="reading"),"Currently Reading"),
    want:()=>vLibrary(books.filter(b=>b.status==="want"),"Want to Read"),
    finished:()=>vLibrary(books.filter(b=>b.status==="completed"),"Finished"),
    audiobooks:()=>vLibrary(books.filter(b=>AUDIO_FORMATS.includes(b.format)),"🎧 Audiobooks"),
    favorites:()=>vLibrary(books.filter(b=>b.favorite),"Favorites"),
    recent:()=>vLibrary([...books].sort((a,b)=>(b.added_at||"").localeCompare(a.added_at||"")),"Recently Added"),
    search:()=>vLibrary(window._searchResults||[],"Search"),
    authors:vAuthors,notes:vNotes,tools:vTools,stats:vStats,backup:vBackup,settings:vSettings};
  if(view.startsWith("shelf:")){const name=view.slice(6);return vLibrary(books.filter(b=>b.shelves.includes(name)),name)}
  if(view.startsWith("author:")){const name=view.slice(7);
    return vLibrary(books.filter(b=>((b.author||"").trim()||"Unknown author")===name),name)}
  (views[view]||vDashboard)();
}
/* ---------- dashboard: cover rows + elegant inline stats ---------- */
function coverRow(list,opts={}){
  return `<div class="row-scroll ${opts.wide?"wide":""}">${list.map((b,i)=>bookCard(b,{i,continue:opts.continue})).join("")}</div>`;
}

/* ---------- Free Books (8 bundled public-domain books) ---------- */
const FREE_BOOK_TITLES=["Aesop's Fables","The Wonderful Wizard of Oz","Alice's Adventures in Wonderland","A Christmas Carol","The Time Machine","Treasure Island","The Adventures of Sherlock Holmes","Pride and Prejudice"];
function freeBooksPresent(){return books.filter(b=>FREE_BOOK_TITLES.includes(b.title)).length}
function freeBannerHtml(){
  const n=freeBooksPresent();
  if(n>=8)return `<div class="free-banner done"><div><b>🎁 Free Books</b><div class="small muted">8 free books are in your library — Alice, Sherlock Holmes, Treasure Island and more. No internet needed.</div></div>
    <button class="btn" onclick="goShelf('Free Books')">Open Free Books</button></div>`;
  return `<div class="free-banner"><div><b>🎁 8 Free Books inside this app!</b>
    <div class="small muted">Alice in Wonderland · Sherlock Holmes · Treasure Island · Pride and Prejudice · Wizard of Oz + more. Free, offline, no buying.${n?` (${n} of 8 already added)`:""}</div></div>
    <button class="btn" onclick="loadFreeBooks(this)">Add all 8 free books</button></div>`;
}
async function loadFreeBooks(btn){
  if(btn){btn.disabled=true;btn.textContent="Adding free books…"}
  try{const d=await api("/api/free-books/load",{method:"POST",body:{}});
    await loadAll();view="shelf:Free Books";render();
    toast(d.added&&d.added.length?`Added ${d.added.length} free book(s) 🎁`:"Free books are already in your library 🎁");
  }catch(e){toast(e.message);if(btn){btn.disabled=false;btn.textContent="Add all 8 free books"}}
}
function vDashboard(){
  const cont=books.filter(b=>b.status==="reading").sort((a,b)=>(b.last_opened||"").localeCompare(a.last_opened||""));
  const recent=[...books].sort((a,b)=>(b.added_at||"").localeCompare(a.added_at||"")).slice(0,12);
  const favs=books.filter(b=>b.favorite).slice(0,12);
  const d=dash||{};
  const strip=`<div class="stat-strip">
    <div class="st"><div class="n">${d.total||0}</div><div class="l">Books</div></div>
    <div class="st"><div class="n">${d.reading||0}</div><div class="l">Reading</div></div>
    <div class="st"><div class="n">${d.completed||0}</div><div class="l">Finished</div></div>
    <div class="st"><div class="n">${d.minutes_today||0}<span class="unit"> / ${d.goal_minutes||30} min</span></div><div class="l">Today · Goal</div></div>
    <div class="st"><div class="n">${d.streak||0}<span class="unit"> ${(d.streak||0)===1?"day":"days"}</span></div><div class="l">Reading streak</div></div>
    <div class="st"><div class="n">${d.pages_read||0}</div><div class="l">Pages read</div></div>
  </div>`;
  shell(`
  <div class="dash-head"><h2>${me?"Good reading, "+esc(me):"Good reading"}</h2>
    <p>Your books live only on this phone. Tap Import Books and choose PDF, EPUB, TXT, DOCX or MOBI from your phone storage.</p></div>
  ${strip}
  ${goalHtml(d)}
  ${quoteHtml(d)}
  ${dailyWordHtml()}
  ${cont.length?`<div class="focus-card"><div class="cover-wrap">${coverHtml(cont[0])}</div>
    <div style="flex:1;min-width:0"><div class="dw-label">Continue Reading</div>
    <h3>${esc(cont[0].title)}</h3><div class="muted small">${esc(cont[0].author||"")} · ${Math.round(cont[0].progress||0)}% read</div>
    <div class="progress" style="margin:10px 0"><i style="width:${Math.round(cont[0].progress||0)}%"></i></div>
    <button class="btn" onclick="openReader(${cont[0].id})">▶ Start Reading</button></div></div>`:""}
  ${cont.length?`<div class="sec-title"><h3>Continue Reading</h3><div class="rule"></div>
    <button class="see" onclick="go('reading')">See all</button></div>${coverRow(cont,{wide:true,continue:true})}`:""}
  ${recent.length?`<div class="sec-title"><h3>Recently Added</h3><div class="rule"></div>
    <button class="see" onclick="go('library')">All Books</button></div>${coverRow(recent)}`
    :`<div class="empty"><div class="big">❦</div><h3>Your library is empty</h3>
     <p>Import your first <b>PDF</b> or <b>ePUB</b> book, or load demonstration books to practise.</p>
     <div class="empty-fmts"><button class="fmt-pick" onclick="pickFiles('.pdf')">${formatIcon("pdf")} PDF</button>
     <button class="fmt-pick" onclick="pickFiles('.epub')">${formatIcon("epub")} ePUB</button></div>
     <div style="display:flex;gap:10px;justify-content:center;margin-top:16px;flex-wrap:wrap">
       <button class="btn ghost" title="Auto-Organize All Books" onclick="openAutoOrganize()">✨<span>Auto-Organize</span></button>
      <button class="btn" onclick="openImport()">Import Books</button>
       <button class="btn ghost" onclick="loadDemo()">Load demonstration books</button></div></div>`}
  ${favs.length?`<div class="sec-title"><h3>Favorites</h3><div class="rule"></div>
    <button class="see" onclick="go('favorites')">See all</button></div>${coverRow(favs)}`:""}
  <div class="dropzone" id="dropzone" style="margin-top:30px">
    <div class="dz-t">Add books from your phone</div>
    <div class="small" style="margin-top:5px">PDF · EPUB · TXT · DOCX · MOBI — choose one book or many at once. They stay on this phone.</div>
    <div style="margin-top:14px"><button class="btn" onclick="openImport()">Import Books</button></div>
    ${books.length?`<div style="margin-top:14px"><button class="btn ghost small" onclick="loadDemo()">Load demonstration books</button></div>`:""}
  </div>
  ${(d.activity||[]).length?`<div class="sec-title"><h3>Recent activity</h3><div class="rule"></div></div>
    <div class="card" style="padding:8px 22px">${d.activity.map(a=>`<div style="padding:9px 0;border-bottom:1px solid var(--border)">
      <span class="muted small">${esc((a.created_at||"").slice(0,16))}</span> · ${esc(a.text)}</div>`).join("")}</div>`:""}
  `,"Dashboard");
  wireDropzone();
}
function vAuthors(){
  const list=authorsList();
  shell(list.length?`<div class="author-grid">${list.map(([name,n])=>`
    <button class="author-card" onclick="goAuthor('${esc(name).replace(/'/g,"\\'")}')">
      <span class="avatar">${esc(name.trim()[0]?.toUpperCase()||"?")}</span>
      <span><span class="an">${esc(name)}</span>
      <span class="ac" style="display:block">${n} ${n===1?"book":"books"}</span></span>
    </button>`).join("")}</div>`
    :`<div class="empty"><div class="big">❦</div><h3>No authors yet</h3><p>Import a book and its author will appear here.</p></div>`,
    "Authors");
}
function sortedFiltered(list){
  let out=[...list];
  if(filter.format)out=out.filter(b=>b.format===filter.format);
  if(filter.genre)out=out.filter(b=>b.genre===filter.genre);
  if(filter.author)out=out.filter(b=>b.author===filter.author);
  const s=filter.sort;
  out.sort((a,b)=>s==="title"?a.title.localeCompare(b.title):s==="author"?(a.author||"").localeCompare(b.author||""):
    s==="progress"?(b.progress||0)-(a.progress||0):s==="opened"?(b.last_opened||"").localeCompare(a.last_opened||""):
    (b.added_at||"").localeCompare(a.added_at||""));
  return out;
}
/* ---------- fast library (300+ books) + multi-select bulk actions ---------- */
let selectMode=false,selectedBooks=new Set(),libShown=[],libRendered=0,libObserver=null;
const LIB_BATCH=60;
function bookCardClick(id){
  if(selectMode){toggleSelectBook(id);return}
  openDetail(id);
}
function toggleSelectBook(id){
  if(selectedBooks.has(id))selectedBooks.delete(id);else selectedBooks.add(id);
  render();
}
function setSelectMode(on){
  selectMode=!!on;if(!on)selectedBooks.clear();render();
}
function selectAllShown(){libShown.forEach(b=>selectedBooks.add(b.id));render()}
function bulkBarHtml(){
  if(!selectMode)return "";
  const n=selectedBooks.size;
  return `<div class="bulk-bar">
    <b>${n} selected</b>
    <button class="btn ghost small" onclick="selectAllShown()">Select all ${libShown.length}</button>
    <button class="btn ghost small" ${n?"":"disabled"} onclick="bulkShelfPicker()">🗂 Add to shelf</button>
    <button class="btn ghost small" ${n?"":"disabled"} onclick="bulkFavorite()">♥ Favorite</button>
    <button class="btn ghost small" ${n?"":"disabled"} onclick="bulkStatus('completed')">✓ Finished</button>
    <button class="btn ghost small" ${n?"":"disabled"} onclick="bulkStatus('want')">Want to Read</button>
    <button class="btn danger small" ${n?"":"disabled"} onclick="bulkRemove()">🗑 Remove</button>
    <button class="btn ghost small" onclick="setSelectMode(false)">Done</button>
  </div>`;
}
function bulkShelfPicker(){
  modal(`<h3 style="margin-top:0">Add ${selectedBooks.size} book(s) to shelf</h3>
  <div style="display:flex;flex-direction:column;gap:8px;margin:14px 0">
  ${shelves.map(s=>`<label class="chip" style="justify-content:flex-start;padding:11px 14px">
    <input type="checkbox" class="bulk_shelf" value="${esc(s.name)}"> ${esc(s.name)}</label>`).join("")||'<p class="muted">No shelves yet.</p>'}
  </div>
  <div style="display:flex;gap:10px"><button class="btn" onclick="bulkApplyShelves()">Save</button>
  <button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
}
async function bulkEach(fn,label){
  const ids=[...selectedBooks];let done=0;
  for(const id of ids){try{await fn(id);done++}catch(e){}}
  selectedBooks.clear();selectMode=false;closeModal();await loadAll();render();
  toast(`${label}: ${done} book(s) ✓`);
}
async function bulkApplyShelves(){
  const add=$$(".bulk_shelf:checked").map(x=>x.value);
  if(!add.length){toast("Choose a shelf first.");return}
  await bulkEach(async id=>{
    const b=books.find(x=>x.id===id);
    const merged=[...new Set([...(b?.shelves||[]),...add])];
    await api(`/api/books/${id}/update`,{method:"POST",body:{shelves:merged}});
  },"Added to shelf");
}
async function bulkFavorite(){
  await bulkEach(id=>api(`/api/books/${id}/update`,{method:"POST",body:{favorite:1}}),"Favorited");
}
async function bulkStatus(status){
  const firstId=[...selectedBooks][0],count=selectedBooks.size;
  await bulkEach(id=>api(`/api/books/${id}/update`,{method:"POST",
    body:{status,progress:status==="completed"?100:undefined}}),statusLabel(status));
  if(status==="completed"&&firstId){
    const b=books.find(x=>x.id===firstId);
    if(b)setTimeout(()=>celebrateBook(b,count>1?count-1:0),350);
  }
}
function bulkRemove(){
  modal(`<h3 style="margin-top:0">Remove ${selectedBooks.size} book(s)?</h3>
  <p style="line-height:1.65"><span class="muted">The copies inside Afghan Reader will be removed. Your original files outside the app are not touched.</span></p>
  <div style="display:flex;flex-direction:column;gap:10px;margin-top:18px">
    <button class="btn ghost" style="justify-content:flex-start;padding:13px 16px" onclick="bulkDoRemove(true)">
      Remove from library only <span class="muted small">— keep my notes & saved words</span></button>
    <button class="btn danger" style="justify-content:flex-start;padding:13px 16px" onclick="bulkDoRemove(false)">
      Delete books, their files and notes</button>
    <button class="btn ghost" onclick="closeModal()">Cancel — keep the books</button>
  </div>`);
}
async function bulkDoRemove(keepNotes){
  await bulkEach(id=>api(`/api/books/${id}/delete`,{method:"POST",body:{keep_notes:!!keepNotes}}),
    keepNotes?"Removed (notes kept)":"Deleted");
}
function libItemHtml(b,i){
  if(filter.mode==="grid")return bookCard(b,{i});
  return `<div class="list-row ${selectedBooks.has(b.id)?"picked":""}" onclick="bookCardClick(${b.id})">
      ${selectMode?`<span class="sel-check ${selectedBooks.has(b.id)?"on":""}">${selectedBooks.has(b.id)?"✓":""}</span>`:""}
      <div class="cover-wrap">${coverHtml(b)}</div>
      <div style="flex:1;min-width:0"><b class="serif" style="font-size:17px">${esc(b.title)}</b>
      <div class="muted small">${esc(b.author||"Unknown author")}${b.genre?" · "+esc(b.genre):""} · ${b.format.toUpperCase()} · ${b.pages||"?"} pages</div>
      <div class="progress" style="max-width:320px;margin-top:9px"><i style="width:${Math.round(b.progress||0)}%"></i></div></div>
      <span class="chip">${esc(statusLabel(b.status))}</span>${b.favorite?'<span style="color:#f7b733;font-size:17px" title="Favorite">♥</span>':""}
      <button class="dots-btn inline" title="Book menu" aria-label="Book menu"
        onclick="openBookMenu(event,${b.id})">⋯</button>
      <button class="btn small" onclick="event.stopPropagation();openReader(${b.id})">Read</button></div>`;
}
function renderLibBatch(){
  const host=$("#libItems");if(!host)return;
  const next=libShown.slice(libRendered,libRendered+LIB_BATCH);
  host.insertAdjacentHTML("beforeend",next.map((b,i)=>libItemHtml(b,libRendered+i)).join(""));
  libRendered+=next.length;
  const more=$("#libMore");
  if(more){
    more.innerHTML=libRendered<libShown.length
      ?`<button class="btn ghost" onclick="renderLibBatch()">Show more books (${libShown.length-libRendered} left)</button>
        <div class="small muted" style="margin-top:8px">Showing ${libRendered} of ${libShown.length} — scroll for more</div>`
      :(libShown.length>LIB_BATCH?`<div class="small muted">All ${libShown.length} books shown</div>`:"");
  }
  if(typeof applyLanguage==="function")applyLanguage();
}
function vLibrary(list,title){
  const genres=[...new Set(books.map(b=>b.genre).filter(Boolean))].sort();
  const authors=[...new Set(books.map(b=>b.author).filter(Boolean))].sort();
  const shown=sortedFiltered(list);
  libShown=shown;libRendered=0;
  if(libObserver){libObserver.disconnect();libObserver=null}
  const snippets=view==="search"?shown.filter(b=>b.snippet):[];
  const snippetHtml=snippets.length?`<div class="sec-title"><h3>Inside the books</h3><div class="rule"></div></div>
    <div class="snippet-list">${snippets.slice(0,20).map(b=>`
      <button class="snippet-card" onclick="openReader(${b.id})">
        <b>${esc(b.title)}</b><span class="small muted"> · ${b.match_count||1} match${(b.match_count||1)===1?"":"es"} inside</span>
        <span class="snippet-text">${esc(b.snippet)}</span>
      </button>`).join("")}</div>`:"";
  const empty=view==="search"
      ?`<div class="empty"><div class="big">❦</div><h3>No results for “${esc(filter.q)}”</h3>
        <p>Check the spelling, or search by author, genre, ISBN — or a word inside the books.</p>
        <button class="btn ghost" style="margin-top:14px" onclick="filter.q='';go('library')">Clear search</button></div>`
      :(filter.format||filter.genre||filter.author)
      ?`<div class="empty"><div class="big">❦</div><h3>No books match these filters</h3>
        <p>Try a different format, genre or author.</p>
        <button class="btn ghost" style="margin-top:14px" onclick="filter.format=filter.genre=filter.author='';render()">Clear filters</button></div>`
      :`<div class="empty"><div class="big">❦</div><h3>No books here yet</h3><p>Import books and they will appear here.</p>
        <button class="btn" style="margin-top:14px" onclick="openImport()">Import Books</button></div>`;
  shell(`${(title==="All Books"||title==="Free Books")?freeBannerHtml():""}<div class="toolbar">
    <select class="input" onchange="filter.sort=this.value;render()">
      ${[["added","Sort: Recently added"],["title","Sort: Title"],["author","Sort: Author"],["opened","Sort: Last opened"],["progress","Sort: Progress"]]
        .map(([v,l])=>`<option value="${v}" ${filter.sort===v?"selected":""}>${l}</option>`).join("")}</select>
    <select class="input" onchange="filter.format=this.value;render()"><option value="">All formats</option>
      ${["pdf","epub","txt","docx","mobi","azw3","mp3","m4a","m4b","ogg","wav"].map(f=>`<option ${filter.format===f?"selected":""}>${f}</option>`).join("")}</select>
    <select class="input" onchange="filter.genre=this.value;render()"><option value="">All genres</option>
      ${genres.map(g=>`<option ${filter.genre===g?"selected":""}>${esc(g)}</option>`).join("")}</select>
    <select class="input" onchange="filter.author=this.value;render()"><option value="">All authors</option>
      ${authors.map(a=>`<option ${filter.author===a?"selected":""}>${esc(a)}</option>`).join("")}</select>
    <button class="btn ${selectMode?"":"ghost"} small" onclick="setSelectMode(${selectMode?"false":"true"})">${selectMode?"✓ Selecting":"☑ Select"}</button>
    <div style="flex:1"></div>
    <span class="muted small">${shown.length} ${shown.length===1?"book":"books"}</span></div>
    ${bulkBarHtml()}
    ${snippetHtml}
    ${shown.length?`<div id="libItems" class="${filter.mode==="grid"?"grid":""}"></div>
      <div id="libMore" style="text-align:center;margin:22px 0"></div>
      <div id="libSentinel" style="height:4px"></div>`:empty}`,title);
  if(shown.length){
    renderLibBatch();
    const sentinel=$("#libSentinel");
    if(sentinel&&"IntersectionObserver" in window){
      libObserver=new IntersectionObserver(es=>{
        if(es.some(e=>e.isIntersecting)&&libRendered<libShown.length)renderLibBatch();
      },{rootMargin:"600px"});
      libObserver.observe(sentinel);
    }
  }
}
function wireDropzone(){
  const dz=$("#dropzone");if(!dz)return;
  dz.ondragover=e=>{e.preventDefault();dz.classList.add("over")};
  dz.ondragleave=()=>dz.classList.remove("over");
  dz.ondrop=async e=>{e.preventDefault();dz.classList.remove("over");importFiles(await collectDroppedFiles(e.dataTransfer))};
}
async function fileToItem(f){
  const url=await new Promise((res,rej)=>{const r=new FileReader();
    r.onload=()=>res(r.result);r.onerror=()=>rej(new Error("could not read file"));r.readAsDataURL(f)});
  return {name:f.name,data:String(url).split(",")[1]||""};
}
async function collectDroppedFiles(dt){
  const items=[...(dt.items||[])];const out=[];
  async function walk(entry){
    if(!entry)return;
    if(entry.isFile){await new Promise(res=>entry.file(f=>{out.push(f);res()},()=>res()))}
    else if(entry.isDirectory){
      const reader=entry.createReader();
      while(true){const batch=await new Promise(res=>reader.readEntries(res,()=>res([])));
        if(!batch.length)break;for(const e of batch)await walk(e)}
    }
  }
  let usedEntry=false;
  for(const it of items){const en=it.webkitGetAsEntry&&it.webkitGetAsEntry();
    if(en){usedEntry=true;await walk(en)}}
  return usedEntry?out:[...dt.files];
}

/* Bad/stuck book during import: pause and ask the user. Nothing is silently
   skipped unless the user chose "Skip all bad books". */
function askBadBook(name,reason){
  return new Promise(res=>{
    modal(`<h3 style="margin-top:0">⚠️ This book has a problem</h3>
    <p style="line-height:1.65"><b>${esc(name)}</b><br>
    <span class="muted">${esc(reason)}</span></p>
    <p class="muted">Import is paused. Books already added are safe in your library.</p>
    <div style="display:flex;flex-direction:column;gap:10px;margin-top:16px">
      <button class="btn" id="badSkip">Skip this book — continue with the rest</button>
      <button class="btn ghost" id="badRetry">Try again</button>
      <button class="btn ghost" id="badSkipAll">Skip all bad books — don't ask again</button>
      <button class="btn ghost" id="badStop">Stop import here</button>
    </div>`);
    const pick=v=>{closeModal();res(v)};
    document.getElementById("badSkip").onclick=()=>pick("skip");
    document.getElementById("badRetry").onclick=()=>pick("retry");
    document.getElementById("badSkipAll").onclick=()=>pick("skipall");
    document.getElementById("badStop").onclick=()=>pick("stop");
  });
}


function showImportProgress(total,done,name,added,dups,failed){
  modal(`<h3 style="margin-top:0">Importing ${total} book(s)…</h3>
    <div class="progress" style="height:12px"><i id="impBar" style="width:${total?Math.round(Math.max(0,done-1)/total*100):0}%"></i></div>
    <p class="muted" id="impText">${done?done+" / "+total+" — "+esc(name):esc(name)}</p>
    <p class="muted small" id="impCount">Added ${added} · already in library ${dups} · failed ${failed}</p>
    <p class="muted small">If a book is bad or stuck, import pauses and asks you before skipping it.
    Books already added stay in your library, and importing the same folder again safely skips
    books already added. Real covers are made in the background after import.</p>
    <button class="btn ghost" onclick="cancelImport()">Cancel import</button>`);
}

let importState=null;
function cancelImport(){if(importState)importState.cancelled=true;
  const t=document.getElementById("impText");if(t)t.textContent="Stopping after this book…"}
async function importFiles(files){
  if(importState)return toast("Import is already running — please wait or press Cancel.");
  const seen=new Set();const ok=[];let ignored=0;
  for(const f of files){
    if(!/\.(pdf|epub|txt|docx|mobi|azw3|mp3|m4a|m4b|ogg|wav)$/i.test(f.name)){ignored++;continue}
    const k=f.name.toLowerCase()+"|"+f.size;if(seen.has(k))continue;seen.add(k);ok.push(f);
  }
  if(!ok.length)return toast("No book files found (PDF, EPUB, TXT, DOCX, MOBI).");
  /* Small books first: progress moves fast and one huge file can never
     block the whole folder. Covers are made later in the background. */
  ok.sort((a,b)=>a.size-b.size);
  let done=0,added=0,dups=0;const errors=[];
  const existing=new Set(books.map(b=>b.file_hash).filter(Boolean));
  importState={cancelled:false,skipAllBad:false};
  showImportProgress(ok.length,0,"Starting…",0,0,0);
  for(const f of ok){
    if(importState.cancelled)break;
    done++;
    const bar=document.getElementById("impBar"),tx=document.getElementById("impText"),ct=document.getElementById("impCount");
    if(bar)bar.style.width=Math.round((done-1)/ok.length*100)+"%";
    if(tx)tx.textContent=`${done} / ${ok.length} — ${f.name}`;
    if(ct)ct.textContent=`Added ${added} · already in library ${dups} · failed ${errors.length}`;
    let attempt=0;
    while(true){
     attempt++;
     try{
      if(f.size>200*1024*1024)throw new Error(f.name+" is too large (max 200 MB)");
      if(f.size<=12*1024*1024&&window.crypto&&crypto.subtle){
        const h=[...new Uint8Array(await crypto.subtle.digest("SHA-256",await f.arrayBuffer()))]
          .map(x=>x.toString(16).padStart(2,"0")).join("");
        if(existing.has(h)){dups++;break}
      }
      /* Per-file timeout scaled by size: a bad or huge file is skipped and
         reported, never allowed to freeze the whole import. */
      const timeoutMs=Math.min(180000,30000+Math.round(f.size/1048576)*4000);
      const item=await fileToItem(f);
      const d=await Promise.race([
        api("/api/books/import",{method:"POST",timeoutMs,body:{fast:true,files:[item]}}),
        new Promise((_,rej)=>setTimeout(()=>rej(new Error("took too long (stuck or very large)")),timeoutMs+5000))]);
      added+=(d.imported||[]).length;
      if(f.size<=12*1024*1024&&window.crypto&&crypto.subtle){/* remember for dedupe in this batch */}
      dups+=(d.duplicates||[]).length;
      if((d.errors||[]).length)throw new Error(d.errors[0]);
      if(!(d.imported||[]).length&&!(d.duplicates||[]).length)
        throw new Error("not imported");
      break;
     }catch(e){
      if(importState.skipAllBad||importState.cancelled){errors.push(f.name+": "+e.message);break}
      const choice=await askBadBook(f.name,e.message);
      showImportProgress(ok.length,done,f.name,added,dups,errors.length);
      if(choice==="retry")continue;
      if(choice==="skipall")importState.skipAllBad=true;
      if(choice==="stop")importState.cancelled=true;
      errors.push(f.name+": "+e.message+(choice==="stop"?" (import stopped by you)":" (skipped by you)"));
      break;
     }
    }
  }
  const wasCancelled=importState.cancelled;importState=null;
  await loadAll();render();
  const left=ok.length-done+(wasCancelled?1:0);
  modal(`<h3 style="margin-top:0">${wasCancelled?"Import stopped":"Import finished"}</h3>
    <div class="meta-rows">
      <div class="mr"><span class="mk">✅ Added</span><span>${added}</span></div>
      <div class="mr"><span class="mk">↺ Already in library (skipped)</span><span>${dups}</span></div>
      <div class="mr"><span class="mk">⚠️ Failed / skipped</span><span>${errors.length}</span></div>
      ${ignored?`<div class="mr"><span class="mk">Not book files (ignored)</span><span>${ignored}</span></div>`:""}
      ${wasCancelled?`<div class="mr"><span class="mk">Not reached yet</span><span>${Math.max(0,left)}</span></div>`:""}
    </div>
    ${errors.length?`<p class="muted small" style="line-height:1.7;max-height:180px;overflow:auto">
      ${errors.slice(0,15).map(esc).join("<br>")}${errors.length>15?`<br>…and ${errors.length-15} more`:""}</p>`:""}
    <p class="muted small">Importing the same folder again is safe — books already added are skipped automatically.</p>
    <button class="btn" onclick="closeModal()">Done — see my books</button>`);
}
document.addEventListener("change",e=>{
  if(e.target.id==="filePicker"||e.target.id==="folderPicker"){importFiles([...e.target.files]);e.target.value=""}
});
document.addEventListener("dragover",e=>e.preventDefault());
document.addEventListener("drop",async e=>{e.preventDefault();if(e.target.closest("#dropzone"))return;if(e.dataTransfer&&e.dataTransfer.files.length)importFiles(await collectDroppedFiles(e.dataTransfer))});

/* ---------- Import: PDF and ePUB are first-class, shown with their icons ---------- */
function formatIcon(kind){
  if(kind==="pdf")return `<span class="fmt-icon pdf" aria-hidden="true">
    <svg viewBox="0 0 48 60"><path d="M8 2h24l10 10v46H8z" fill="#d63a2f"/><path d="M32 2v10h10" fill="#a92318"/>
    <path d="M24 14c-1 6-4 12-9 18 4-1 7-3 9-6 2 3 5 5 9 6-5-6-8-12-9-18zm0 12c.8 2 2 4 3.6 5.6h-7.2C22 30 23.2 28 24 26z" fill="#fff"/>
    <text x="24" y="52" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" font-family="sans-serif">PDF</text></svg></span>`;
  return `<span class="fmt-icon epub" aria-hidden="true">
    <svg viewBox="0 0 48 60"><path d="M8 2h24l10 10v46H8z" fill="#7ab317"/><path d="M32 2v10h10" fill="#5c8a0e"/>
    <path d="M24 12l11 11-11 11L13 23z" fill="none" stroke="#fff" stroke-width="3.4"/>
    <path d="M19 23h10M24 18v10" stroke="#fff" stroke-width="3.4"/>
    <text x="24" y="52" text-anchor="middle" font-size="10.5" font-weight="700" fill="#fff" font-family="sans-serif">ePUB</text></svg></span>`;
}
function pickFiles(accept){
  const fp=document.getElementById("filePicker");
  fp.accept=accept; closeModal(); fp.click();
}
function openImport(){
  modal(`<h3 style="margin-top:0;font-size:24px">Import Books</h3>
  <ol class="import-steps">
    <li>Tap your book type below.</li>
    <li>Choose one book or many books from your phone storage.</li>
    <li>They open inside Afghan Reader and stay on this phone — no other reader needed.</li>
  </ol>
  <div class="import-grid">
    <button class="import-card" onclick="pickFiles('.pdf')">
      ${formatIcon("pdf")}<span class="ic-t">PDF Books — many at once</span>
      <span class="ic-d">Own PDF reader · real cover from page 1 · tap a word for its meaning</span></button>
    <button class="import-card" onclick="pickFiles('.epub')">
      ${formatIcon("epub")}<span class="ic-t">ePUB Books — many at once</span>
      <span class="ic-d">Beautiful reflow reader · chapters, font & theme control · tap a word for its meaning</span></button>
    <button class="import-card" onclick="pickFiles('.txt')">
      ${formatIcon("epub")}<span class="ic-t">TXT Books</span>
      <span class="ic-d">Plain text books · big readable text · tap a word for its meaning</span></button>
    <button class="import-card" onclick="pickFiles('.pdf,.epub,.txt,.docx,.mobi,.azw3,.mp3,.m4a,.m4b,.ogg,.wav')">
      ${formatIcon("pdf")}<span class="ic-t">All book types</span>
      <span class="ic-d">PDF, ePUB, TXT, DOCX, MOBI — mixed together, many at once</span></button>
  </div>`);
}

async function loadDemo(){try{await api("/api/demo/load",{method:"POST",body:{}});await loadAll();render();toast("Demonstration books loaded")}catch(e){toast(e.message)}}

const SHELF_RULES=[
 ["Design",/thinking with type|design|typograph|typeface|graphic|branding|logo|illustration|photoshop|figma|ux design|ui design|layout/],
 ["Computer Science",/programming|python|javascript|computer|coding|software|algorithm|data science|machine learning|artificial intelligence|web development|java|c\+\+|developer|hacking|database/],
 ["Personal Development",/habit|ikigai|self-help|self help|productivity|motivation|mindset|discipline|atomic habits|deep work|success|focus|happiness|longevity|purpose/],
 ["Business",/business|marketing|entrepreneur|startup|management|finance|investing|investment|sales|leadership|economics|money|rich dad/],
 ["Psychology",/psychology|cognitive|behaviour|behavior|therapy|brain|mental health|emotional intelligence/],
 ["Philosophy",/philosophy|stoic|ethics|plato|aristotle|existential|meditations/],
 ["Science",/science|physics|chemistry|biology|astronomy|mathematics|evolution|universe|quantum|cosmos/],
 ["History",/history|historical|ancient|empire|civilization|civilisation|world war/],
 ["English Learning",/english grammar|vocabulary|language learning|learn english|dictionary|essential english/],
 ["Religion",/islam|quran|qur'an|religion|spiritual|prophet|hadith/],
 ["Health",/health|fitness|nutrition|medicine|medical|yoga|diet/],
 ["Poetry",/poetry|poems|poet|ghazal|verses|divan/],
 ["Children",/children|kids|picture book|fairy tale/],
 ["Biography",/biography|memoir|autobiography/],
 ["Audiobooks",/audiobook/],
 ["Fiction",/novel|fiction|fantasy|mystery|romance|thriller|adventure|stories|tale/]];
function suggestShelfName(...texts){
  const hay=texts.map(t=>String(t||"")).join(" ").toLowerCase();
  for(const [name,pat] of SHELF_RULES)if(pat.test(hay))return name;
  return null;
}
async function tickSuggestedShelf(...texts){
  const name=suggestShelfName(...texts);if(!name)return null;
  try{
    if(!shelves.some(s=>s.name===name)){
      const d=await api("/api/shelves",{method:"POST",body:{name}});
      if(d.shelves)shelves=d.shelves;
    }
    const box=document.getElementById("e_shelves_box");if(!box)return name;
    let cb=[...box.querySelectorAll("input")].find(x=>x.value===name);
    if(!cb){
      const lab=document.createElement("label");lab.className="chip";
      lab.innerHTML=`<input type="checkbox" class="e_shelf" value="${esc(name)}"> ${esc(name)}`;
      box.appendChild(lab);cb=lab.querySelector("input");
    }
    cb.checked=true;
    return name;
  }catch(e){return null}
}
function addShelf(){
  modal(`<h3 style="margin-top:0">New shelf</h3>
  <p class="muted">Give your shelf a name, for example: Design, Business, Poetry</p>
  <label class="f">Shelf name</label>
  <input class="input" id="ns_name" placeholder="Design" autocomplete="off"
    onkeydown="if(event.key==='Enter'){event.preventDefault();createShelf()}">
  <div style="display:flex;gap:10px;margin-top:18px">
  <button class="btn" onclick="createShelf()">Create shelf</button>
  <button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
  setTimeout(()=>document.getElementById("ns_name")?.focus(),60);
}
async function createShelf(){
  const name=(document.getElementById("ns_name")?.value||"").trim();
  if(!name){toast("Write a shelf name first");return}
  try{
    const d=await api("/api/shelves",{method:"POST",body:{name}});
    if(d.shelves)shelves=d.shelves;
    await loadBooks();closeModal();render();toast("Shelf created: "+name);
  }catch(e){toast(e.message||"Could not create shelf")}
}
async function createShelfInline(prefix){
  const inp=document.getElementById(prefix+"_new_shelf");
  const name=(inp?.value||"").trim();
  if(!name){toast("Write a shelf name first");return}
  try{
    const d=await api("/api/shelves",{method:"POST",body:{name}});
    if(d.shelves)shelves=d.shelves;
    const box=document.getElementById(prefix+"_shelves_box");
    if(box&&![...box.querySelectorAll("input")].some(x=>x.value===name)){
      const lab=document.createElement("label");lab.className="chip";
      if(prefix==="sp"||prefix==="bulk"){lab.style.justifyContent="flex-start";lab.style.padding="11px 14px"}
      lab.innerHTML=`<input type="checkbox" class="${prefix}_shelf" value="${esc(name)}" checked> ${esc(name)}`;
      box.appendChild(lab);
    }else if(box){
      box.querySelectorAll("input").forEach(x=>{if(x.value===name)x.checked=true});
    }
    if(inp)inp.value="";
    toast("Shelf created: "+name);
  }catch(e){toast(e.message||"Could not create shelf")}
}
function newShelfRow(prefix){
  return `<div style="display:flex;gap:8px;margin-top:10px">
    <input class="input" id="${prefix}_new_shelf" placeholder="New shelf name, for example: Design" autocomplete="off"
      onkeydown="if(event.key==='Enter'){event.preventDefault();createShelfInline('${prefix}')}">
    <button class="btn ghost" type="button" onclick="createShelfInline('${prefix}')">＋ Add shelf</button></div>`;
}
/* ---------- modals + Octary-style book detail panel ---------- */
function modal(html,wide=false){
  closeModal();closeDetail();
  const o=document.createElement("div");o.className="overlay";o.id="overlay";
  o.innerHTML=`<div class="modal ${wide?"wide":""}">${html}</div>`;
  o.onclick=e=>{if(e.target===o)closeModal()};
  document.body.appendChild(o);applyLanguage();
}
function closeModal(){$("#overlay")?.remove()}
function closeDetail(){$("#detailPanel")?.remove();$("#panelOverlay")?.remove()}
async function openDetail(id){
  const b=books.find(x=>x.id===id)||(await api(`/api/books/${id}`)).book;
  const notes=(await api(`/api/books/${id}/notes`)).notes;
  closeDetail();
  const ov=document.createElement("div");ov.className="panel-overlay";ov.id="panelOverlay";
  ov.onclick=closeDetail;document.body.appendChild(ov);
  const p=document.createElement("aside");p.className="detail-panel";p.id="detailPanel";
  const meta=[["Format",b.format.toUpperCase()],
    ["Pages / chapters",b.pages||"—"],["File size",fmtSize(b.file_size)],
    ["Genre",b.genre||"—"],["Publisher",b.publisher||"—"],["Year",b.year||"—"],
    ["ISBN",b.isbn||"—"],["Language",b.language||"—"],
    ["Added",(b.added_at||"").slice(0,10)||"—"],
    ["Last opened",(b.last_opened||"").slice(0,10)||"Never"]];
  p.innerHTML=`
    <div style="display:flex;justify-content:flex-end;margin-bottom:8px">
      <button class="dots-btn inline" title="Book menu" aria-label="Book menu"
        onclick="openBookMenu(event,${b.id})">⋯</button>
      <button class="btn ghost small" onclick="closeDetail()">Close ✕</button></div>
    <div class="detail-top">
      <div class="detail-cover"><div class="cover-wrap">${coverHtml(b)}
        ${Math.round(b.progress||0)>0?`<div class="cover-progress"><i style="width:${Math.round(b.progress)}%"></i></div>`:""}
      </div></div>
      <div style="flex:1;min-width:220px">
        <h2>${esc(b.title)}</h2>
        <div class="detail-author">${esc(b.author||"Unknown author")}</div>
        <div style="font-size:22px;margin:12px 0 2px">${[1,2,3,4,5].map(n=>
          `<span style="cursor:pointer;color:${n<=b.rating?"#f2b04e":"var(--faint)"}" onclick="setRating(${b.id},${n})">★</span>`).join("")}</div>
        <div style="margin:12px 0">${b.shelves.map(s=>`<span class="chip">${esc(s)}</span>`).join("")}
          ${b.genre&&!b.shelves.includes(b.genre)?`<span class="chip">${esc(b.genre)}</span>`:""}</div>
        <div class="progress"><i style="width:${Math.round(b.progress||0)}%"></i></div>
        <div class="small muted" style="margin:7px 0 16px">${Math.round(b.progress||0)}% read · ${esc(statusLabel(b.status))}</div>
        <button class="btn" style="width:100%;padding:13px" onclick="closeDetail();openReader(${b.id})">
          ${b.progress>0?"Continue Reading":"Read"}</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
          <button class="btn ghost small" onclick="toggleFav(${b.id});closeDetail()">${b.favorite?"♥ Favorite":"♡ Favorite"}</button>
          <button class="btn ghost small" onclick="editBook(${b.id})">Edit</button>
          <button class="btn ghost small" onclick="openBookSummary(${b.id})">📝 Summary</button>
          <button class="btn ghost small" onclick="openAskBook(${b.id})">💬 Ask</button>
          <button class="btn ghost small" onclick="openBookAi(${b.id},'chapter-summary')">📑 Chapter summary</button>
          <button class="btn ghost small" onclick="openBookAi(${b.id},'flashcards')">🃏 Flashcards</button>
          <button class="btn ghost small" onclick="openBookAi(${b.id},'quiz')">❓ Quiz</button>
          <button class="btn ghost small" onclick="openBookAi(${b.id},'reading-plan')">🗓 Reading plan</button>
          <button class="btn ghost small" onclick="downloadBook(${b.id})">Download</button>
          <button class="btn ghost small" onclick="shareBook(${b.id})">Share</button>
          <button class="btn ghost small" onclick="exportNotes(${b.id},'md')">Export notes</button>
          <button class="btn danger small" onclick="deleteBook(${b.id})">Delete</button>
        </div>
      </div>
    </div>
    <label class="f">Reading status</label>
    <div class="seg">${["want","reading","completed"].map(s=>
      `<button class="${b.status===s?"active":""}" onclick="setStatus(${b.id},'${s}')">${statusLabel(s)}</button>`).join("")}</div>
    ${b.description?`<div class="sec-title" style="margin-top:26px"><h3>About this book</h3><div class="rule"></div></div>
      <p style="line-height:1.7;color:var(--muted)">${esc(b.description)}</p>`:""}
    <div class="meta-rows">${meta.map(([k,v])=>`<div class="mr"><span class="mk">${k}</span><span>${esc(v)}</span></div>`).join("")}</div>
    <div class="sec-title"><h3>Notes & Highlights (${notes.length})</h3><div class="rule"></div></div>
    ${notes.length?notes.map(n=>`<div class="note-item"><b>${esc(n.kind)}</b>
      <span class="muted small">${n.page?"page "+n.page:n.chapter?"chapter "+(n.chapter+1):""} · ${esc(n.created_at)}</span>
      ${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:""}<div>${esc(n.text)}</div>
      <button class="btn ghost small" style="margin-top:8px" onclick="deleteNote(${n.id},${b.id})">Delete</button></div>`).join("")
      :`<p class="muted">No notes yet. Open the book, select text, and save a highlight or note.</p>`}`;
  document.body.appendChild(p);applyLanguage();
}
async function setStatus(id,s){const was=(books.find(x=>x.id===id)||{}).status==="completed";
  await api(`/api/books/${id}/update`,{method:"POST",body:{status:s,progress:s==="completed"?100:undefined}});
  await loadAll();closeDetail();render();if(s==="completed")maybeCelebrate(id,was)}
async function setRating(id,n){await api(`/api/books/${id}/update`,{method:"POST",body:{rating:n}});await loadBooks();openDetail(id)}
async function deleteNote(id,bookId){await api(`/api/notes/${id}/delete`,{method:"POST",body:{}});openDetail(bookId)}
async function downloadBook(id){const b=books.find(x=>x.id===id);downloadBlob(await apiBlob(`/api/books/${id}/download`),b.file_name)}
async function exportNotes(id,fmt){const b=books.find(x=>x.id===id);downloadBlob(await apiBlob(`/api/books/${id}/export_notes?format=${fmt}`),b.title+"-notes."+fmt)}
function deleteBook(id){removeBook(id)}
/* ---------- Edit book + ✨ auto-fill (write the name, form fills itself) ---------- */
let editCandidates=[],editCoverUrl="",editCoverBookId=null,editSuggestTimer=null,editSearchSeq=0;
function editBook(id){
  const b=books.find(x=>x.id===id);
  editCandidates=[];editCoverUrl="";editCoverBookId=null;
  modal(`<h2 style="margin-top:0">Edit book</h2>
  <div class="autofill-bar">
    <button class="btn" id="e_autofill" onclick="autofillBook(true)">✨ Fill automatically</button>
    <span class="small muted">Write the book name, then press this button. Author, year, description and cover fill for you. Needs internet for new books; free books and your library work offline.</span>
  </div>
  <div id="e_candidates"></div>
  <div class="form-grid">
    <div><label class="f">Title</label><input class="input" id="e_title" value="${esc(b.title)}" oninput="scheduleAutofill()"></div>
    <div><label class="f">Author</label><input class="input" id="e_author" value="${esc(b.author)}" oninput="scheduleAutofill()"></div>
    <div><label class="f">Genre</label><input class="input" id="e_genre" value="${esc(b.genre)}" placeholder="Business, Fiction…"></div>
    <div><label class="f">Language</label><input class="input" id="e_language" value="${esc(b.language)}"></div>
    <div><label class="f">Publisher</label><input class="input" id="e_publisher" value="${esc(b.publisher)}"></div>
    <div><label class="f">Year</label><input class="input" id="e_year" value="${esc(b.year)}"></div>
    <div><label class="f">ISBN</label><input class="input" id="e_isbn" value="${esc(b.isbn)}" oninput="scheduleAutofill()"></div>
    <div><label class="f">Own cover image</label><input class="input" type="file" id="e_cover" accept="image/*">
      <div id="e_cover_note" class="small muted"></div></div>
  </div>
  <label class="f">Description</label><textarea class="input" id="e_description" rows="3">${esc(b.description)}</textarea>
  <label class="f">Shelves</label>
  <div id="e_shelves_box">${shelves.map(s=>`<label class="chip"><input type="checkbox" class="e_shelf" value="${esc(s.name)}" ${b.shelves.includes(s.name)?"checked":""}> ${esc(s.name)}</label>`).join("")}</div>
  ${newShelfRow("e")}
  <div style="display:flex;gap:10px;margin-top:22px"><button class="btn" onclick="saveBook(${id})">Save</button>
  <button class="btn ghost" onclick="closeModal();openDetail(${id})">Cancel</button></div>`);
  if(!b.shelves.length)tickSuggestedShelf(b.genre,b.title,b.author);
}
function scheduleAutofill(){
  clearTimeout(editSuggestTimer);
  editSuggestTimer=setTimeout(()=>autofillBook(false),900);
}
async function autofillBook(manual){
  const title=($("#e_title")?.value||"").trim(),author=($("#e_author")?.value||"").trim(),
        isbn=($("#e_isbn")?.value||"").replace(/[^0-9Xx]/g,"");
  const box=$("#e_candidates");if(!box)return;
  if(title.length<3&&isbn.length<10){
    if(manual)toast("Write the book name first, then press Fill automatically.");
    return;
  }
  const seq=++editSearchSeq;
  box.innerHTML=`<p class="small muted" style="margin:10px 0">Searching for this book…</p>`;
  const btn=$("#e_autofill");if(btn)btn.disabled=true;
  try{
    const d=await api("/api/metadata/search?title="+encodeURIComponent(title)+
      "&author="+encodeURIComponent(author)+"&isbn="+encodeURIComponent(isbn));
    if(seq!==editSearchSeq||!$("#e_candidates"))return;
    editCandidates=d.candidates||[];
    box.innerHTML=(d.message?`<p class="small muted" style="margin:10px 0">${esc(d.message)}</p>`:"")+
      (editCandidates.length?`<div class="cand-list">${editCandidates.map((cand,i)=>`
        <button type="button" class="cand-card" onclick="applyCandidate(${i})">
          ${cand.cover_url?`<img src="${esc(cand.cover_url)}" alt="" loading="lazy" onerror="this.remove()">`
                           :`<span class="cand-nocover">${esc((cand.title||"?").slice(0,1))}</span>`}
          <span class="cand-text"><b>${esc(cand.title)}</b>
            <span>${esc(cand.author||"Unknown author")}${cand.year?" · "+esc(cand.year):""}</span>
            <span class="cand-source">${esc(cand.source||"")}${cand.genre?" · "+esc(cand.genre):""}</span>
          </span>
        </button>`).join("")}</div>`:"");
    if(typeof applyLanguage==="function")applyLanguage();
  }catch(e){
    if(seq!==editSearchSeq)return;
    box.innerHTML=`<p class="small" style="margin:10px 0">Could not search now. Connect to internet and press Fill automatically again. You can still write the form yourself.</p>`;
    if(manual)toast(e.message||"Could not search now.");
  }finally{
    const b2=$("#e_autofill");if(b2)b2.disabled=false;
  }
}
function applyCandidate(i){
  const cand=editCandidates[i];if(!cand)return;
  const set=(id,v)=>{const el=$(id);if(el&&v)el.value=v};
  set("#e_title",cand.title);set("#e_author",cand.author);set("#e_genre",cand.genre);
  set("#e_language",cand.language);set("#e_publisher",cand.publisher);set("#e_year",cand.year);
  set("#e_isbn",cand.isbn);set("#e_description",cand.description);
  editCoverUrl=cand.cover_url||"";editCoverBookId=cand.cover_book_id||null;
  (cand.shelves||[]).forEach(n=>{const cb=$$(".e_shelf").find(x=>x.value===n);if(cb)cb.checked=true});
  const note=$("#e_cover_note");
  if(note)note.innerHTML=editCoverUrl
    ?`<img src="${esc(editCoverUrl)}" alt="" style="width:44px;height:64px;object-fit:cover;border-radius:6px;vertical-align:middle;margin:6px 8px 0 0" onerror="this.remove()">Cover found — it will be saved with the book.`
    :"";
  $$(".cand-card").forEach((el,j)=>el.classList.toggle("picked",j===i));
  tickSuggestedShelf(cand.genre,(cand.subjects||[]).join(" "),cand.title,cand.author,cand.description).then(n=>{
    toast(n?`Form filled · shelf “${n}” ticked for you. Check, then press Save.`
           :"Form filled. Check it, then press Save.")});
}
async function saveBook(id){
  const body={title:$("#e_title").value,author:$("#e_author").value,genre:$("#e_genre").value,
    language:$("#e_language").value,publisher:$("#e_publisher").value,year:$("#e_year").value,
    isbn:$("#e_isbn").value,description:$("#e_description").value,
    shelves:$$(".e_shelf:checked").map(x=>x.value)};
  const f=$("#e_cover").files[0];
  if(f){body.cover_data=await new Promise(res=>{const r=new FileReader();r.onload=()=>res(r.result);r.readAsDataURL(f)})}
  else if(editCoverBookId){body.cover_from_book_id=editCoverBookId}
  else if(editCoverUrl){body.cover_url=editCoverUrl;body.cover_source="online"}
  try{
    await api(`/api/books/${id}/update`,{method:"POST",body});
  }catch(e){
    if(body.cover_url){ /* cover download failed: save the text fields anyway */
      delete body.cover_url;delete body.cover_source;
      await api(`/api/books/${id}/update`,{method:"POST",body});
      toast("Book saved, but the cover could not be downloaded.");
      await loadBooks();closeModal();openDetail(id);return;
    }
    throw e;
  }
  await loadBooks();closeModal();toast("Book saved");openDetail(id);
}
/* ---------- Reader: sepia two-page, TOC / bookmarks / notes panels ---------- */
async function openReader(id){
  const b=books.find(x=>x.id===id);if(!b)return;
  toast("Opening book…");
  let content;
  try{content=await api(`/api/books/${id}/content`)}catch(e){return toast(e.message)}
  const prefs=JSON.parse(localStorage.getItem("lumen_reader")||"{}");
  readerState={book:b,content,chapter:b.position?.chapter||0,page:b.position?.page||1,
    font:prefs.font||19,family:prefs.family||"Georgia,serif",spacing:prefs.spacing||1.8,
    para:prefs.para??1.05,align:prefs.align||"justify",mode:prefs.mode||"scroll",
    scrollFrac:b.position?.scroll||0,pageIdx:0,showAa:false,searchQ:"",searchHits:null,
    margin:prefs.margin||740,rtheme:prefs.rtheme||"sepia",two:prefs.two||false,
    showToc:false,showNotes:false,showThumbs:false,started:Date.now(),notes:[],
    pdf:{mode:prefs.pdfMode||"scroll",zoom:prefs.pdfZoom||"fit-width",rotation:0,outline:[],searchQ:""}};
  readerState.notes=(await api(`/api/books/${id}/notes`)).notes;
  renderReader();
  clearInterval(timerInt);
  timerInt=setInterval(()=>{const el=$("#readTimer");if(el&&readerState){const s=Math.floor((Date.now()-readerState.started)/1000);
    el.textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`}},1000);
}
function saveReaderPrefs(){const r=readerState;localStorage.setItem("lumen_reader",JSON.stringify(
  {font:r.font,family:r.family,spacing:r.spacing,para:r.para,align:r.align,mode:r.mode,
   margin:r.margin,rtheme:r.rtheme,two:r.two,
   pdfMode:r.pdf?.mode,pdfZoom:r.pdf?.zoom}))}
async function saveProgress(){
  const r=readerState;if(!r)return;const b=r.book;let prog=b.progress||0;
  if(r.content.kind==="chapters"&&r.content.chapters.length){
    const ws=r.content.chapters.map(x=>x.words||Math.max(1,(x.html||"").length/6));
    const total=ws.reduce((a,x)=>a+x,0)||1;
    const before=ws.slice(0,r.chapter).reduce((a,x)=>a+x,0);
    prog=Math.min(100,Math.round(((before+(ws[r.chapter]||0)*(r.scrollFrac||0))/total)*100));
    if(r.chapter>=r.content.chapters.length-1&&(r.scrollFrac||0)>0.97)prog=100;
  }
  if(r.content.kind==="pdf"&&r.content.pages)prog=Math.round((r.page/r.content.pages)*100);
  const wasDone=(b.progress||0)>=100||b.status==="completed";
  prog=Math.max(b.progress||0,prog); /* just opening/closing never loses progress */
  await api(`/api/books/${b.id}/update`,{method:"POST",body:{progress:prog,
    status:prog>=100?"completed":"reading",position:{chapter:r.chapter,page:r.page,scroll:r.scrollFrac||0}}}).catch(()=>{});
  b.progress=prog;
  if(prog>=100&&!wasDone){b.status="completed";maybeCelebrate(b.id,false)}
}
async function closeReader(){
  stopReadAloud();
  const r=readerState;clearInterval(timerInt);PdfReader.destroy();
  if(r){const mins=(Date.now()-r.started)/60000;
    if(mins>0.2)await api("/api/session",{method:"POST",body:{book_id:r.book.id,minutes:Math.round(mins*10)/10,
      pages:r.content.kind==="pdf"?1:0}}).catch(()=>{});
    await saveProgress()}
  readerState=null;$("#reader")?.remove();await loadAll();render();
}
function readerHintHtml(){
  if(localStorage.getItem("afghan_tap_hint")==="done")return "";
  return `<div class="reader-hint"><span>Tap any word for its meaning in English, پښتو and اردو.</span>
    <button onclick="localStorage.setItem('afghan_tap_hint','done');this.parentElement.remove()" aria-label="Close hint">✕</button></div>`;
}
function renderReader(){
  const r=readerState,b=r.book,c=r.content;
  const _t=$("#toast");if(_t)_t.classList.remove("show");
  $("#reader")?.remove();
  const el=document.createElement("div");el.className="reader";el.id="reader";el.dataset.rtheme=r.rtheme;
  let body="";
  if(c.kind==="pdf"){
    body=`<div class="reader-body">
      ${r.showToc?tocPanelHtml():""}
      ${r.showThumbs?`<aside class="pdf-thumbs" id="pdfThumbs"></aside>`:""}
      <div class="pdf-scroll" id="pdfScroll"><div id="pdfRoot"></div></div>
      ${r.showNotes?notesPanelHtml():""}</div>`;
  }else if(c.kind==="chapters"){
    const ch=c.chapters[Math.min(r.chapter,c.chapters.length-1)]||{title:"",html:"<p>No readable text found.</p>"};
    const pct=Math.round(b.progress||0);
    body=`<div class="reader-body">
      ${r.showToc?tocPanelHtml():""}
      ${r.searchHits?searchPanelHtml():""}
      <div class="page-wrap ${r.mode==="page"?"page-mode":""}" id="pageWrap">
        <div class="page-clip" id="pageClip" style="max-width:${r.two?1160:r.margin}px">
        <div class="page ${r.two&&r.mode!=="page"?"two":""}" id="pageText"
        style="filter:brightness(${(r.bright||100)/100});font-size:${r.font}px;font-family:${r.family};line-height:${r.spacing};max-width:${r.two?1160:r.margin}px;--para:${r.para}em;--align:${r.align}">
        <h2>${esc(ch.title)}</h2>${stripDupHeading(ch)}</div></div>
        <div class="reader-foot">
          ${r.mode==="page"
            ?`<button class="btn ghost" onclick="readerPage(-1)">← Previous page</button>
              <span class="muted" id="pageLabel">Page 1</span>
              <button class="btn" onclick="readerPage(1)">Next page →</button>`
            :`<button class="btn ghost" onclick="gotoChapter(${r.chapter-1})" ${r.chapter<=0?"disabled":""}>← Previous chapter</button>
              <span class="muted">Chapter ${r.chapter+1} / ${c.chapters.length}</span>
              <button class="btn" onclick="gotoChapter(${r.chapter+1})" ${r.chapter>=c.chapters.length-1?"disabled":""}>Next chapter →</button>`}
        </div>
        <div class="reader-progress"><i id="readerProgBar" style="width:${pct}%"></i></div>
        <div class="reader-prog-label" id="readerProgLabel">${esc(b.format.toUpperCase())} · Chapter ${r.chapter+1} of ${c.chapters.length} · ${pct}% read</div>
      </div>
      ${r.showNotes?notesPanelHtml():""}</div>`;
  }else if(c.kind==="audio"){
    body=`<div class="reader-body"><div class="page-wrap">${audioPlayerHtml(b)}</div></div>`;
  }else{
    body=`<div class="reader-body"><div class="page-wrap"><div class="card" style="max-width:640px;margin:40px auto">
      <h3>${esc(b.title)}</h3><p>${esc(c.message||"This format cannot be read here yet.")}</p>
      <button class="btn" onclick="downloadBook(${b.id})">Download original file</button></div></div></div>`;
  }
  el.innerHTML=`<div class="reader-bar">
    <button class="btn small r-back" onclick="closeReader()" aria-label="Back to Library">←<span class="r-back-label"> Library</span></button>
    <span class="r-title">${esc(b.title)}</span>
    <span id="readTimer" class="small r-timer" style="color:#a08b6d">0:00</span><span style="flex:1"></span>
    ${c.kind==="chapters"?`<button class="btn small r-font" onclick="readerFont(-1)" aria-label="Smaller text">A−</button>
    <button class="btn small r-font" onclick="readerFont(1)" aria-label="Bigger text">A+</button>`:""}
    ${c.kind==="pdf"?`<button class="btn small" onclick="pdfPage(-1)" aria-label="Previous page">←</button>
      <button class="btn small" onclick="pdfPage(1)" aria-label="Next page">→</button>
      <button class="btn small" onclick="PdfReader.setZoom('out')" aria-label="Zoom out">−</button>
      <span class="small desk-only" id="pdfZoomLabel"></span>
      <button class="btn small" onclick="PdfReader.setZoom('in')" aria-label="Zoom in">+</button>`:""}
    <button class="btn small ${ttsOn?"on":""}" id="ttsBtn" onclick="toggleReadAloud()"
      aria-label="Read aloud">${ttsOn?"■ Stop":"▶ Listen"}</button>
    <button class="btn small ${r.showToc?"on":""}" onclick="readerState.showToc=!readerState.showToc;renderReader()">Contents</button>
    <button class="btn small ${r.showNotes?"on":""}" onclick="readerState.showNotes=!readerState.showNotes;renderReader()">Notes (${r.notes.length})</button>
    <button class="btn small m-only ${r.showMore?"on":""}" onclick="readerState.showMore=!readerState.showMore;renderReader()" aria-label="More reading tools">⋯</button>
    <div class="reader-more ${r.showMore?"open":""}">
    ${c.kind==="chapters"?`<button class="btn small ${r.showAa?"on":""}" onclick="readerState.showAa=!readerState.showAa;renderReader()" title="Reading settings">Aa</button>
    <span class="pdf-search"><input id="epubSearchInput" placeholder="Search in book…" value="${esc(r.searchQ||"")}"
      onkeydown="if(event.key==='Enter')searchInBook(this.value)">
      <button class="btn small" onclick="searchInBook(document.getElementById('epubSearchInput').value)">Search</button></span>`:""}
    ${c.kind==="pdf"?`<span class="small r-pagebox">Page <input id="pdfPageInput" type="number" min="1" value="${r.page}" style="width:58px"
        onchange="pdfGoto(this.value)"> / <span id="pdfTotal">${c.pages||"?"}</span></span>
      <button class="btn small ${r.showThumbs?"on":""}" onclick="readerState.showThumbs=!readerState.showThumbs;renderReader()">Pages</button>
      <button class="btn small" data-pdfmode="scroll" onclick="PdfReader.setMode('scroll')">Scroll</button>
      <button class="btn small" data-pdfmode="single" onclick="PdfReader.setMode('single')">One page</button>
      <button class="btn small" data-pdfmode="two" onclick="PdfReader.setMode('two')">Two pages</button>
      <button class="btn small" onclick="PdfReader.setZoom('fit-page')">Fit page</button>
      <button class="btn small" onclick="PdfReader.setZoom('fit-width')">Fit width</button>
      <button class="btn small" onclick="PdfReader.rotate()" title="Rotate view">⟳</button>
      <span class="pdf-search"><input id="pdfSearchInput" placeholder="Search in book…"
        onkeydown="if(event.key==='Enter')PdfReader.search(this.value)">
        <button class="btn small" onclick="PdfReader.search(document.getElementById('pdfSearchInput').value)">Search</button>
        <button class="btn small" onclick="PdfReader.nextHit(-1)">↑</button>
        <button class="btn small" onclick="PdfReader.nextHit(1)">↓</button>
        <span class="small" id="pdfSearchCount"></span></span>`:""}
    <select onchange="readerState.rtheme=this.value;saveReaderPrefs();renderReader()" title="Reading theme">
      ${[["sepia","Sepia"],["light","Light"],["dark","Dark"]].map(([v,l])=>`<option value="${v}" ${r.rtheme===v?"selected":""}>${l}</option>`).join("")}</select>
    ${c.kind==="chapters"?`<button class="btn small ${r.showTts?"on":""}" onclick="readerState.showTts=!readerState.showTts;renderReader()">🎧 Listen</button>`:""}
    <button class="btn small" onclick="addBookmark()">Bookmark</button>
    <button class="btn small" onclick="highlightSelection()">Highlight</button>
    <button class="btn small" onclick="openAskBook(${b.id})" title="Ask a question about this book (Offline AI)">💬 Ask</button>
    <button class="btn small" onclick="readerAi('explain')" title="Select a paragraph, then explain it simply">🔍 Explain</button>
    <button class="btn small" onclick="readerAi('translate')" title="Select a paragraph, then translate it">🌐 Translate</button>
    <button class="btn small" onclick="readerAi('chapter-summary')" title="Summarize this chapter (Offline AI)">📑 Chapter summary</button>
    <button class="btn small desk-only" onclick="document.getElementById('reader').requestFullscreen?.()">Full screen</button>
    </div>
  </div>${readerHintHtml()}${c.kind==="chapters"&&r.showAa?aaPanelHtml():""}${body}`;
  document.body.appendChild(el);applyLanguage();
  if(c.kind==="pdf"){PdfReader.mount();
    document.querySelectorAll("[data-pdfmode]").forEach(b=>b.classList.toggle("on",b.dataset.pdfmode===r.pdf.mode))}
  if(c.kind==="chapters")setupChapterReader();
  if(c.kind==="audio")setupAudio();
  if(c.kind==="chapters"&&r.showTts)ttsRefresh();
}
function stripDupHeading(ch){
  /* Many ePUBs repeat the chapter title as their first heading; show it once. */
  return (ch.html||"").replace(/^\s*<h[12][^>]*>([\s\S]*?)<\/h[12]>\s*/i,(m,inner)=>{
    const txt=inner.replace(/<[^>]+>/g,"").trim().toLowerCase();
    return txt&&txt===(ch.title||"").trim().toLowerCase()?"":m;});
}
function tocPanelHtml(){
  const r=readerState,c=r.content;
  const marks=r.notes.filter(n=>n.kind==="bookmark");
  return `<aside class="toc" id="tocPanel"><button class="panel-x m-only" aria-label="Close Contents"
    onclick="readerState.showToc=false;renderReader()">✕</button><h3>Table of Contents</h3>
    ${c.kind==="chapters"
      ?c.chapters.map((x,i)=>`<button class="${i===r.chapter?"active":""}" onclick="gotoChapter(${i})">${i+1}. ${esc(x.title)}</button>`).join("")
      :(r.pdf.outline&&r.pdf.outline.length
        ?r.pdf.outline.map(o=>`<button style="padding-inline-start:${14+o.depth*16}px"
            class="${o.page===r.page?"active":""}" onclick="PdfReader.goto(${o.page})">${esc(o.title)}
            <span class="muted small">· ${o.page}</span></button>`).join("")
        :`<p class="muted small">This PDF has no contents list inside it. Use the Pages thumbnails or the page box above.</p>`)}
    ${marks.length?`<h3 style="margin-top:22px">Bookmarks</h3>${marks.map(n=>
      `<button onclick="gotoMark(${n.chapter||0},${n.page||1})">${n.page?"Page "+n.page:"Chapter "+((n.chapter||0)+1)} · ${esc((n.created_at||"").slice(0,10))}</button>`).join("")}`:""}
  </aside>`;
}
function gotoMark(chapter,page){
  const r=readerState;
  if(r.content.kind==="pdf"){PdfReader.goto(Math.max(1,page))}
  else gotoChapter(Math.max(0,Math.min(chapter,r.content.chapters.length-1)));
}
function pdfPage(d){PdfReader.goto(readerState.page+d)}
function pdfGoto(v){PdfReader.goto(Math.max(1,parseInt(v)||1))}
function readerFont(d){readerState.font=Math.max(13,Math.min(30,readerState.font+d));saveReaderPrefs();renderReader()}
function gotoChapter(i){stopReadAloud();const r=readerState;if(i<0||i>=r.content.chapters.length)return;
  r.chapter=i;r.scrollTop=0;r.scrollFrac=0;r.pageIdx=0;renderReader();saveProgress()}

function aaPanelHtml(){
  const r=readerState;
  const sel=(label,inner)=>`<label class="aa-field"><span>${label}</span>${inner}</label>`;
  const opts=(list,cur)=>list.map(([v,l])=>`<option value="${v}" ${String(cur)===String(v)?"selected":""}>${l}</option>`).join("");
  return `<div class="aa-panel">
    <div class="aa-group"><span class="aa-label">Text size</span>
      <button class="btn small" onclick="readerFont(-1)">A−</button>
      <span class="aa-val">${r.font}</span>
      <button class="btn small" onclick="readerFont(1)">A+</button></div>
    ${sel("Font",`<select onchange="readerState.family=this.value;saveReaderPrefs();renderReader()">
      ${opts([["Georgia,serif","Serif"],["'Segoe UI',sans-serif","Sans"],["'Courier New',monospace","Mono"],["'Times New Roman',serif","Times"]],r.family)}</select>`)}
    ${sel("Line spacing",`<select onchange="readerState.spacing=parseFloat(this.value);saveReaderPrefs();renderReader()">
      ${opts([[1.4,"Tight"],[1.65,"Cozy"],[1.8,"Normal"],[2.05,"Wide"],[2.3,"Extra wide"]],r.spacing)}</select>`)}
    ${sel("Paragraph space",`<select onchange="readerState.para=parseFloat(this.value);saveReaderPrefs();renderReader()">
      ${opts([[0,"None"],[0.6,"Small"],[1.05,"Normal"],[1.6,"Large"]],r.para)}</select>`)}
    ${sel("Margins",`<select onchange="readerState.margin=parseInt(this.value);saveReaderPrefs();renderReader()">
      ${opts([[560,"Wide margins"],[680,"Normal"],[740,"Comfortable"],[880,"Narrow margins"]],r.margin)}</select>`)}
    ${sel("Alignment",`<select onchange="readerState.align=this.value;saveReaderPrefs();renderReader()">
      ${opts([["justify","Justified"],["left","Left"],["center","Center"]],r.align)}</select>`)}
    <div class="aa-group"><span class="aa-label">Font size ${r.font}</span>
      <input type="range" min="14" max="30" step="1" value="${r.font}" aria-label="Font size"
        oninput="readerState.font=parseInt(this.value);saveReaderPrefs();renderReader()"></div>
    <div class="aa-group"><span class="aa-label">Brightness</span>
      <input type="range" min="55" max="110" step="5" value="${r.bright||100}" aria-label="Brightness"
        oninput="readerState.bright=parseInt(this.value);saveReaderPrefs();const pg=document.getElementById('pageText');if(pg)pg.style.filter='brightness('+(this.value/100)+')'"></div>
    <div class="aa-group"><span class="aa-label">Reading theme</span>
      <div class="theme-chips">${[["sepia","Sepia"],["light","Light"],["dark","Dark"]].map(([v,l])=>
        `<button class="theme-chip ${v} ${r.rtheme===v?"on":""}" onclick="readerState.rtheme='${v}';saveReaderPrefs();renderReader()">${l}</button>`).join("")}</div></div>
    <div class="aa-group"><span class="aa-label">Reading mode</span>
      <button class="btn small ${r.mode==="scroll"?"on":""}" onclick="readerState.mode='scroll';saveReaderPrefs();renderReader()">Scroll</button>
      <button class="btn small ${r.mode==="page"?"on":""}" onclick="readerState.mode='page';readerState.pageIdx=0;saveReaderPrefs();renderReader()">Pages</button>
      <button class="btn small ${r.two?"on":""}" onclick="readerState.two=!readerState.two;saveReaderPrefs();renderReader()">${r.two?"One column":"Two columns"}</button></div>
  </div>`;
}
function chapterText(html){
  const d=document.createElement("div");d.innerHTML=html||"";return d.textContent||"";
}
function searchInBook(q){
  const r=readerState;q=(q||"").trim();r.searchQ=q;
  if(q.length<2){r.searchHits=null;renderReader();return}
  const hits=[];const needle=q.toLowerCase();
  r.content.chapters.forEach((ch,i)=>{
    const text=chapterText(ch.html);const low=text.toLowerCase();let at=0,count=0;
    while(count<5&&(at=low.indexOf(needle,at))>=0){
      hits.push({chapter:i,title:ch.title,
        snippet:text.slice(Math.max(0,at-60),at+q.length+80).replace(/\s+/g," ")});
      at+=needle.length;count++;
    }
  });
  r.searchHits=hits;renderReader();
  toast(hits.length?`${hits.length} result(s) for “${q}”`:`No results for “${q}”`);
}
function searchPanelHtml(){
  const r=readerState;
  return `<aside class="toc"><h3>Search: ${esc(r.searchQ)}</h3>
    <button onclick="readerState.searchHits=null;readerState.searchQ='';renderReader()">✕ Close search</button>
    ${r.searchHits.length?r.searchHits.map(h=>`<button onclick="gotoSearchHit(${h.chapter})">
      <b>${esc(h.title)}</b><span class="muted small" style="display:block;margin-top:3px">…${esc(h.snippet)}…</span></button>`).join("")
      :`<p class="muted small">Nothing found in this book.</p>`}
  </aside>`;
}
function gotoSearchHit(i){
  const r=readerState,q=r.searchQ;gotoChapter(i);
  setTimeout(()=>{
    const page=$("#pageText");if(!page||!q)return;
    const walker=document.createTreeWalker(page,NodeFilter.SHOW_TEXT);
    let node;while(node=walker.nextNode()){
      const at=node.textContent.toLowerCase().indexOf(q.toLowerCase());
      if(at>=0){
        const range=document.createRange();
        range.setStart(node,at);range.setEnd(node,at+q.length);
        const mark=document.createElement("mark");mark.className="hl-yellow";
        try{range.surroundContents(mark);mark.scrollIntoView({block:"center"})}catch(e){}
        break;
      }
    }
  },60);
}
function updateReaderProgressLabel(){
  const r=readerState;if(!r)return;
  const ws=r.content.chapters.map(x=>x.words||Math.max(1,(x.html||"").length/6));
  const total=ws.reduce((a,x)=>a+x,0)||1;
  const before=ws.slice(0,r.chapter).reduce((a,x)=>a+x,0);
  const pct=Math.max(r.book.progress||0,
    Math.min(100,Math.round(((before+(ws[r.chapter]||0)*(r.scrollFrac||0))/total)*100)));
  r.book.progress=pct; /* never lower saved progress just by opening the book */
  const bar=$("#readerProgBar"),lab=$("#readerProgLabel");
  if(bar)bar.style.width=pct+"%";
  if(lab)lab.textContent=`${r.book.format.toUpperCase()} · Chapter ${r.chapter+1} of ${r.content.chapters.length} · ${pct}% read`;
}
function setupChapterReader(){
  const r=readerState,pw=$("#pageWrap"),page=$("#pageText");
  if(!pw||!page)return;
  if(r.mode==="page"){
    requestAnimationFrame(()=>{
      const w=Math.min(r.margin,pw.clientWidth-48);
      const clip=$("#pageClip");
      if(clip){clip.style.width=w+"px";clip.style.height=(pw.clientHeight-150)+"px"}
      page.style.width=w+"px";page.style.maxWidth=w+"px";
      page.style.height=(pw.clientHeight-150)+"px";
      page.style.columnWidth=(w-120)+"px";page.style.columnGap="168px";
      page.style.columnFill="auto";
      r._pageStep=w+48;
      r._pageCount=Math.max(1,Math.ceil(page.scrollWidth/r._pageStep));
      r.pageIdx=Math.min(r.pageIdx||0,r._pageCount-1);
      applyReaderPage();
    });
  }else{
    const max=pw.scrollHeight-pw.clientHeight;
    if(max>0&&(r.scrollFrac||0)>0)pw.scrollTop=max*r.scrollFrac;
    let saveT=null;
    pw.onscroll=()=>{
      const m=pw.scrollHeight-pw.clientHeight;
      r.scrollFrac=m>0?Math.min(1,Math.max(0,pw.scrollTop/m)):1;
      updateReaderProgressLabel();
      clearTimeout(saveT);saveT=setTimeout(saveProgress,900);
    };
  }
  updateReaderProgressLabel();
}
function applyReaderPage(){
  const r=readerState,page=$("#pageText");if(!page)return;
  page.style.transform=`translateX(${-r.pageIdx*(r._pageStep||0)}px)`;
  const lab=$("#pageLabel");
  if(lab)lab.textContent=`Chapter ${r.chapter+1} / ${r.content.chapters.length} · Page ${r.pageIdx+1} / ${r._pageCount||1}`;
  r.scrollFrac=r._pageCount>1?r.pageIdx/(r._pageCount-1):1;
  updateReaderProgressLabel();
}
function readerPage(d){
  const r=readerState;const next=(r.pageIdx||0)+d;
  if(next<0){if(r.chapter>0){gotoChapter(r.chapter-1)}return}
  if(next>=(r._pageCount||1)){
    if(r.chapter<r.content.chapters.length-1)gotoChapter(r.chapter+1);
    else{r.scrollFrac=1;saveProgress();toast("End of book 🎉")}
    return;
  }
  r.pageIdx=next;applyReaderPage();saveProgress();
}

function notesPanelHtml(){
  const r=readerState;
  return `<aside class="notes-panel"><button class="panel-x m-only" aria-label="Close Notes"
    onclick="readerState.showNotes=false;renderReader()">✕</button><h3>Notes & Highlights</h3>
  <p class="small muted">Tap any word for its meaning in English, پښتو and اردو. Press and hold to select text, then press Highlight. Or write a note here.</p>
  <textarea class="input" id="noteText" rows="3" placeholder="Write a note about this page/chapter…"></textarea>
  <button class="btn small" style="margin:10px 0 18px" onclick="addNote()">Save note</button>
  ${r.notes.map(n=>`<div class="note-item"><b>${esc(n.kind)}</b> <span class="muted small">
    ${n.page?"page "+n.page:"chapter "+(n.chapter+1)}</span>
    ${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:""}<div>${esc(n.text)}</div>
    <button class="btn ghost small" style="margin-top:8px" onclick="deleteReaderNote(${n.id})">Delete</button></div>`).join("")||'<p class="muted">No notes yet.</p>'}
  </aside>`;
}
async function refreshReaderNotes(){readerState.notes=(await api(`/api/books/${readerState.book.id}/notes`)).notes;renderReader()}
async function addBookmark(){
  const r=readerState;
  await api(`/api/books/${r.book.id}/notes`,{method:"POST",body:{kind:"bookmark",
    page:r.content.kind==="pdf"?r.page:0,chapter:r.chapter,text:"Bookmark"}});
  toast("Bookmark saved");refreshReaderNotes();
}
async function addNote(){
  const r=readerState,text=$("#noteText").value.trim();if(!text)return toast("Write the note first.");
  await api(`/api/books/${r.book.id}/notes`,{method:"POST",body:{kind:"note",
    page:r.content.kind==="pdf"?r.page:0,chapter:r.chapter,text}});
  toast("Note saved");refreshReaderNotes();
}
async function highlightSelection(){
  const sel=window.getSelection(),text=sel?sel.toString().trim():"";
  if(!text)return toast("First select some text in the book, then press Highlight.");
  const r=readerState;
  await api(`/api/books/${r.book.id}/notes`,{method:"POST",body:{kind:"highlight",
    page:r.content.kind==="pdf"?r.page:0,chapter:r.chapter,quote:text.slice(0,1000),text:""}});
  try{const range=sel.getRangeAt(0),mark=document.createElement("mark");mark.className="hl-yellow";
    range.surroundContents(mark)}catch(e){}
  toast("Highlight saved");readerState.notes=(await api(`/api/books/${r.book.id}/notes`)).notes;
}
async function deleteReaderNote(id){await api(`/api/notes/${id}/delete`,{method:"POST",body:{}});refreshReaderNotes()}
/* ---------- Notebook, PDF tools, statistics, backup, settings ---------- */
async function vNotes(){
  shell(`<div class="card">Loading notes…</div>`,"Notebook");
  const d=await api("/api/notes/all");const body=$("#viewBody");if(!body||view!=="notes")return;
  window._allNotes=d.notes;
  const vocab=d.notes.filter(n=>n.kind==="vocabulary");
  body.innerHTML=`${flashcardsHtml(d.notes)}
    ${vocab.length?`<div class="sec-title"><h3>📓 Saved words (${vocab.length})</h3><div class="rule"></div></div>
    <div style="display:grid;gap:10px;margin-bottom:18px">
    ${vocab.map(n=>`<div class="card" style="padding:14px"><b class="serif" style="font-size:19px">${esc(n.quote)}</b>
      <div class="muted small" style="margin-top:5px;line-height:1.6">${esc(n.text)}</div></div>`).join("")}</div>`
    :`<div class="card" style="margin-bottom:16px"><h3 style="margin-top:0">📓 Saved words</h3>
      <p class="muted">No saved words yet. Open a book, tap a difficult word, press <b>Save to Notebook</b>.</p></div>`}
    <div class="toolbar"><input class="input" style="flex:1;min-width:220px" placeholder="Search notes…"
    oninput="filterNotes(this.value)"><span class="muted small">${d.notes.length} ${d.notes.length===1?"note":"notes"}</span></div>
    <div id="notesList">${notesListHtml(d.notes)}</div>`;
  applyLanguage();
}
function notesListHtml(notes){
  if(!notes.length)return `<div class="empty"><div class="big">❦</div><h3>No notes yet</h3>
    <p>Open a book, select text, press Highlight — or add a note in the reader.</p></div>`;
  return notes.map(n=>`<div class="note-item" style="cursor:pointer" onclick="openDetail(${n.book_id})">
    <b class="serif" style="font-size:16.5px">${esc(n.book_title)}</b> <span class="chip">${esc(n.kind.charAt(0).toUpperCase()+n.kind.slice(1))}</span>
    <span class="muted small">${n.page?"page "+n.page:"chapter "+(n.chapter+1)} · ${esc((n.created_at||"").slice(0,16))}</span>
    ${n.quote?`<blockquote>${esc(n.quote)}</blockquote>`:""}<div>${esc(n.text)}</div></div>`).join("");
}
function filterNotes(q){q=q.toLowerCase();
  $("#notesList").innerHTML=notesListHtml((window._allNotes||[]).filter(n=>
    (n.text+n.quote+n.book_title).toLowerCase().includes(q)))}
function vTools(){
  const pdfs=books.filter(b=>b.format==="pdf");
  const opts=pdfs.map(b=>`<option value="${b.id}">${esc(b.title)} (${b.pages||"?"} pages)</option>`).join("");
  shell(`<div class="card" style="margin-bottom:18px"><h3 style="margin-top:0;font-size:22px">PDF Tools</h3>
    <p class="muted" style="line-height:1.65">Original books are never changed. Every tool makes a new copy — download it or save it into your library.
    Encrypted or compressed-object PDFs are refused with a clear message instead of making a broken file.
    Drawing/pen annotation on PDF pages is not included; use Highlights & Notes in the reader instead.</p>
    ${pdfs.length?"":`<p><b>No PDF books yet.</b> Import a PDF first, then come back here.</p>`}</div>
  <div class="form-grid" style="gap:18px">
    <div class="card"><h3 style="margin-top:0">Merge PDFs</h3>
      <p class="muted small">Tick 2 or more PDF books. They join in the order shown.</p>
      ${pdfs.map(b=>`<label style="display:block;padding:6px 0"><input type="checkbox" class="mergePick" value="${b.id}"> ${esc(b.title)}</label>`).join("")}
      <button class="btn" style="margin-top:12px" onclick="runTool('merge')">Merge PDFs</button></div>
    <div class="card"><h3 style="margin-top:0">Split / Extract pages</h3>
      <label class="f">Book</label><select class="input toolBook">${opts}</select>
      <label class="f">Pages (example: 1-3,5)</label><input class="input" id="toolPages" placeholder="1-3,5">
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
      <button class="btn" onclick="runTool('extract')">Split / Extract pages</button>
      <button class="btn ghost" onclick="runTool('delete')">Delete pages</button>
      <button class="btn ghost" onclick="runTool('reorder')">Reorder pages</button></div>
      <p class="muted small">Reorder: write the new order, example 3,1,2. Delete: write pages to remove.</p></div>
    <div class="card"><h3 style="margin-top:0">Rotate pages</h3>
      <label class="f">Book</label><select class="input toolBook">${opts}</select>
      <label class="f">Pages (empty = all)</label><input class="input" id="rotPages" placeholder="1-3">
      <label class="f">Degrees</label><select class="input" id="rotDeg"><option>90</option><option>180</option><option>270</option></select>
      <button class="btn" style="margin-top:16px" onclick="runTool('rotate')">Rotate pages</button></div>
    <div class="card"><h3 style="margin-top:0">Insert blank page & Compress</h3>
      <label class="f">Book</label><select class="input toolBook">${opts}</select>
      <label class="f">Insert blank after page number</label><input class="input" id="blankAt" type="number" min="0" value="1">
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
      <button class="btn" onclick="runTool('insert_blank')">Insert blank page</button>
      <button class="btn ghost" onclick="runTool('compress')">Compress PDF</button></div>
      <p class="muted small">Compress rebuilds the PDF cleanly; already-small files may not shrink much.</p></div>
  </div>
  <label class="chip" style="margin-top:18px"><input type="checkbox" id="toolSave"> Save result into my library (instead of download)</label>
  `,"PDF Tools");
}
async function runTool(op){
  const save=$("#toolSave")?.checked;
  const bookSel=event.target.closest(".card")?.querySelector(".toolBook");
  const body={op,save_to_library:!!save};
  if(op==="merge")body.book_ids=$$(".mergePick:checked").map(x=>parseInt(x.value));
  else body.book_id=parseInt(bookSel?.value);
  if(op==="extract"||op==="delete"||op==="reorder")body.pages=$("#toolPages").value;
  if(op==="rotate"){body.pages=$("#rotPages").value;body.degrees=parseInt($("#rotDeg").value)}
  if(op==="insert_blank")body.at=parseInt($("#blankAt").value||"0");
  toast("Working on PDF…");
  try{
    const d=await api("/api/tools/pdf",{method:"POST",body});
    if(d.book_id){await loadAll();toast(`Saved to library: ${d.name}`);render()}
    else{
      const bin=atob(d.data),bytes=new Uint8Array(bin.length);
      for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
      downloadBlob(new Blob([bytes],{type:"application/pdf"}),d.name);
      toast(`Done: ${d.name} (${Math.round(d.size/1024)} KB)`);
    }
  }catch(e){toast(e.message)}
}
function vStats(){
  const d=dash||{};const max=Math.max(1,...(d.daily||[]).map(x=>x.minutes));
  shell(`<div class="stat-strip" style="margin-top:2px">
    <div class="st"><div class="n">${d.total||0}</div><div class="l">Books</div></div>
    <div class="st"><div class="n">${d.completed||0}</div><div class="l">Finished</div></div>
    <div class="st"><div class="n">${d.minutes_total||0}</div><div class="l">Total minutes</div></div>
    <div class="st"><div class="n">${d.minutes_week||0}</div><div class="l">Minutes this week</div></div>
    <div class="st"><div class="n">${d.streak||0}<span class="unit"> ${(d.streak||0)===1?"day":"days"}</span></div><div class="l">Reading streak</div></div>
    <div class="st"><div class="n">${d.pages_read||0}</div><div class="l">Pages read</div></div></div>
  ${goalHtml(d)}
  <div class="sec-title"><h3>Last 7 days</h3><div class="rule"></div></div>
  <div class="card"><div class="bar-chart">${(d.daily||[]).map(x=>`<div class="bar-col">
      <div class="bar" style="height:${Math.max(4,x.minutes/max*105)}px"></div>${x.minutes} min<br>${esc(x.day.slice(5))}</div>`).join("")}</div>
    <p class="muted">Daily goal: <b>${d.goal_minutes||30} minutes</b> or <b>${d.goal_pages||20} pages</b>. Change it in Settings.
    Reading time counts while a book is open in the reader.</p></div>
  <div class="sec-title"><h3>Progress per book</h3><div class="rule"></div></div>
  <div class="card" style="padding:8px 22px">${books.length?books.map(b=>`<div style="display:flex;gap:16px;align-items:center;padding:11px 0;border-bottom:1px solid var(--border)">
    <div style="flex:1;min-width:0"><b class="serif">${esc(b.title)}</b><div class="muted small">${esc(b.author||"")} · ${esc(statusLabel(b.status))}</div></div>
    <div class="progress" style="width:200px"><i style="width:${Math.round(b.progress||0)}%"></i></div>
    <b>${Math.round(b.progress||0)}%</b></div>`).join(""):'<p class="muted">No books yet.</p>'}</div>
  `,"Statistics");
}
/* ---------- phone <-> computer transfer file ---------- */
async function exportTransfer(){
  try{
    toast("Making transfer file…");
    const blob=await apiBlob("/api/transfer/export");
    const d=new Date(),p=n=>String(n).padStart(2,"0");
    downloadBlob(blob,`afghan-reader-transfer-${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`);
    toast("Transfer file downloaded. Send it to your other device and import it there.");
  }catch(e){toast(e.message)}
}
async function importTransferFile(input){
  const f=input.files&&input.files[0];input.value="";
  if(!f)return;
  try{
    toast("Importing transfer file…");
    const data=JSON.parse(await f.text());
    const d=await api("/api/transfer/import",{method:"POST",body:{transfer:data}});
    await loadAll();render();
    toast(`Transfer done: ${d.added} book(s) added, ${d.skipped} already here, ${d.notes_added} note(s) ✓`);
  }catch(e){toast("Transfer failed: "+e.message)}
}
function goalHtml(d){
  const mins=d.minutes_today||0,goal=d.goal_minutes||30;
  const pct=Math.min(100,Math.round(mins/Math.max(1,goal)*100));
  const left=Math.max(0,goal-mins);
  return `<div class="goal-card">
    <div class="goal-ring" style="--pct:${pct}"><span>${pct}%</span></div>
    <div style="flex:1;min-width:200px">
      <b>${pct>=100?"🎉 Daily goal reached!":"Today's reading goal"}</b>
      <div class="muted small" style="margin:4px 0 9px">${mins} of ${goal} minutes${left?` · ${left} minutes left`:""} · 🔥 ${d.streak||0} day streak${d.completed?` · <span class="finish-badge">🏆 ${d.completed} finished</span>`:""}</div>
      <div class="progress"><i style="width:${pct}%"></i></div>
    </div>
  </div>`;
}
async function vBackup(){
  shell(`<div class="card">Loading backups…</div>`,"Backup & Restore");
  const d=await api("/api/backup/list");const body=$("#viewBody");if(!body||view!=="backup")return;
  body.innerHTML=`<div class="card"><h3 style="margin-top:0;font-size:22px">Library backup</h3>
    <p class="muted" style="line-height:1.65">A backup contains your library database <b>and all book files</b>. Every backup is a new dated file — it never overwrites an older one.
    Automatic daily backup is <b>${d.auto_enabled?"ON":"OFF"}</b>${d.auto_last?` · last: ${esc(d.auto_last)}`:""}.${d.total_size?` Total backup size: <b>${fmtSize(d.total_size)}</b>.`:""}${d.warning?`<br>⚠ ${esc(d.warning)}`:""}</p>
    <button class="btn" onclick="createBackup()">Create Backup Now</button></div>
    <div class="card" style="margin-top:18px"><h3 style="margin-top:0;font-size:22px">📱 Phone ↔ Computer transfer</h3>
    <p class="muted" style="line-height:1.65">Move your whole library between phone and computer with <b>one file</b> — books, covers, notes and saved words.
    Export here, send the file by WhatsApp, Bluetooth or USB, then import it in Afghan Reader on the other device.
    Importing <b>adds</b> books and never deletes anything; books already there are skipped.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn" onclick="exportTransfer()">⬇ Export transfer file</button>
      <label class="btn ghost" style="cursor:pointer">⬆ Import transfer file
        <input type="file" accept=".json,application/json" style="display:none" onchange="importTransferFile(this)"></label>
    </div></div>
    <div class="sec-title"><h3>Backups</h3><div class="rule"></div></div>
    <div class="card">${d.backups.length?`<table class="tbl"><tr><th>File</th><th>Size</th><th>Created</th><th></th></tr>
      ${d.backups.map(b=>`<tr><td>${esc(b.name)}</td><td>${fmtSize(b.size)}</td><td>${esc(b.modified)}</td>
      <td style="white-space:nowrap"><button class="btn ghost small" onclick="downloadBackup('${esc(b.name)}')">Download</button>
      <button class="btn small" onclick="restoreBackup('${esc(b.name)}')">Restore</button></td></tr>`).join("")}</table>`
      :'<p class="muted">No backups yet.</p>'}</div>`;
  applyLanguage();
}
async function createBackup(){const d=await api("/api/backup/create",{method:"POST",body:{}});toast("Backup created: "+d.name);vBackup()}
async function downloadBackup(name){downloadBlob(await apiBlob("/api/backup/download/"+encodeURIComponent(name)),name)}
async function restoreBackup(name){
  if(!confirm(`Restore ${name}? A safety backup of your current library is made first. Nothing is deleted.`))return;
  const d=await api("/api/backup/restore",{method:"POST",body:{name}});
  toast("Library restored. Safety backup: "+d.safety);await loadAll();render();
}

/* ---------- shared job helpers (Auto-Organize + Book Summary) ----------
   Long work runs as a server-side job, driven here in small step chunks.
   The dialog can be closed while a job runs: progress is kept by the
   backend (PC) / IndexedDB (Android), and reopening fetches the job. */
const yieldUi=()=>new Promise(r=>setTimeout(r,40));
function jobNorm(d){
  let j=d&&typeof d==="object"?(d.job!==undefined?d.job:d):null;
  if(!j||typeof j!=="object")return null;
  if(j.total===undefined&&j.total_chunks===undefined&&j.status===undefined&&j.done===undefined)return null;
  let status0=String(j.status||"").toLowerCase();
  /* PC summary jobs count chunks; the final combine is one extra part. */
  const chunked=j.total_chunks!==undefined;
  const total=Math.max(0,chunked?(+j.total_chunks||0)+((+j.total_chunks||0)?1:0):(+j.total||0));
  const done=Math.max(0,chunked?(+j.done_chunks||0)+(status0==="done"&&total?1:0)
    :+(j.done!==undefined?j.done:j.completed)||0);
  const failed=Math.max(0,+j.failed||0);
  const remaining=Math.max(0,total-done);
  let percent=j.percent!==undefined?+j.percent:(j.progress!==undefined?+j.progress:NaN);
  if(!isFinite(percent))percent=total?Math.round(done/total*100):(remaining?0:100);
  percent=Math.max(0,Math.min(100,Math.round(percent)));
  let status=status0||(remaining?"running":"done");
  if(status==="completed"||status==="finished"||status==="complete")status="done";
  if(status==="canceled")status="cancelled";
  if(status==="failed")status="error";
  if(total>0&&remaining===0&&status!=="cancelled"&&status!=="idle")status="done";
  return {...j,total,done,completed:done,failed,remaining,percent,status};
}
const jobUnfinished=j=>!!j&&j.status!=="done"&&j.status!=="idle"&&j.remaining>0;
function jobStatusText(j,unit){
  if(!j)return "Not started yet.";
  const cur=j.current_title?` · now: ${j.current_title}`:"";
  const err=j.error||j.last_error||"";
  const map={idle:"Not started yet.",
    running:`Working… ${j.done} of ${j.total} ${unit} done${cur}`,
    paused:`Paused — ${j.done} of ${j.total} ${unit} done. Press Resume to continue where it stopped.`,
    cancelled:`Cancelled — ${j.done} of ${j.total} ${unit} were done. Resume continues, or restart from the beginning.`,
    done:`Done ✅ ${j.done} of ${j.total} ${unit} completed${j.failed?`, ${j.failed} failed`:""}.`,
    error:`Stopped with a problem${err?": "+err:""}. Press Resume to try again.`,
    pending:`Ready — ${j.total} ${unit} to do.`};
  return map[j.status]||`${j.status} — ${j.done} of ${j.total} ${unit} done${cur}`;
}
function jobStatsHtml(j,unitLabel){
  const t=j?j.total:books.length,d=j?j.done:0,r=j?j.remaining:t,f=j?j.failed:0,p=j?j.percent:0;
  const stat=(n,l)=>`<div class="job-stat"><b>${n}</b><span>${l}</span></div>`;
  return `<div class="job-stats">${stat(t,"Total "+unitLabel)}${stat(d,"Completed")}
    ${stat(r,"Remaining")}${stat(f,"Failed")}${stat(p+"%","Progress")}</div>
    <div class="job-bar" role="progressbar" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100">
      <i style="width:${p}%"></i></div>`;
}

/* ---------- Auto-Organize All Books: resumable job + preview ---------- */
let organizeState=null; /* preview flow state (kept working below) */
let organizeJobState={job:null,driving:false,stop:false,msg:"",btnSig:""};
function organizePlanText(p){
  const parts=[];
  for(const [k,v] of Object.entries(p.changes||{}))parts.push(`${k}: ${String(v).slice(0,80)}`);
  if(p.cover&&p.cover.kind&&p.cover.kind!=="none")parts.push("cover: "+p.cover.kind);
  if((p.shelves_add||[]).length)parts.push("shelf: "+p.shelves_add.join(", "));
  return parts.join(" · ")||"already organized";
}
async function openAutoOrganize(){
  organizeJobState.btnSig="";
  modal(`<h3 style="margin-top:0;font-size:24px">✨ Auto-Organize All Books</h3>
    <p class="muted" style="line-height:1.65">Checks every book: clean name and author, real cover,
    language, section and shelf. Your correct fields are not overwritten, and nothing is deleted.
    You can <b>pause, close this window, or close the app</b> — progress is saved and
    <b>Resume</b> continues where it stopped.</p>
    <div id="orgJobStats">${jobStatsHtml(organizeJobState.job,"books")}</div>
    <p id="orgJobStatus" class="muted" style="line-height:1.6">Checking saved progress…</p>
    <p id="orgJobMsg" class="small" style="line-height:1.6"></p>
    <div id="orgJobBtns" style="display:flex;gap:9px;margin-top:16px;flex-wrap:wrap"></div>`,true);
  try{
    const j=jobNorm(await api("/api/organize/job"));
    if(j||!organizeJobState.driving)organizeJobState.job=j;
  }catch(e){organizeJobState.msg="Could not check saved progress: "+e.message}
  updateOrganizeJobUi();
}
function updateOrganizeJobUi(){
  const st=$("#orgJobStatus"),stats=$("#orgJobStats"),btns=$("#orgJobBtns"),msg=$("#orgJobMsg");
  if(!st||!stats||!btns)return;
  const j=organizeJobState.job,driving=organizeJobState.driving;
  stats.innerHTML=jobStatsHtml(j,"books");
  st.textContent=jobStatusText(j,"books")+
    (j&&j.changed!==undefined&&j.status==="done"?` ${j.changed} book(s) were changed.`:"")+
    (j&&j.backup_name?` Safety backup: ${j.backup_name}.`:"");
  if(msg)msg.textContent=organizeJobState.msg||"";
  const sig=[j?j.status:"none",driving,jobUnfinished(j)].join("|");
  if(sig===organizeJobState.btnSig)return;
  organizeJobState.btnSig=sig;
  const B=[];
  if(driving){
    B.push(`<button class="btn ghost" onclick="pauseOrganizeJob()">⏸ Pause</button>`);
    B.push(`<button class="btn danger" onclick="cancelOrganizeJob()">Cancel</button>`);
  }else if(jobUnfinished(j)){
    B.push(`<button class="btn" onclick="resumeOrganizeJob()">▶ Resume (${j.remaining} left)</button>`);
    if(j.status!=="cancelled")B.push(`<button class="btn danger" onclick="cancelOrganizeJob()">Cancel</button>`);
    B.push(`<button class="btn ghost" onclick="restartOrganizeJob()">↺ Restart from beginning</button>`);
  }else if(j&&j.status==="done"){
    B.push(`<button class="btn" onclick="restartOrganizeJob()">↺ Restart from beginning</button>`);
  }else{
    B.push(`<button class="btn" onclick="startOrganizeJob(false)">✨ Start Auto-Organize</button>`);
  }
  if(!driving)B.push(`<button class="btn ghost" onclick="openAutoOrganizePreview()">👁 Preview changes first</button>`);
  B.push(`<button class="btn ghost" onclick="closeModal()">Close${driving?" (keeps working)":""}</button>`);
  btns.innerHTML=B.join("");
}
async function driveOrganizeJob(){
  if(organizeJobState.driving)return;
  organizeJobState.driving=true;organizeJobState.stop=false;organizeJobState.msg="";
  updateOrganizeJobUi();
  let stall=0,lastDone=-1;
  try{
    while(!organizeJobState.stop){
      const before=organizeJobState.job;
      const j=jobNorm(await api("/api/organize/job/step",{method:"POST",body:{limit:2}}));
      if(j){
        /* A Pause/Cancel pressed during this chunk wins over the chunk reply. */
        if(organizeJobState.stop&&before&&(before.status==="paused"||before.status==="cancelled"))
          j.status=before.status;
        organizeJobState.job=j;
      }
      updateOrganizeJobUi();
      const cur=organizeJobState.job;
      if(!cur||cur.status!=="running")break;
      stall=cur.done===lastDone?stall+1:0;lastDone=cur.done;
      if(stall>=6){organizeJobState.msg="No progress in the last steps, so it stopped safely. Press Resume to try again.";
        if(cur)cur.status="paused";break}
      await yieldUi(); /* let the screen breathe between chunks */
    }
  }catch(e){
    organizeJobState.msg="Stopped: "+e.message+" — progress is saved, press Resume to continue.";
    try{const j=jobNorm(await api("/api/organize/job"));if(j)organizeJobState.job=j}catch(_){}
    if(organizeJobState.job&&organizeJobState.job.status==="running")organizeJobState.job.status="error";
  }
  organizeJobState.driving=false;organizeJobState.btnSig="";
  updateOrganizeJobUi();
  const j=organizeJobState.job;
  if(j&&j.status==="done"){
    toast(`Auto-Organize done ✅ ${j.done}/${j.total} books${j.failed?`, ${j.failed} failed`:""}`);
    try{await loadAll();render();if(typeof backfillPdfCovers==="function")backfillPdfCovers()}catch(_){}
    updateOrganizeJobUi();
  }
}
async function startOrganizeJob(restart){
  try{
    organizeJobState.job=jobNorm(await api("/api/organize/job/start",
      {method:"POST",body:{restart:!!restart}}));
    organizeJobState.msg="";organizeJobState.btnSig="";updateOrganizeJobUi();
    driveOrganizeJob();
  }catch(e){organizeJobState.msg="Could not start: "+e.message;updateOrganizeJobUi()}
}
async function restartOrganizeJob(){
  if(organizeJobState.driving)return;
  if(!confirm("Restart Auto-Organize from the beginning?\n\nEvery book will be checked again from book 1. "+
    "Books already organized stay as they are, your correct fields are not overwritten, and nothing is deleted."))
    return;
  startOrganizeJob(true);
}
async function resumeOrganizeJob(){
  try{
    const j=jobNorm(await api("/api/organize/job/resume",{method:"POST",body:{}}));
    if(j)organizeJobState.job=j;
    organizeJobState.msg="";organizeJobState.btnSig="";updateOrganizeJobUi();
    driveOrganizeJob();
  }catch(e){organizeJobState.msg="Could not resume: "+e.message;updateOrganizeJobUi()}
}
async function pauseOrganizeJob(){
  organizeJobState.stop=true;
  try{
    const j=jobNorm(await api("/api/organize/job/pause",{method:"POST",body:{}}));
    if(j)organizeJobState.job=j;
    else if(organizeJobState.job)organizeJobState.job.status="paused";
  }catch(e){organizeJobState.msg="Pause: "+e.message}
  organizeJobState.btnSig="";updateOrganizeJobUi();
}
async function cancelOrganizeJob(){
  if(!confirm("Cancel Auto-Organize?\n\nBooks already organized stay organized. "+
    "You can Resume later or Restart from the beginning."))return;
  organizeJobState.stop=true;
  try{
    const j=jobNorm(await api("/api/organize/job/cancel",{method:"POST",body:{}}));
    if(j)organizeJobState.job=j;
    else if(organizeJobState.job)organizeJobState.job.status="cancelled";
  }catch(e){organizeJobState.msg="Cancel: "+e.message}
  organizeJobState.btnSig="";updateOrganizeJobUi();
}
/* Existing preview -> backup -> apply flow, kept as the careful option. */
async function openAutoOrganizePreview(){
  if(organizeState&&organizeState.running)return;
  await loadBooks();
  const list=[...books];
  organizeState={running:true,cancel:false,plans:[],phase:"preview"};
  modal(`<h3 style="margin-top:0;font-size:24px">✨ Auto-Organize — Preview</h3>
    <p class="muted" style="line-height:1.65">Checks every book: clean name and author, real cover,
    language, section and shelf. <b>Nothing changes yet</b> — first you see a preview report.
    Your correct fields are not overwritten, and nothing is deleted.</p>
    <div id="orgProg" class="muted">Checking 0/${list.length}…</div>
    <div style="height:10px;background:rgba(127,127,127,.25);border-radius:99px;margin:12px 0">
      <div id="orgBar" style="height:100%;width:0%;background:var(--accent,#f5a623);border-radius:99px;transition:width .2s"></div></div>
    <div id="orgBody" style="max-height:46vh;overflow:auto"></div>
    <div style="display:flex;gap:9px;margin-top:16px;flex-wrap:wrap">
      <button class="btn ghost" id="orgCancel" onclick="cancelAutoOrganize()">Cancel</button>
      <button class="btn" id="orgApply" style="display:none" onclick="applyAutoOrganize()">Apply changes</button>
      <button class="btn ghost" id="orgClose" style="display:none" onclick="openAutoOrganize()">← Back</button>
    </div>`,true);
  let done=0,failed=0;
  for(const b of list){
    if(organizeState.cancel)break;
    try{const d=await api("/api/organize/preview",{method:"POST",body:{id:b.id}});
      if(d.plan)organizeState.plans.push(d.plan);
    }catch(e){failed++}
    done++;
    const pr=$("#orgProg"),bar=$("#orgBar");
    if(pr)pr.textContent=`Checking ${done}/${list.length}…`;
    if(bar)bar.style.width=Math.round(done/Math.max(1,list.length)*100)+"%";
    await yieldUi();
  }
  organizeState.running=false;
  const changed=organizeState.plans.filter(p=>organizePlanText(p)!=="already organized");
  const pr=$("#orgProg"),body=$("#orgBody");
  if(!pr)return;
  pr.innerHTML=organizeState.cancel
    ?`Cancelled. Checked ${done}/${list.length}. Nothing was changed.`
    :`Preview ready: <b>${changed.length}</b> of ${list.length} book(s) can be organized`+
     `${failed?` · ${failed} could not be checked`:""}. A backup is made first when you apply.`;
  if(body)body.innerHTML=changed.slice(0,300).map(p=>
    `<div style="padding:8px 0;border-bottom:1px solid rgba(127,127,127,.2)">
       <b>${esc(p.current_title||"")}</b><br><span class="small muted">${esc(organizePlanText(p))}</span></div>`).join("")
    +(changed.length>300?`<p class="muted small">…and ${changed.length-300} more</p>`:"")
    +(!changed.length?`<p class="muted">Every book already looks organized ✅</p>`:"");
  const ap=$("#orgApply"),cl=$("#orgClose"),ca=$("#orgCancel");
  if(ap&&changed.length&&!organizeState.cancel)ap.style.display="";
  if(cl)cl.style.display=""; if(ca)ca.style.display="none";
}
function cancelAutoOrganize(){if(organizeState)organizeState.cancel=true}
async function applyAutoOrganize(){
  if(!organizeState||organizeState.running)return;
  const plans=organizeState.plans.filter(p=>organizePlanText(p)!=="already organized");
  organizeState.running=true;organizeState.cancel=false;organizeState.phase="apply";
  const pr=$("#orgProg"),bar=$("#orgBar"),ap=$("#orgApply"),ca=$("#orgCancel"),cl=$("#orgClose");
  if(ap)ap.style.display="none"; if(cl)cl.style.display="none"; if(ca)ca.style.display="";
  try{
    if(pr)pr.textContent="Making safety backup first… (large libraries can take a while)";
    const bk=await api("/api/backup/create",{method:"POST",body:{label:"before-organize"}});
    let done=0,changedBooks=0,skipped=0;
    for(const p of plans){
      if(organizeState.cancel)break;
      try{const d=await api("/api/organize/apply",{method:"POST",body:{id:p.id,plan:p}});
        if((d.changed||[]).length)changedBooks++; else skipped++;
        if(p.cover&&p.cover.kind==="pdf-page"&&typeof coverAttempted!=="undefined")coverAttempted.delete(p.id);
      }catch(e){skipped++}
      done++;
      if(pr)pr.textContent=`Organizing ${done}/${plans.length}…`;
      if(bar)bar.style.width=Math.round(done/Math.max(1,plans.length)*100)+"%";
      await yieldUi();
    }
    organizeState.running=false;
    if(pr)pr.innerHTML=(organizeState.cancel?"Stopped. ":"Done ✅ ")+
      `<b>${changedBooks}</b> book(s) organized, ${skipped} skipped. Backup: ${esc(bk.name||"")}`+
      `${bk.reused?" (today's backup reused — no duplicate)":""}`+
      `${bk.warning?`<br>⚠ ${esc(bk.warning)}`:""}`;
    if(ca)ca.style.display="none"; if(cl)cl.style.display="";
    await loadAll();render();if(typeof backfillPdfCovers==="function")backfillPdfCovers();
  }catch(e){
    organizeState.running=false;
    if(pr)pr.textContent="Could not start: "+e.message+" — nothing was changed.";
    if(ca)ca.style.display="none"; if(cl)cl.style.display="";
  }
}

/* ---------- Offline AI (Qwen3-0.6B on this computer) ---------- */
let offlineAiState=null, offlineAiTimer=null;
function offlineAiCardHtml(){
  return `<div class="card" style="max-width:740px;margin-top:18px" id="offlineAiCard">
    <h3 style="margin-top:0">📴 Offline AI — ask your books, no internet</h3>
    <p class="muted" style="line-height:1.65">A small AI model (<b>Qwen3-0.6B</b>) that runs
    <b>on this computer</b>: book summaries, <b>Ask a question</b> about a book with citations,
    explain / translate a paragraph, flashcards, quiz and reading plans.
    <b>No internet and no API key needed</b> after the one-time download.
    The model is <b>484 MB</b> to download and uses about <b>1.5 GB RAM</b> while answering.
    It is <b>not</b> inside the installer — it downloads only when you tap Download,
    and you can pause, resume or delete it any time. Your books never leave this computer.
    It is a small model, so answers are simple and Pashto/Urdu translation may be imperfect —
    the offline dictionary stays exact for single words.</p>
    <div id="offlineAiBody"><p class="muted small">Checking…</p></div></div>`;
}
function offlineAiBodyHtml(s){
  if(!s)return `<p class="muted small">Could not check Offline AI status.</p>`;
  const pct=Math.max(0,Math.min(100,Number(s.percent)||0));
  const bar=`<div class="progress" style="margin:10px 0"><i style="width:${pct}%"></i></div>
    <p class="small muted">${fmtSize(s.downloaded)} of ${fmtSize(s.total)} · ${pct}%</p>`;
  const btns=[];
  let status="";
  if(s.state==="ready"){
    status=`<p><b>✅ Ready.</b> Offline AI works now without internet. Choose
      <b>Offline AI</b> in a book Summary, or press <b>Ask</b> on a book.</p>`;
    btns.push(`<button class="btn danger" onclick="offlineAiAction('delete')">Delete model (free 484 MB)</button>`);
  }else if(s.state==="downloading"){
    status=`<p><b>Downloading…</b> You can keep reading; pause any time.</p>`+bar;
    btns.push(`<button class="btn" onclick="offlineAiAction('pause')">⏸ Pause</button>`);
  }else if(s.state==="paused"){
    status=`<p><b>Paused.</b> Resume continues from where it stopped — nothing is downloaded twice.</p>`+bar;
    btns.push(`<button class="btn" onclick="offlineAiAction('resume')">▶ Resume download</button>`);
    btns.push(`<button class="btn danger" onclick="offlineAiAction('delete')">Delete partial download</button>`);
  }else if(s.state==="verifying"){
    status=`<p><b>Checking the download…</b> (safety check, a few seconds)</p>`+bar;
  }else if(s.state==="error"){
    status=`<p><b>⚠️ ${esc(s.error||"Something went wrong.")}</b></p>`+bar;
    btns.push(`<button class="btn" onclick="offlineAiAction('resume')">▶ Resume / try again</button>`);
    btns.push(`<button class="btn danger" onclick="offlineAiAction('delete')">Delete and start over</button>`);
  }else{
    status=`<p class="muted">Not downloaded yet. Download once on good internet
      (484 MB), then use it offline forever.</p>`;
    btns.push(`<button class="btn" onclick="offlineAiAction('download')">⬇ Download Offline AI (484 MB)</button>`);
  }
  return status+`<div style="display:flex;gap:9px;margin-top:14px;flex-wrap:wrap">${btns.join("")}</div>
    <p class="small muted" style="margin-top:12px">Model: ${esc(s.model?.name||"Qwen3-0.6B")} ·
    License: ${esc(s.model?.license||"Apache-2.0")} · RAM while answering: about 1.5 GB</p>`;
}
async function refreshOfflineAi(){
  const el=$("#offlineAiBody");if(!el)return;
  try{offlineAiState=await api("/api/offline-ai/status")}catch(e){offlineAiState=null}
  const el2=$("#offlineAiBody");if(!el2)return;
  el2.innerHTML=offlineAiBodyHtml(offlineAiState);applyLanguage();
  clearTimeout(offlineAiTimer);
  if(offlineAiState&&["downloading","verifying"].includes(offlineAiState.state))
    offlineAiTimer=setTimeout(refreshOfflineAi,1200);
}
async function offlineAiAction(action){
  if(action==="download"&&!confirm("Download Offline AI (484 MB)?\n\n"+
    "One-time download. After it finishes, summaries and Ask work without "+
    "internet and without any API key. You can pause and resume any time."))return;
  if(action==="delete"&&!confirm("Delete the Offline AI model from this computer?\n\n"+
    "Offline summaries and Ask will stop until you download it again (484 MB). "+
    "Your books and notes are not touched."))return;
  try{
    offlineAiState=await api(`/api/offline-ai/${action}`,{method:"POST",body:{}});
    const el=$("#offlineAiBody");
    if(el){el.innerHTML=offlineAiBodyHtml(offlineAiState);applyLanguage()}
    clearTimeout(offlineAiTimer);
    if(offlineAiState&&["downloading","verifying"].includes(offlineAiState.state))
      offlineAiTimer=setTimeout(refreshOfflineAi,800);
    if(action==="download"||action==="resume")toast("Downloading Offline AI…");
    if(action==="pause")toast("Download paused — Resume continues where it stopped");
    if(action==="delete")toast("Offline AI model deleted");
  }catch(e){toast(e.message);refreshOfflineAi()}
}
async function offlineAiReady(){
  try{const s=await api("/api/offline-ai/status");offlineAiState=s;
    return s.state==="ready"}catch(e){return false}
}

/* ---------- Ask a book + small AI helpers ---------- */
let askState={id:null,mode:"offline"};
function citationsHtml(citations){
  if(!citations||!citations.length)return "";
  return `<div style="margin-top:16px"><b>From the book:</b>`+
    citations.map((c,i)=>`<div class="note-item" style="margin-top:9px">
      <b>[${i+1}] ${esc(c.title||"Book")}</b>
      <span class="muted small">· ${esc(c.location||"")}</span>
      <blockquote>${esc(c.excerpt||"")}</blockquote></div>`).join("")+`</div>`;
}
function aiModeRadios(name,mode){
  return `<div style="display:flex;gap:14px;flex-wrap:wrap;margin:10px 0">
    <label><input type="radio" name="${name}" value="offline" ${mode==="offline"?"checked":""}>
      📴 <b>Offline AI</b> <span class="muted small">(on this computer, no key)</span></label>
    <label><input type="radio" name="${name}" value="online" ${mode==="online"?"checked":""}>
      🌐 <b>Online AI</b> <span class="muted small">(optional Gemini/OpenAI key in Settings)</span></label>
  </div>`;
}
function openAskBook(id){
  const b=books.find(x=>x.id===id)||(readerState&&readerState.book.id===id?readerState.book:{});
  askState={id,mode:askState.mode||"offline"};
  modal(`<h3 style="margin-top:0;font-size:24px">💬 Ask this book</h3>
    <p class="muted" style="line-height:1.65"><b>${esc(b.title||"")}</b>${b.author?` by ${esc(b.author)}`:""}<br>
    The answer comes only from this book's text, with citations you can check.</p>
    ${aiModeRadios("askMode",askState.mode)}
    <textarea class="input" id="askQuestion" rows="3"
      placeholder="Your question, for example: What is the main lesson of this book?"></textarea>
    <div style="display:flex;gap:9px;margin-top:14px;flex-wrap:wrap">
      <button class="btn" id="askBtn" onclick="submitAskBook()">Ask</button>
      <button class="btn ghost" onclick="closeModal()">Close</button></div>
    <div id="askResult" style="margin-top:16px;line-height:1.7"></div>`,true);
  const ov=$("#overlay");if(ov)ov.style.zIndex="130"; /* above the reader */
  setTimeout(()=>$("#askQuestion")?.focus(),60);
}
async function submitAskBook(){
  const q=($("#askQuestion")?.value||"").trim();
  const mode=document.querySelector('input[name="askMode"]:checked')?.value||"offline";
  askState.mode=mode;
  const out=$("#askResult"),btn=$("#askBtn");
  if(!q){toast("Write your question first.");return}
  if(mode==="offline"&&!(await offlineAiReady())){
    out.innerHTML=`<p><b>Offline AI is not downloaded yet.</b><br>
      <span class="muted">Go to Settings → Offline AI and tap Download (484 MB, one time).
      After that, Ask works without internet and without any API key.</span></p>`;
    return;
  }
  if(btn){btn.disabled=true;btn.textContent="Thinking…"}
  out.innerHTML=`<p class="muted">${mode==="offline"
    ?"Offline AI is reading the matching parts of the book on this computer. A small model can take a little while…"
    :"Online AI is answering…"}</p>`;
  try{
    const d=await api(`/api/books/${askState.id}/ask`,
      {method:"POST",body:{question:q,mode},timeoutMs:900000});
    out.innerHTML=`<div class="summary-doc">${summaryBodyHtml(d.answer||"")}</div>
      <p class="small muted">${d.mode==="offline"?"📴 Answered offline on this computer."
        :"🌐 Answered by Online AI."}</p>`+citationsHtml(d.citations);
    applyLanguage();
  }catch(e){out.innerHTML=`<p><b>⚠️ ${esc(e.message)}</b></p>`}
  if(btn){btn.disabled=false;btn.textContent="Ask"}
}
let bookAiState={id:null,action:"explain",mode:"offline",text:"",chapter:0};
function openBookAi(id,action,opts={}){
  const b=books.find(x=>x.id===id)||(readerState&&readerState.book.id===id?readerState.book:{});
  bookAiState={id,action,mode:bookAiState.mode||"offline",
    text:opts.text||"",chapter:opts.chapter||0};
  const titles={explain:"🔍 Explain simply",translate:"🌐 Translate paragraph",
    "chapter-summary":"📑 Chapter summary",flashcards:"🃏 Flashcards",
    quiz:"❓ Quiz from this book","reading-plan":"🗓 Reading plan"};
  const needsText=(action==="explain"||action==="translate");
  modal(`<h3 style="margin-top:0;font-size:24px">${titles[action]||"AI helper"}</h3>
    <p class="muted" style="line-height:1.65"><b>${esc(b.title||"")}</b><br>
    ${action==="translate"?"The small offline model can make mistakes in Pashto/Urdu — for single words, the dictionary in this app is exact."
      :action==="explain"?"A difficult paragraph, explained in very simple English."
      :"Made from this book's own text."}</p>
    ${aiModeRadios("bookAiMode",bookAiState.mode)}
    ${needsText?`<label class="f">Paragraph</label>
      <textarea class="input" id="bookAiText" rows="5"
        placeholder="Select text in the book first, or paste a paragraph here.">${esc(bookAiState.text)}</textarea>`:""}
    ${action==="translate"?`<label class="f">Translate into</label>
      <select class="input" id="bookAiLang">
        <option value="Pashto">پښتو Pashto</option>
        <option value="Urdu">اردو Urdu</option>
        <option value="Dari">دری Dari</option>
        <option value="English">English</option></select>`:""}
    ${action==="chapter-summary"?`<p class="muted small">Summarizes the chapter/part you are reading
      (or the first part, from the book page).</p>`:""}
    <div style="display:flex;gap:9px;margin-top:14px;flex-wrap:wrap">
      <button class="btn" id="bookAiBtn" onclick="submitBookAi()">Make it</button>
      <button class="btn ghost" onclick="closeModal()">Close</button></div>
    <div id="bookAiResult" style="margin-top:16px;line-height:1.7"></div>`,true);
  const ov=$("#overlay");if(ov)ov.style.zIndex="130";
}
async function submitBookAi(){
  const mode=document.querySelector('input[name="bookAiMode"]:checked')?.value||"offline";
  bookAiState.mode=mode;
  const out=$("#bookAiResult"),btn=$("#bookAiBtn");
  const body={action:bookAiState.action,mode,chapter:bookAiState.chapter};
  if($("#bookAiText"))body.text=$("#bookAiText").value.trim();
  else if(bookAiState.text)body.text=bookAiState.text;
  if($("#bookAiLang"))body.target_lang=$("#bookAiLang").value;
  if((bookAiState.action==="explain"||bookAiState.action==="translate")&&!body.text){
    toast("Select or paste a paragraph first.");return}
  if(mode==="offline"&&!(await offlineAiReady())){
    out.innerHTML=`<p><b>Offline AI is not downloaded yet.</b><br>
      <span class="muted">Go to Settings → Offline AI and tap Download (484 MB, one time).
      After that this works without internet and without any API key.</span></p>`;
    return;
  }
  if(btn){btn.disabled=true;btn.textContent="Working…"}
  out.innerHTML=`<p class="muted">${mode==="offline"
    ?"Offline AI is working on this computer. A small model can take a little while…"
    :"Online AI is working…"}</p>`;
  try{
    const d=await api(`/api/books/${bookAiState.id}/ai`,
      {method:"POST",body,timeoutMs:900000});
    out.innerHTML=`<div class="summary-doc">${summaryBodyHtml(d.result||"")}</div>
      <p class="small muted">${d.mode==="offline"?"📴 Made offline on this computer."
        :"🌐 Made by Online AI."}</p>`+citationsHtml(d.citations);
    applyLanguage();
  }catch(e){out.innerHTML=`<p><b>⚠️ ${esc(e.message)}</b></p>`}
  if(btn){btn.disabled=false;btn.textContent="Make it"}
}
function readerSelectionText(){
  const sel=window.getSelection();
  return sel?sel.toString().trim().slice(0,3000):"";
}
function readerAi(action){
  if(!readerState)return;
  let text=readerSelectionText();
  if(action==="chapter-summary"&&readerState.content.kind==="chapters"){
    const ch=readerState.content.chapters[readerState.chapter];
    if(ch)text=String(ch.html||"").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim().slice(0,6000);
  }
  if((action==="explain"||action==="translate")&&!text)
    toast("First select a paragraph in the book.");
  openBookAi(readerState.book.id,action,{text,chapter:readerState.chapter||0});
}

/* ---------- AI settings (Settings page card) ---------- */
function aiNormProvider(p){
  p=String(p||"").toLowerCase().replace(/[\s_]+/g,"-");
  if(p.includes("gemini")||p.includes("google"))return "gemini";
  if(p.includes("ollama")||p.includes("lm-studio")||p.includes("lmstudio")||p==="local")return "local";
  if(p.includes("openai")||p.includes("compatible"))return "openai";
  return p||"gemini";
}
async function refreshAiConfig(){
  try{
    const d=await api("/api/ai/settings");
    const s=d&&(d.settings||d.ai);
    if(!s||typeof s!=="object")return false;
    const next={ai_provider:aiNormProvider(s.provider||s.ai_provider||"gemini"),
      ai_model:String(s.model||s.ai_model||""),
      ai_base_url:String(s.base_url||s.ai_base_url||""),
      ai_api_key_set:(s.has_api_key||s.ai_api_key_set==="1"||s.api_key_masked||s.ai_api_key_masked)?"1":"",
      ai_api_key_masked:String(s.api_key_masked||s.ai_api_key_masked||"")};
    const changed=Object.keys(next).some(k=>String(settings[k]||"")!==next[k]);
    settings={...settings,...next};delete settings.ai_api_key;
    return changed;
  }catch(e){return false}
}
function aiConfigFromSettings(){
  const s=settings||{};
  const provider=aiNormProvider(s.ai_provider||s.aiProvider||"gemini");
  return {provider,
    model:String(s.ai_model||s.aiModel||""),
    base_url:String(s.ai_base_url||s.aiBaseUrl||s.ai_baseUrl||""),
    keySet:!!(s.ai_api_key_set==="1"||s.ai_api_key_set===true||s.ai_api_key_masked||s.ai_api_key)};
}
const AI_PROVIDER_HINTS={
  gemini:"Gemini (Google AI): paste your Gemini API key. Leave Base URL empty for Google's address. "+
    "Model example: gemini-2.5-flash. Book text is sent to Google only when you choose “AI online”.",
  openai:"OpenAI-compatible: works with OpenAI and other services with the same API. "+
    "Base URL example: https://api.openai.com/v1 · Model example: gpt-4o-mini. "+
    "Book text is sent to that service only when you choose “AI online”.",
  local:"Local AI (Ollama / LM Studio): runs on your own computer, no internet and no cost, "+
    "but the model needs RAM and can be slow — a small model is best. "+
    "Ollama address: http://localhost:11434 · LM Studio: http://localhost:1234/v1. "+
    "On a phone, “localhost” means the phone itself — use your computer's Wi-Fi address instead. "+
    "No API key is needed for local. Note: saving Local removes any saved online API key."};
function aiSettingsCardHtml(){
  const c=aiConfigFromSettings();
  const opt=(v,l)=>`<option value="${v}" ${c.provider===v?"selected":""}>${l}</option>`;
  return `<div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">🌐 Online AI (optional — Gemini / OpenAI)</h3>
    <p class="muted" style="line-height:1.65"><b>Completely optional — an API key is never required.</b>
    <b>Offline AI</b> (above) and <b>Offline extractive</b> summaries work with no key and no internet.
    Add a Gemini/OpenAI key only if you also want the stronger <b>Online AI</b> choice:
    it sends the book's text in parts to your provider and can cost money from your own account.
    Your API key is stored only on this device and is never shown again after saving.</p>
    <label class="f">Provider</label>
    <select class="input" id="ai_provider" onchange="aiProviderChanged()">
      ${opt("gemini","Gemini (Google AI)")}${opt("openai","OpenAI-compatible")}
      ${opt("local","Local — Ollama / LM Studio (offline)")}</select>
    <p class="muted small" id="ai_hint" style="line-height:1.6;margin-top:8px">${esc(AI_PROVIDER_HINTS[c.provider])}</p>
    <label class="f">Model</label>
    <input class="input" id="ai_model" value="${esc(c.model)}" autocomplete="off"
      placeholder="Model name, for example: gemini-2.5-flash">
    <label class="f">Base URL (server address)</label>
    <input class="input" id="ai_base_url" value="${esc(c.base_url)}" autocomplete="off"
      placeholder="Leave empty for the provider's normal address">
    <label class="f">API key</label>
    <div style="display:flex;gap:8px">
      <input class="input" id="ai_api_key" type="password" value="" autocomplete="new-password"
        placeholder="${c.keySet?"•••••••• saved — leave empty to keep it":"Optional: paste a Gemini/OpenAI key, or leave empty"}">
      <button class="btn ghost" type="button" onclick="toggleAiKeyVis(this)" title="Show / hide key">👁</button>
    </div>
    <div style="display:flex;gap:9px;margin-top:18px;flex-wrap:wrap;align-items:center">
      <button class="btn" onclick="saveAiSettings()">Save AI settings</button>
      <button class="btn ghost" onclick="testAiSettings()">Test connection</button>
      <button class="btn danger" onclick="removeAiKey()">Remove key</button>
      <span class="small muted" id="ai_msg"></span></div></div>`;
}
function aiProviderChanged(){
  const p=$("#ai_provider")?.value||"gemini",hint=$("#ai_hint");
  if(hint)hint.textContent=AI_PROVIDER_HINTS[p]||"";
  const base=$("#ai_base_url"),model=$("#ai_model");
  if(base)base.placeholder=p==="local"?"http://localhost:11434 (Ollama) or http://localhost:1234/v1 (LM Studio)"
    :p==="openai"?"https://api.openai.com/v1":"Leave empty for Google's normal address";
  if(model)model.placeholder=p==="local"?"Model name in Ollama / LM Studio, for example: llama3.1"
    :p==="openai"?"Model name, for example: gpt-4o-mini":"Model name, for example: gemini-2.5-flash";
}
function toggleAiKeyVis(btn){
  const inp=$("#ai_api_key");if(!inp)return;
  inp.type=inp.type==="password"?"text":"password";
  if(btn)btn.textContent=inp.type==="password"?"👁":"🙈";
}
function aiFormValues(){
  return {provider:$("#ai_provider")?.value||"gemini",
    model:($("#ai_model")?.value||"").trim(),
    base_url:($("#ai_base_url")?.value||"").trim(),
    api_key:($("#ai_api_key")?.value||"").trim()};
}
function aiPayload(v){
  const p={provider:v.provider,model:v.model,base_url:v.base_url,
    ai_provider:v.provider,ai_model:v.model,ai_base_url:v.base_url};
  if(v.api_key){p.api_key=v.api_key;p.ai_api_key=v.api_key}
  return p;
}
function aiApplySaved(d,v,typedKey){
  const s=(d&&(d.settings||d.ai))||null;
  settings.ai_provider=v.provider;settings.ai_model=v.model;settings.ai_base_url=v.base_url;
  if(s&&typeof s==="object"&&(s.has_api_key!==undefined||s.api_key_masked!==undefined)){
    settings.ai_api_key_set=s.has_api_key?"1":"";
    settings.ai_api_key_masked=s.api_key_masked||"";
  }else if(typedKey)settings.ai_api_key_set="1";
  if(v.provider==="local"){settings.ai_api_key_set="";settings.ai_api_key_masked=""}
  delete settings.ai_api_key;
  const key=$("#ai_api_key");
  if(key){key.value="";key.type="password";
    key.placeholder=settings.ai_api_key_set==="1"||settings.ai_api_key_masked
      ?"•••••••• saved — leave empty to keep it":"Paste your API key (not needed for Local)"}
}
async function saveAiSettings(){
  const msg=$("#ai_msg"),v=aiFormValues();
  if(msg)msg.textContent="Saving…";
  try{
    let d;
    try{d=await api("/api/ai/settings",{method:"POST",body:aiPayload(v)})}
    catch(e){if(e.status!==404)throw e;
      d=await api("/api/settings",{method:"POST",body:aiPayload(v)})}
    aiApplySaved(d,v,!!v.api_key);
    if(msg)msg.textContent="Saved ✓ Your key stays hidden on this device.";
    toast("AI settings saved");
  }catch(e){if(msg)msg.textContent="Could not save: "+e.message}
}
async function testAiSettings(){
  const msg=$("#ai_msg"),v=aiFormValues();
  if(msg)msg.textContent="Testing… (a local model can take a while to wake up)";
  const paths=["/api/ai/test","/api/ai/settings/test","/api/settings/ai/test"];
  let lastErr=null;
  for(const path of paths){
    try{
      const d=await api(path,{method:"POST",body:aiPayload(v),timeoutMs:90000});
      if(msg)msg.textContent="✅ "+(d.message||d.reply||"Connection works — the model answered.");
      return;
    }catch(e){lastErr=e;if(e.status!==404)break}
  }
  if(msg)msg.textContent="❌ Test failed: "+(lastErr?lastErr.message:"no answer")+
    (v.provider==="local"?" — is Ollama / LM Studio running, with the model downloaded, and the address correct?":"");
}
async function removeAiKey(){
  if(!confirm("Remove your saved API key from this device?\n\nAI online will stop working until you paste a key again. "+
    "Offline summaries keep working."))return;
  const msg=$("#ai_msg");
  try{
    let d;const v=aiFormValues();
    try{d=await api("/api/ai/settings",{method:"POST",
      body:{...aiPayload(v),clear_api_key:true}})}
    catch(e){if(e.status!==404)throw e;
      try{d=await api("/api/ai/settings/remove",{method:"POST",body:{}})}
      catch(e2){if(e2.status!==404)throw e2;
        d=await api("/api/settings",{method:"POST",
          body:{ai_api_key:"",api_key:"",ai_remove_api_key:true,remove_ai_api_key:true}})}}
    settings.ai_api_key_set="";settings.ai_api_key_masked="";delete settings.ai_api_key;
    aiApplySaved(d,aiFormValues(),false);
    settings.ai_api_key_set="";settings.ai_api_key_masked="";
    const key=$("#ai_api_key");if(key)key.placeholder="Paste your API key (not needed for Local)";
    if(msg)msg.textContent="API key removed ✓";
  }catch(e){if(msg)msg.textContent="Could not remove: "+e.message}
}

/* ---------- Book Summary: AI online / Local AI / Offline extractive ----------
   Long structured summary as a resumable chunk job, plus the existing
   one-page Great Reader Notes (quick offline) kept working. */
let summaryState=null;
let summaryJobState={id:null,job:null,driving:false,stop:false,mode:"extractive",saved:null,msg:"",btnSig:""};
const SUMMARY_MODES=[
  ["offline-ai","📴 Offline AI (Qwen3, on this computer)","AI summary with no internet and no API key. "+
    "Download the 484 MB model once in Settings → Offline AI. Small model: simple, private, can be slow."],
  ["ai","🌐 Online AI (optional key)","Strongest long summary. Needs internet + your optional Gemini/OpenAI key in Settings. "+
    "The book's text is sent in parts to your provider and can cost money."],
  ["local","💻 Local AI (offline)","AI on your own computer (Ollama / LM Studio). No internet, no cost, "+
    "book stays private — but needs RAM and can be slow. Set it up in Settings."],
  ["extractive","📝 Offline extractive","No AI, no internet, no key. Built from the book's own "+
    "important sentences on this device. Always works."]];
const summaryModeLabel=m=>(SUMMARY_MODES.find(x=>x[0]===m)||[])[1]||m;
function parseSummarySectionsJs(text){
  const sections=[];let cur=null;
  for(const raw of String(text||"").split(/\n/)){
    const line=raw.trim();
    const head=line.match(/^#{2,4}\s+(.+)$/);
    if(head){cur={title:head[1].trim(),body:""};sections.push(cur);continue}
    if(/^#\s+/.test(line))continue; /* book-title heading */
    if(!cur){if(!line)continue;cur={title:"Overview",body:""};sections.push(cur)}
    cur.body+=(cur.body?"\n":"")+raw;
  }
  return sections.map(s=>({title:s.title,body:s.body.trim()})).filter(s=>s.body);
}
function summaryNormSaved(d,bookId){
  let s=d&&(d.summary||d.saved||(d.title||d.text?d:null));
  if(!s||typeof s!=="object")return null;
  const b=books.find(x=>x.id===bookId)||{};
  if(!s.title&&s.text){
    const sections=parseSummarySectionsJs(s.text);
    const overview=(sections.find(x=>/overview|introduction/i.test(x.title))||sections[0]||{}).body||"";
    s={title:b.title||"Book Summary",author:b.author||"",mode:s.mode||"",
      short_summary:overview.split(/\n\s*\n/)[0].replace(/^[-*•]\s+/gm,"").slice(0,900),
      long_summary:s.text,sections,key_ideas:[],important_lines:[],
      difficult_words:[],questions:[],honest_note:"",created_at:s.created_at||s.updated_at||""};
  }
  return s.title?s:null;
}
function summarySections(s){
  if(Array.isArray(s.sections)&&s.sections.length)
    return s.sections.map(x=>({title:String(x.title||x.heading||""),
      body:String(x.body||x.text||x.content||"")})).filter(x=>x.body||x.title);
  if(Array.isArray(s.chapter_summaries)&&s.chapter_summaries.length)
    return s.chapter_summaries.map((x,i)=>typeof x==="string"
      ?{title:"Part "+(i+1),body:x}
      :{title:String(x.title||x.heading||"Part "+(i+1)),body:String(x.body||x.text||x.summary||"")});
  return [];
}
function summaryLongText(s){
  return String(s.long_summary||s.full_summary||s.summary_text||s.text||"").trim();
}
function summaryText(s){
  const L=[`📝 Book Summary — ${s.title}`,s.author?`by ${s.author}`:"",
    s.mode?`Made with: ${summaryModeLabel(s.mode)}`:"",""];
  if(s.short_summary)L.push("Short summary",s.short_summary,"");
  const secs=summarySections(s),long=summaryLongText(s);
  if(secs.length){L.push("Long summary");
    for(const sec of secs){if(sec.title)L.push("",sec.title);L.push(sec.body)}L.push("")}
  else if(long&&long!==s.short_summary)L.push("Long summary",long,"");
  if((s.key_ideas||[]).length)L.push("Key ideas",...s.key_ideas.map(x=>"• "+x),"");
  if((s.important_lines||[]).length)L.push("Important lines",
    ...s.important_lines.map(x=>`“${x.text}” ${x.location?"("+x.location+")":""}`),"");
  if((s.difficult_words||[]).length)L.push("Difficult words",
    ...s.difficult_words.map(x=>`${x.word} — ${x.en||""} · پښتو: ${x.ps||""} · اردو: ${x.ur||""}`),"");
  if((s.questions||[]).length)L.push("Questions to think",
    ...s.questions.map((x,i)=>(i+1)+". "+x),"");
  if(s.honest_note)L.push(s.honest_note);
  return L.join("\n");
}
/* Plain-text / light-markdown summary -> safe structured HTML. */
function summaryBodyHtml(text){
  const out=[];let list=null;
  const inline=t=>esc(t).replace(/\*\*([^*]+)\*\*/g,"<b>$1</b>");
  const closeList=()=>{if(list){out.push("</"+list+">");list=null}};
  for(const raw of String(text||"").split(/\n/)){
    const line=raw.trim();
    if(!line){closeList();continue}
    const head=line.match(/^#{1,4}\s+(.+)$/)||line.match(/^\*\*([^*]{3,80})\*\*:?$/);
    if(head){closeList();out.push(`<h4>${inline(head[1])}</h4>`);continue}
    const bullet=line.match(/^[-*•]\s+(.+)$/);
    const numbered=line.match(/^\d{1,3}[.)]\s+(.+)$/);
    if(bullet||numbered){
      const kind=numbered?"ol":"ul";
      if(list!==kind){closeList();out.push(`<${kind}>`);list=kind}
      out.push(`<li>${inline((bullet||numbered)[1])}</li>`);continue}
    closeList();out.push(`<p>${inline(line)}</p>`);
  }
  closeList();return out.join("");
}
function summaryDocHtml(s){
  const secs=summarySections(s),long=summaryLongText(s);
  return `<div class="summary-doc">
    <div class="sd-title">${esc(s.title)}</div>
    ${s.author?`<div class="sd-author">by ${esc(s.author)}</div>`:""}
    <div class="sd-meta">${s.mode?esc(summaryModeLabel(s.mode)):""}${s.word_count?` · book: ${Number(s.word_count).toLocaleString()} words`:""}</div>
    ${s.short_summary?`<h4>Short summary</h4>${summaryBodyHtml(s.short_summary)}`:""}
    ${secs.length?`<h4>Long summary</h4>`+secs.map(sec=>
      `${sec.title?`<h5>${esc(sec.title)}</h5>`:""}${summaryBodyHtml(sec.body)}`).join("")
      :(long&&long!==s.short_summary?`<h4>Long summary</h4>${summaryBodyHtml(long)}`:"")}
    ${(s.key_ideas||[]).length?`<h4>Key ideas</h4><ul>${s.key_ideas.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`:""}
    ${(s.important_lines||[]).length?`<h4>Important lines</h4>${s.important_lines.map(x=>
      `<blockquote>“${esc(x.text)}”${x.location?` <span class="small muted">(${esc(x.location)})</span>`:""}</blockquote>`).join("")}`:""}
    ${(s.difficult_words||[]).length?`<h4>Difficult words</h4>${s.difficult_words.map(x=>
      `<p><b>${esc(x.word)}</b> — ${esc(x.en||"")} · <span dir="rtl">پښتو: ${esc(x.ps||"")} · اردو: ${esc(x.ur||"")}</span></p>`).join("")}`:""}
    ${(s.questions||[]).length?`<h4>Questions to think</h4><ol>${s.questions.map(x=>`<li>${esc(x)}</li>`).join("")}</ol>`:""}
    ${s.honest_note?`<p class="small muted" style="margin-top:18px">${esc(s.honest_note)}</p>`:""}
  </div>`;
}
function summaryActionsHtml(){
  return `<div style="display:flex;gap:9px;margin-top:16px;flex-wrap:wrap">
    <button class="btn" onclick="saveSummaryToNotebook(this)">📓 Save to Notebook</button>
    <button class="btn ghost" onclick="downloadSummaryPdf('professional')">⬇ PDF — Professional</button>
    <button class="btn ghost" onclick="downloadSummaryPdf('handwritten')">⬇ PDF — Handwritten style</button>
    <button class="btn ghost" onclick="downloadSummaryPng()">⬇ PNG</button>
    <button class="btn ghost" onclick="shareSummary()">↗ Share</button>
  </div>`;
}
async function openBookSummary(id){
  if(typeof closeBookMenu==="function")closeBookMenu();
  const b=books.find(x=>x.id===id)||{};
  if(summaryJobState.id!==id&&!summaryJobState.driving)
    summaryJobState={id,job:null,driving:false,stop:false,mode:"extractive",saved:null,msg:"",btnSig:""};
  summaryJobState.id=id;
  modal(`<h3 style="margin-top:0;font-size:24px">📝 Book Summary</h3>
    <p class="muted" style="line-height:1.65"><b>${esc(b.title||"")}</b>${b.author?` by ${esc(b.author)}`:""}<br>
    Choose how to make a long summary. It is made in parts — you can pause, close this window,
    or close the app, and <b>Resume</b> continues where it stopped.</p>
    <div class="mode-cards" id="sumModes"></div>
    <div id="sumJobStats"></div>
    <p id="sumJobStatus" class="muted" style="line-height:1.6">Checking saved summary…</p>
    <p id="sumJobMsg" class="small" style="line-height:1.6"></p>
    <div id="sumJobBtns" style="display:flex;gap:9px;margin-top:14px;flex-wrap:wrap"></div>
    <div id="sumResult" style="margin-top:18px"></div>`,true);
  renderSummaryModes();
  try{
    refreshAiConfig();
    const [jobRes,savedRes]=await Promise.allSettled([
      api(`/api/books/${id}/summary/job`),
      api(`/api/books/${id}/summary/saved`)]);
    if(summaryJobState.id!==id)return;
    if(jobRes.status==="fulfilled"){
      const j=jobNorm(jobRes.value);
      if(j||!summaryJobState.driving)summaryJobState.job=j;
      if(j&&j.mode)summaryJobState.mode=j.mode;
    }
    if(savedRes.status==="fulfilled"){
      const s=summaryNormSaved(savedRes.value,id);
      if(s){summaryJobState.saved=s;summaryState={id,s}}
    }
    if(summaryJobState.job&&(summaryJobState.job.summary||summaryJobState.job.final_text)){
      const s=summaryNormSaved(summaryJobState.job.summary||
        {mode:summaryJobState.job.mode,text:summaryJobState.job.final_text},id);
      if(s){summaryJobState.saved=s;summaryState={id,s}}
    }
  }catch(e){summaryJobState.msg=e.message}
  renderSummaryModes();updateSummaryJobUi();renderSummaryResult();
}
function renderSummaryModes(){
  const el=$("#sumModes");if(!el)return;
  const driving=summaryJobState.driving;
  el.innerHTML=SUMMARY_MODES.map(([v,label,desc])=>
    `<label class="mode-card ${summaryJobState.mode===v?"on":""}">
      <input type="radio" name="sumMode" value="${v}" ${summaryJobState.mode===v?"checked":""}
        ${driving?"disabled":""} onchange="summaryJobState.mode=this.value;renderSummaryModes()">
      <span><b>${label}</b><span class="small muted" style="display:block;line-height:1.55;margin-top:3px">${desc}</span></span>
    </label>`).join("");
}
function renderSummaryResult(){
  const el=$("#sumResult");if(!el)return;
  const s=summaryJobState.saved;
  el.innerHTML=s?summaryDocHtml(s)+summaryActionsHtml()
    :`<p class="muted small">No saved summary for this book yet. Choose a way above and press Generate.
       <button class="btn ghost small" style="margin-inline-start:8px" onclick="openQuickSummary(${summaryJobState.id})">
       Quick one-page Great Reader Notes</button></p>`;
}
function updateSummaryJobUi(){
  const st=$("#sumJobStatus"),stats=$("#sumJobStats"),btns=$("#sumJobBtns"),msg=$("#sumJobMsg");
  if(!st||!stats||!btns)return;
  const j=summaryJobState.job,driving=summaryJobState.driving;
  stats.innerHTML=j?jobStatsHtml(j,"parts"):"";
  st.textContent=j?jobStatusText(j,"parts")+
      (j.mode?` · ${summaryModeLabel(j.mode)}`:"")
    :(summaryJobState.saved?"A saved summary is below. Generate again any time to replace it."
      :"Ready. A long book is read in parts, so this can take a while — progress is saved.");
  if(msg)msg.textContent=summaryJobState.msg||"";
  const sig=[j?j.status:"none",driving,jobUnfinished(j),summaryJobState.mode,!!summaryJobState.saved].join("|");
  if(sig===summaryJobState.btnSig)return;
  summaryJobState.btnSig=sig;
  const B=[];
  if(driving){
    B.push(`<button class="btn ghost" onclick="pauseSummaryJob()">⏸ Pause</button>`);
    B.push(`<button class="btn danger" onclick="cancelSummaryJob()">Cancel</button>`);
  }else if(jobUnfinished(j)){
    B.push(`<button class="btn" onclick="resumeSummaryJob()">▶ Resume (${j.remaining} parts left)</button>`);
    if(j.status!=="cancelled")B.push(`<button class="btn danger" onclick="cancelSummaryJob()">Cancel</button>`);
    B.push(`<button class="btn ghost" onclick="restartSummaryJob()">↺ Restart from beginning</button>`);
  }else{
    B.push(`<button class="btn" onclick="generateSummary()">✨ Generate summary</button>`);
    if(j&&j.status==="done")B.push(`<button class="btn ghost" onclick="restartSummaryJob()">↺ Restart from beginning</button>`);
  }
  B.push(`<button class="btn ghost" onclick="closeModal()">Close${driving?" (keeps working)":""}</button>`);
  btns.innerHTML=B.join("");
  renderSummaryModes();
}
async function driveSummaryJob(){
  if(summaryJobState.driving)return;
  const id=summaryJobState.id;
  summaryJobState.driving=true;summaryJobState.stop=false;summaryJobState.msg="";
  summaryJobState.btnSig="";updateSummaryJobUi();
  let stall=0,lastDone=-1;
  try{
    while(!summaryJobState.stop&&summaryJobState.id===id){
      const before=summaryJobState.job;
      const d=await api(`/api/books/${id}/summary/job/step`,{method:"POST",body:{limit:1}});
      const j=jobNorm(d);
      if(j){
        if(summaryJobState.stop&&before&&(before.status==="paused"||before.status==="cancelled"))
          j.status=before.status;
        summaryJobState.job=j;
        const s=summaryNormSaved(j.summary||d.summary||
          (j.final_text?{mode:j.mode,text:j.final_text}:null),id);
        if(s){summaryJobState.saved=s;summaryState={id,s};renderSummaryResult()}
      }
      updateSummaryJobUi();
      const cur=summaryJobState.job;
      if(!cur||cur.status!=="running")break;
      stall=cur.done===lastDone?stall+1:0;lastDone=cur.done;
      if(stall>=6){summaryJobState.msg="No progress in the last steps, so it stopped safely. Press Resume to try again.";
        cur.status="paused";break}
      await yieldUi();
    }
  }catch(e){
    summaryJobState.msg="Stopped: "+e.message+" — progress is saved, press Resume to continue.";
    try{const j=jobNorm(await api(`/api/books/${id}/summary/job`));if(j)summaryJobState.job=j}catch(_){}
    if(summaryJobState.job&&summaryJobState.job.status==="running")summaryJobState.job.status="error";
  }
  summaryJobState.driving=false;summaryJobState.btnSig="";
  const j=summaryJobState.job;
  if(j&&j.status==="done"){
    try{
      const s=summaryNormSaved(await api(`/api/books/${id}/summary/saved`),id);
      if(s){summaryJobState.saved=s;summaryState={id,s}}
    }catch(_){}
    toast("Book summary ready ✅");
    renderSummaryResult();
  }
  updateSummaryJobUi();
}
async function generateSummary(){
  const id=summaryJobState.id,mode=summaryJobState.mode;
  const j=summaryJobState.job;
  if(jobUnfinished(j)&&!confirm("An unfinished summary is saved for this book.\n\n"+
    "Start again from the beginning with “"+summaryModeLabel(mode)+"”? The unfinished parts will be replaced."))
    return;
  if(!jobUnfinished(j)&&summaryJobState.saved&&!confirm(
    "A saved summary already exists for this book.\n\nGenerate a new one with “"+
    summaryModeLabel(mode)+"” and replace it?"))return;
  if(mode==="offline-ai"){
    if(!(await offlineAiReady())){
      summaryJobState.msg="Offline AI is not downloaded yet. Go to Settings → Offline AI and tap Download (484 MB, one time) — or choose Offline extractive now.";
      updateSummaryJobUi();return}
  }else if(mode!=="extractive"){
    await refreshAiConfig();
    const c=aiConfigFromSettings();
    if(mode==="ai"&&c.provider==="local"){
      summaryJobState.msg="Your Settings provider is Local. Choose “Local AI” or “Offline AI” here, or change the provider in Settings → Online AI.";
      updateSummaryJobUi();return}
    if(mode==="local"&&c.provider!=="local"){
      summaryJobState.msg="Local AI is not set up yet. Go to Settings → Online AI, choose “Local — Ollama / LM Studio”, write the model and address, and Test it — or use Offline AI.";
      updateSummaryJobUi();return}
    if(mode==="ai"&&!c.keySet){
      summaryJobState.msg="No Online AI key saved (it is optional). Use Offline AI or Offline extractive now — or add a Gemini/OpenAI key in Settings → Online AI.";
      updateSummaryJobUi();return}
  }
  startSummaryJob(mode,!!(jobUnfinished(j)||summaryJobState.saved||(j&&j.status==="done")));
}
async function startSummaryJob(mode,restart){
  const id=summaryJobState.id;
  try{
    const d=await api(`/api/books/${id}/summary/job/start`,
      {method:"POST",body:{mode,restart:!!restart}});
    summaryJobState.job=jobNorm(d);
    if(summaryJobState.job&&!summaryJobState.job.mode)summaryJobState.job.mode=mode;
    summaryJobState.msg="";summaryJobState.btnSig="";updateSummaryJobUi();
    driveSummaryJob();
  }catch(e){summaryJobState.msg="Could not start: "+e.message;updateSummaryJobUi()}
}
async function restartSummaryJob(){
  if(summaryJobState.driving)return;
  if(!confirm("Restart this summary from the beginning?\n\nThe book will be read again from part 1 "+
    "with “"+summaryModeLabel(summaryJobState.mode)+"”. A saved summary stays until the new one is ready."))
    return;
  startSummaryJob(summaryJobState.mode,true);
}
async function resumeSummaryJob(){
  const id=summaryJobState.id;
  try{
    const j=jobNorm(await api(`/api/books/${id}/summary/job/resume`,{method:"POST",body:{}}));
    if(j)summaryJobState.job=j;
    summaryJobState.msg="";summaryJobState.btnSig="";updateSummaryJobUi();
    driveSummaryJob();
  }catch(e){summaryJobState.msg="Could not resume: "+e.message;updateSummaryJobUi()}
}
async function pauseSummaryJob(){
  summaryJobState.stop=true;
  const id=summaryJobState.id;
  try{
    const j=jobNorm(await api(`/api/books/${id}/summary/job/pause`,{method:"POST",body:{}}));
    if(j)summaryJobState.job=j;
    else if(summaryJobState.job)summaryJobState.job.status="paused";
  }catch(e){summaryJobState.msg="Pause: "+e.message}
  summaryJobState.btnSig="";updateSummaryJobUi();
}
async function cancelSummaryJob(){
  if(!confirm("Cancel this summary?\n\nFinished parts are saved — you can Resume later or Restart from the beginning."))
    return;
  summaryJobState.stop=true;
  const id=summaryJobState.id;
  try{
    const j=jobNorm(await api(`/api/books/${id}/summary/job/cancel`,{method:"POST",body:{}}));
    if(j)summaryJobState.job=j;
    else if(summaryJobState.job)summaryJobState.job.status="cancelled";
  }catch(e){summaryJobState.msg="Cancel: "+e.message}
  summaryJobState.btnSig="";updateSummaryJobUi();
}
/* Existing one-page offline Great Reader Notes, kept working. */
async function openQuickSummary(id){
  modal(`<h3 style="margin-top:0">📝 Great Reader Notes</h3><p class="muted">Reading the book text and making your notebook page…</p>`,true);
  try{
    const d=await api(`/api/books/${id}/summary`,{method:"POST",body:{}});
    const s=d.summary;summaryState={id,s};
    const paper=`background:linear-gradient(#fffdf4,#fff8e6);color:#2b2118;border-radius:10px;
      padding:26px 26px 26px 52px;position:relative;line-height:32px;font-size:17px;
      font-family:'Segoe Script','Bradley Hand','Comic Sans MS',cursive;
      background-image:repeating-linear-gradient(transparent,transparent 31px,rgba(90,140,220,.35) 32px),linear-gradient(#fffdf4,#fff8e6);
      box-shadow:0 8px 30px rgba(0,0,0,.35)`;
    modal(`<h3 style="margin-top:0;font-size:24px">📝 Great Reader Notes</h3>
    <div id="summaryPaper" style="${paper}">
      <div style="position:absolute;left:38px;top:0;bottom:0;width:2px;background:rgba(230,90,90,.5)"></div>
      <div style="font-size:26px;font-weight:bold">${esc(s.title)}</div>
      ${s.author?`<div>by ${esc(s.author)}</div>`:""}
      ${s.short_summary?`<div style="margin-top:16px"><b>Short summary</b><br>${esc(s.short_summary)}</div>`:""}
      ${(s.key_ideas||[]).length?`<div style="margin-top:16px"><b>Key ideas</b>${s.key_ideas.map(x=>`<div>• ${esc(x)}</div>`).join("")}</div>`:""}
      ${(s.important_lines||[]).length?`<div style="margin-top:16px"><b>Important lines</b>${s.important_lines.map(x=>`<div>“${esc(x.text)}” <span style="font-size:13px;opacity:.7">${esc(x.location||"")}</span></div>`).join("")}</div>`:""}
      ${(s.difficult_words||[]).length?`<div style="margin-top:16px"><b>Difficult words</b>${s.difficult_words.map(x=>`<div>${esc(x.word)} — ${esc(x.en||"")} · <span dir="rtl">پښتو: ${esc(x.ps||"")} · اردو: ${esc(x.ur||"")}</span></div>`).join("")}</div>`:""}
      ${(s.questions||[]).length?`<div style="margin-top:16px"><b>Questions to think</b>${s.questions.map((x,i)=>`<div>${i+1}. ${esc(x)}</div>`).join("")}</div>`:""}
      ${s.honest_note?`<div style="margin-top:16px;font-size:13px;opacity:.75">${esc(s.honest_note)}</div>`:""}
    </div>
    <div style="display:flex;gap:9px;margin-top:16px;flex-wrap:wrap">
      <button class="btn" onclick="saveSummaryToNotebook(this)">Save to Notebook</button>
      <button class="btn ghost" onclick="downloadSummaryPdf('professional')">⬇ PDF — Professional</button>
      <button class="btn ghost" onclick="downloadSummaryPdf('handwritten')">⬇ PDF — Handwritten style</button>
      <button class="btn ghost" onclick="downloadSummaryPng()">⬇ PNG</button>
      <button class="btn ghost" onclick="printSummary()">🖨 Print</button>
      <button class="btn ghost" onclick="shareSummary()">↗ Share</button>
      <button class="btn ghost" onclick="openBookSummary(${id})">← Long summary</button>
      <button class="btn ghost" onclick="closeModal()">Close</button>
    </div>`,true);
  }catch(e){toast("Summary failed: "+e.message);openBookSummary(id)}
}
async function saveSummaryToNotebook(btn){
  if(!summaryState)return;
  if(btn){btn.disabled=true;btn.textContent="Saving…"}
  try{
    await api(`/api/books/${summaryState.id}/notes`,{method:"POST",
      body:{kind:"summary",quote:"Book Summary — "+summaryState.s.title,text:summaryText(summaryState.s)}});
    toast("Saved to Notebook ✓");await loadAll();
    if(btn)btn.textContent="Saved to Notebook ✓";
  }catch(e){
    toast("Could not save: "+e.message);
    if(btn){btn.disabled=false;btn.textContent="📓 Save to Notebook"}
  }
}
async function downloadSummaryPdf(style){
  if(!summaryState)return;
  const s=summaryState.s;
  const name=(s.title||"book").replace(/[\\/:*?"<>|]+/g," ").trim()+
    "-summary-"+style+".pdf";
  try{
    toast("Making PDF…");
    const blob=await apiBlob(`/api/books/${summaryState.id}/summary.pdf?style=${encodeURIComponent(style)}`);
    /* On Android, offer the share sheet (WhatsApp / Bluetooth / Files);
       on the computer this is a plain download. */
    if(window.__afghanAndroid){
      const share=window.Capacitor?.Plugins?.Share,fs=window.Capacitor?.Plugins?.Filesystem;
      if(share?.share&&fs?.writeFile){
        const buf=new Uint8Array(await blob.arrayBuffer());let bin="";
        for(let i=0;i<buf.length;i+=32768)bin+=String.fromCharCode(...buf.subarray(i,i+32768));
        const written=await fs.writeFile({path:name,data:btoa(bin),directory:"CACHE"});
        await share.share({title:s.title+" — Summary",files:[written.uri],
          dialogTitle:"Share summary PDF"});
        return;
      }
      const file=new File([blob],name,{type:"application/pdf"});
      if(navigator.canShare&&navigator.canShare({files:[file]})){
        await navigator.share({title:s.title+" — Summary",files:[file]});return;
      }
    }
    downloadBlob(blob,name);
    toast("PDF downloaded ✓");
  }catch(e){
    if(e&&e.name==="AbortError")return;
    toast("PDF failed: "+e.message+" — generate/save the summary first, then try again.");
  }
}
function printSummary(){
  if(!summaryState)return;
  const w=window.open("","_blank");if(!w){toast("Allow popups to print.");return}
  w.document.write(`<html><head><title>${esc(summaryState.s.title)} — Book Summary</title></head>
   <body style="font-family:'Segoe Script','Comic Sans MS',cursive;line-height:32px;padding:40px 40px 40px 70px;
   background-image:repeating-linear-gradient(transparent,transparent 31px,rgba(90,140,220,.35) 32px)">
   <pre style="font:inherit;white-space:pre-wrap">${esc(summaryText(summaryState.s))}</pre>
   <script>window.onload=()=>window.print()<\/script></body></html>`);
  w.document.close();
}
async function shareSummary(){
  if(!summaryState)return;
  const text=summaryText(summaryState.s);
  if(navigator.share){try{await navigator.share({title:summaryState.s.title,text});return}catch(e){}}
  try{await navigator.clipboard.writeText(text);toast("Summary copied — paste it anywhere to share ✓")}
  catch(e){toast("Sharing is not available here. Use PDF or PNG.")}
}
function downloadSummaryPng(){
  if(!summaryState)return;
  const lines=[];
  for(const raw of summaryText(summaryState.s).split("\n")){
    let line=raw;
    while(line.length>72){let cut=line.lastIndexOf(" ",72);if(cut<20)cut=72;lines.push(line.slice(0,cut));line="  "+line.slice(cut).trim()}
    lines.push(line);
  }
  const c=document.createElement("canvas");c.width=1100;c.height=Math.max(700,lines.length*36+90);
  const x=c.getContext("2d");x.fillStyle="#fffdf4";x.fillRect(0,0,c.width,c.height);
  x.strokeStyle="rgba(90,140,220,.4)";x.lineWidth=1;
  for(let y=72;y<c.height;y+=36){x.beginPath();x.moveTo(0,y);x.lineTo(c.width,y);x.stroke()}
  x.strokeStyle="rgba(230,90,90,.55)";x.lineWidth=2;
  x.beginPath();x.moveTo(76,0);x.lineTo(76,c.height);x.stroke();
  x.fillStyle="#2b2118";x.font="24px 'Segoe Script','Comic Sans MS',cursive";
  lines.forEach((l,i)=>x.fillText(l,96,72+i*36));
  c.toBlob(b=>{if(b)downloadBlob(b,summaryState.s.title+"-summary.png")},"image/png");
}

function vSettings(){
  shell(`<div class="card" style="max-width:740px"><h3 style="margin-top:0;font-size:22px">Settings</h3>
    <label class="f">Appearance</label>
    <div class="seg">
      <button class="${theme==="dark"?"active":""}" onclick="setTheme('dark')">Dark library</button>
      <button class="${theme==="light"?"active":""}" onclick="setTheme('light')">Light</button>
    </div>
    <p class="muted small" style="margin-top:9px">Dark is the default. Your choice is remembered on this phone.</p>
    <label class="f">Library name</label><input class="input" id="s_app" value="${esc(settings.app_name||"My Library")}">
    <div class="form-grid">
      <div><label class="f">Reading goal — minutes per day</label><input class="input" id="s_goal_min" type="number" value="${esc(settings.daily_goal_minutes||30)}"></div>
      <div><label class="f">Reading goal — pages per day</label><input class="input" id="s_goal_pages" type="number" value="${esc(settings.daily_goal_pages||20)}"></div>
    </div>
    <label class="f">Language / ژبه / زبان</label>${langSelectHtml()}
    <label style="display:block;margin-top:18px"><input type="checkbox" id="s_auto" ${settings.auto_backup_enabled==="1"?"checked":""}>
      Automatic daily backup (one per day, keeps newest 7)</label>
    <button class="btn" style="margin-top:22px" onclick="saveSettings()">Save settings</button></div>
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">More</h3>
    <div class="more-links">
      <button class="btn ghost" onclick="go('authors')">Authors</button>
      <button class="btn ghost" onclick="go('backup')">Backup & Restore</button>
      <button class="btn ghost" onclick="shareApp()">Share Afghan Reader</button>
      <button class="btn ghost" onclick="signOut()">Sign out</button>
    </div></div>
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">Updates</h3>
    <p class="muted" style="line-height:1.65">Current version: <b>${esc(settings.app_version||"1.0.0")}</b>
    ${settings.update_last_checked?` · Last checked: ${esc(settings.update_last_checked)}`:" · Not checked yet"}
    <br>When a new version is released, the app reminds you here and on the library screen.
    Nothing is installed without your click — Download update opens the installer download.</p>
    <label style="display:block;margin-top:6px"><input type="checkbox" id="s_update_auto"
      ${settings.update_auto_check!=="0"?"checked":""} onchange="saveUpdateAuto()">
      Check for updates automatically when the app starts</label>
    <div style="display:flex;gap:9px;margin-top:16px;flex-wrap:wrap;align-items:center">
      <button class="btn" onclick="manualUpdateCheck()">Check for updates</button>
      <span class="small muted" id="updateMsg"></span></div></div>
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">✨ Auto-Organize All Books</h3>
    <p class="muted" style="line-height:1.65">One button checks every book: clean name and author, real cover,
    language, section and shelf. You see a <b>preview report first</b>, a backup is made before applying,
    your correct fields stay, and nothing is deleted.</p>
    <button class="btn" onclick="openAutoOrganize()">✨ Auto-Organize All Books</button></div>
  ${offlineAiCardHtml()}
  ${aiSettingsCardHtml()}
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">Offline dictionary</h3>
    <p class="muted" style="line-height:1.65">Tap any word while reading — English, پښتو or اردو: meaning in <b>English, پښتو and اردو</b>,
    with <b>150,000 words</b> and all word forms inside the app — <b>no internet and no API key needed</b>.
    Use <b>🔊 Speak</b> to hear the word.</p></div>
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">Sign-in</h3>
    <p class="muted" style="line-height:1.65">With <b>Keep me signed in</b> ticked on the sign-in screen, this phone
    stays signed in for 90 days and renews while you use it — no password every time.
    Sign out any time below.</p>
    <button class="btn danger" onclick="signOutEverywhere()">Sign out everywhere</button></div>
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">About</h3>
    <div class="wm" style="font-size:26px">AFGHAN <b>READER</b></div>
    <p class="muted" style="line-height:1.7;margin-top:10px">
    Version <b>${esc(settings.app_version||"1.0.0")}</b><br>
    Developer: <b>Niaz Ur Rehman Alokozai</b><br>
    A premium personal digital library and book reader — import, organize and
    read your books offline, with real covers, shelves, notes, highlights and
    word meanings in English, پښتو and اردو. Your books stay on this phone.<br>
    <a href="https://github.com/NiazAlokozai/LumenBooks" target="_blank" rel="noopener"
       style="color:var(--accent,#f5a623)">github.com/NiazAlokozai/LumenBooks</a></p></div>
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">Demonstration books</h3>
    <p class="muted">Demo books are marked (DEMO). Remove them before real library counts matter — your real books are never touched.</p>
    <button class="btn ghost" onclick="loadDemo()">Load demonstration books</button>
    <button class="btn danger" onclick="clearDemo()">Remove demonstration books</button></div>
  <div class="card" style="max-width:740px;margin-top:18px"><h3 style="margin-top:0">About formats — honest limits</h3>
    <p class="muted" style="line-height:1.65">PDF, EPUB and TXT read fully here. DOCX text is extracted and read as chapters (original layout may differ).
    MOBI/AZW3 files are stored safely with metadata, but cannot be rendered yet — convert to EPUB/PDF (for example with Calibre) and import that copy.
    Google Drive: download books from your Drive <b>Books</b> folder, then import them here. No Drive login inside the app, so your account stays private.</p></div>
  `,"Settings");
  refreshOfflineAi();
  refreshAiConfig().then(changed=>{if(changed&&view==="settings")render()});
}
async function saveUpdateAuto(){
  const d=await api("/api/settings",{method:"POST",body:{update_auto_check:$("#s_update_auto").checked?"1":"0"}});
  settings=d.settings;toast("Update setting saved");
}
async function saveSettings(){
  const d=await api("/api/settings",{method:"POST",body:{app_name:$("#s_app").value,
    daily_goal_minutes:$("#s_goal_min").value,daily_goal_pages:$("#s_goal_pages").value,
    auto_backup_enabled:$("#s_auto").checked?"1":"0"}});
  settings=d.settings;await loadAll();render();toast("Settings saved");
}
async function clearDemo(){
  if(!confirm("Remove demonstration books only? Your real books stay."))return;
  const d=await api("/api/demo/clear",{method:"POST",body:{}});
  await loadAll();render();toast(`Removed ${d.removed} demonstration book(s)`);
}
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){closeDetail();closeModal();closeDict()}
  if(!readerState)return;
  if(e.key==="Escape")closeReader();
  if(e.target.closest&&e.target.closest("input,textarea,select"))return;
  if(readerState.content.kind==="pdf"){
    if(e.key==="ArrowRight")pdfPage(1);
    if(e.key==="ArrowLeft")pdfPage(-1);
  }
  /* chapter arrows are handled once, by the chapter-reader key handler below */
});


/* ---------- Open with Afghan Reader (double-clicked .epub/.pdf in Windows) ---------- */
let pendingOpenFile=new URLSearchParams(location.search).get("openfile")||"";
if(pendingOpenFile)history.replaceState(null,"",location.pathname);
async function processPendingOpenFile(){
  if(!pendingOpenFile||!token)return;
  const fpath=pendingOpenFile;pendingOpenFile="";
  try{
    toast("Opening book…");
    const d=await api("/api/books/import-path",{method:"POST",body:{path:fpath}});
    await loadAll();render();openReader(d.id);
  }catch(e){toast(e.message)}
}
window.addEventListener("afghan-open-file",e=>{
  pendingOpenFile=String(e.detail||"");processPendingOpenFile();
});


/* ---------- mission: daily word + vocabulary flashcards (offline) ----------
   For readers with no internet and no English course: one useful word a day,
   and flip-cards from words saved in the Notebook (or a starter deck). */
const DAILY_WORDS=["achieve","benefit","challenge","develop","education","focus","goal","habit",
"improve","journey","knowledge","language","memory","opportunity","practice","progress","question",
"remember","success","understand","vocabulary","wisdom","courage","decision","effort","future",
"growth","honest","important","learn","meaning","natural","patience","quality","reason","skill",
"strength","support","thought","useful","value","wonder","ability","attention","believe","create",
"discover","experience"];
let dailyWordOffset=0;
function dailyWord(){
  const d=new Date(),key=d.getFullYear()*372+(d.getMonth()+1)*31+d.getDate();
  return DAILY_WORDS[(key+dailyWordOffset)%DAILY_WORDS.length];
}
function dailyWordHtml(){
  const w=dailyWord();
  return `<div class="daily-word">
    <div><div class="dw-label">Daily word</div><div class="dw-word">${esc(w)}</div></div>
    <div class="dw-actions">
      <button class="btn" onclick="lookupWord('${w}')">See meaning</button>
      <button class="btn ghost" onclick="dailyWordOffset++;render()">Next word</button>
    </div></div>`;
}
let flashIdx=0, flashFlipped=false, flashMeaning="";
function flashDeck(notes){
  const vocab=(notes||[]).filter(n=>n.kind==="vocabulary"&&n.quote);
  if(vocab.length)return vocab.map(n=>({word:n.quote,meaning:n.text||""}));
  return DAILY_WORDS.map(w=>({word:w,meaning:""}));
}
function flashcardsHtml(notes){
  const deck=flashDeck(notes);
  flashIdx=((flashIdx%deck.length)+deck.length)%deck.length;
  const card=deck[flashIdx];
  const fromNotebook=(notes||[]).some(n=>n.kind==="vocabulary");
  return `<div class="card flash-card-wrap">
    <div class="sec-title" style="margin:0 0 6px"><h3>Flashcards</h3><div class="rule"></div>
      <span class="muted small">${flashIdx+1} / ${deck.length}</span></div>
    <p class="muted small" style="margin:0 0 12px">${fromNotebook
      ?"Words you saved while reading. Tap the card to see the meaning."
      :"Starter words. Tap the card to see the meaning — save words while reading and they will appear here."}</p>
    <button class="flash-card ${flashFlipped?"flipped":""}" onclick="flipFlashcard()">
      ${flashFlipped
        ?`<span class="fc-meaning">${esc(flashMeaning||card.meaning||"Loading meaning…")}</span>`
        :`<span class="fc-word">${esc(card.word)}</span><span class="fc-hint">Tap to see meaning</span>`}
    </button>
    <div class="fc-nav">
      <button class="btn ghost" onclick="moveFlashcard(-1)">← Previous</button>
      <button class="btn" onclick="moveFlashcard(1)">Next →</button>
    </div></div>`;
}
async function flipFlashcard(){
  const deck=flashDeck(window._allNotes||[]);
  const card=deck[((flashIdx%deck.length)+deck.length)%deck.length];
  flashFlipped=!flashFlipped;
  if(flashFlipped&&!card.meaning&&!flashMeaning){
    render();
    try{
      const d=await api("/api/dictionary?word="+encodeURIComponent(card.word.toLowerCase()));
      const e=d.entry;
      flashMeaning=[e.en,e.ps&&"پښتو: "+e.ps,e.ur&&"اردو: "+e.ur].filter(Boolean).join(" · ");
    }catch(err){flashMeaning=err.message}
  }
  render();
}
function moveFlashcard(d){flashIdx+=d;flashFlipped=false;flashMeaning="";render()}

/* ---------- mission: read aloud with the phone's own voice (offline TTS) ---------- */
let ttsOn=false;
function stopReadAloud(){
  if(window.speechSynthesis)try{speechSynthesis.cancel()}catch(e){}
  if(ttsOn){ttsOn=false;const b=$("#ttsBtn");if(b){b.textContent="▶ Listen";b.classList.remove("on")}}
}
function toggleReadAloud(){
  if(ttsOn)return stopReadAloud();
  const r=readerState;if(!r)return;
  if(!window.speechSynthesis||!window.SpeechSynthesisUtterance)
    return toast("Read aloud is not available on this phone. Install a text-to-speech voice in Android Settings.");
  let text="";
  if(r.content.kind==="chapters"){
    const ch=r.content.chapters[Math.min(r.chapter,r.content.chapters.length-1)];
    text=chapterText(ch.html);
  }else if(r.content.kind==="pdf"){
    text=$$(".textLayer span").map(s=>s.textContent).join(" ");
    if(!text.trim())return toast("This PDF page has no readable text to read aloud.");
  }
  text=text.replace(/\s+/g," ").trim().slice(0,6000);
  if(!text)return toast("Nothing to read aloud here.");
  stopReadAloud();
  const chunks=text.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g)||[text];
  ttsOn=true;
  const btn=$("#ttsBtn");if(btn){btn.textContent="■ Stop";btn.classList.add("on")}
  chunks.forEach((chunk,i)=>{
    const u=new SpeechSynthesisUtterance(chunk.trim());
    u.lang="en-US";u.rate=0.92;
    if(i===chunks.length-1)u.onend=()=>{ttsOn=false;const b=$("#ttsBtn");
      if(b){b.textContent="▶ Listen";b.classList.remove("on")}};
    speechSynthesis.speak(u);
  });
  toast("Reading aloud — tap Stop any time");
}

/* ---------- mission: share a book / the app (WhatsApp, Bluetooth, ...) ----------
   Native Android share sheet via Capacitor Share + Filesystem when present;
   otherwise the Web Share API, otherwise an honest download/copy fallback.
   Only the user's own book file is shared — no pirated books are bundled. */
const APP_SHARE_TEXT="Afghan Reader — read English books offline and tap any word for its Pashto meaning. Free for Afghan readers:";
const APP_SHARE_URL="https://github.com/NiazAlokozai/LumenBooks/releases";
async function shareApp(){
  const share=window.Capacitor?.Plugins?.Share;
  try{
    if(share?.share){await share.share({title:"Afghan Reader",text:APP_SHARE_TEXT,url:APP_SHARE_URL,dialogTitle:"Share Afghan Reader"});return}
    if(navigator.share){await navigator.share({title:"Afghan Reader",text:APP_SHARE_TEXT,url:APP_SHARE_URL});return}
    await navigator.clipboard.writeText(APP_SHARE_TEXT+" "+APP_SHARE_URL);
    toast("Share text copied — paste it in WhatsApp");
  }catch(e){if(e&&e.name!=="AbortError")toast(APP_SHARE_URL)}
}
async function shareBook(id){
  const b=books.find(x=>x.id===id);if(!b)return;
  toast("Preparing book to share…");
  try{
    const blob=await apiBlob(`/api/books/${id}/download`);
    const share=window.Capacitor?.Plugins?.Share, fs=window.Capacitor?.Plugins?.Filesystem;
    if(share?.share&&fs?.writeFile){
      const buf=new Uint8Array(await blob.arrayBuffer());let bin="";
      for(let i=0;i<buf.length;i+=32768)bin+=String.fromCharCode(...buf.subarray(i,i+32768));
      const written=await fs.writeFile({path:b.file_name,data:btoa(bin),directory:"CACHE"});
      await share.share({title:b.title,text:`${b.title} — shared from Afghan Reader`,
        files:[written.uri],dialogTitle:"Share book"});
      return;
    }
    const file=new File([blob],b.file_name,{type:blob.type||"application/octet-stream"});
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      await navigator.share({title:b.title,files:[file]});return;
    }
    downloadBlob(blob,b.file_name);
    toast("Book file downloaded — send it with WhatsApp or Bluetooth");
  }catch(e){if(e&&e.name!=="AbortError")toast(e.message||"Could not share this book")}
}

/* ---------- dictionary: TAP any word -> bottom sheet, English / Pashto / Urdu ----------
   Touch-first: one tap works in PDF (text layer), ePUB and TXT (chapter text),
   including 1-2 letter words (a, I, is, am, of, to...). Double-click / double-tap
   with a selected short phrase still looks the phrase up. */
const WORD_CHAR=/[A-Za-z'’\u0600-\u06FF\u200c-]/;
function wordFromText(text,i){
  if(!text)return "";
  i=Math.max(0,Math.min(i,text.length));
  /* caret often lands just after the word or on the following space */
  if(i>0&&!WORD_CHAR.test(text[i]||"")&&WORD_CHAR.test(text[i-1]))i--;
  let a=i,b=i;
  while(a>0&&WORD_CHAR.test(text[a-1]))a--;
  while(b<text.length&&WORD_CHAR.test(text[b]))b++;
  return text.slice(a,b).replace(/^[-'’]+|[-'’]+$/g,"");
}
function wordAtPoint(x,y){
  let range=null;
  if(document.caretRangeFromPoint)range=document.caretRangeFromPoint(x,y);
  else if(document.caretPositionFromPoint){const p=document.caretPositionFromPoint(x,y);
    if(p){range=document.createRange();range.setStart(p.offsetNode,p.offset)}}
  if(range&&range.startContainer&&range.startContainer.nodeType===3){
    const w=wordFromText(range.startContainer.textContent,range.startOffset);
    if(w)return w;
  }
  /* Fallback (PDF text-layer spans): estimate the character from the tap position. */
  const el=document.elementFromPoint(x,y);
  const host=el&&el.closest?el.closest(".textLayer span,#pageText p,#pageText li,#pageText h2,#pageText div"):null;
  if(host){
    const rect=host.getBoundingClientRect(),text=host.textContent||"";
    if(rect.width>0&&text){
      const i=Math.floor(((x-rect.left)/rect.width)*text.length);
      return wordFromText(text,i);
    }
  }
  return "";
}
/* ---------- pronunciation (offline dictionary) ---------- */
let dictSentence="";
function captureSentence(word){
  try{
    const sel=window.getSelection();
    let node=sel&&sel.anchorNode;
    if(!node||node.nodeType!==3){
      const pop=$("#dictPop");return dictSentence;
    }
    let text=node.textContent||"";
    const parent=node.parentElement;
    if(parent&&parent.textContent&&parent.textContent.length<1200)text=parent.textContent;
    text=text.replace(/\s+/g," ").trim();
    const sentences=text.match(/[^.!?]+[.!?]+|[^.!?]+$/g)||[text];
    const hit=sentences.find(x=>x.toLowerCase().includes(String(word).toLowerCase()))||sentences[0]||"";
    dictSentence=hit.trim().slice(0,400);
  }catch(e){}
  return dictSentence;
}
function speakWord(){
  const word=(dictEntry&&(dictEntry.english_word||dictEntry.word))||"";
  if(!word)return;
  if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){
    toast("Voice is not available on this device.");return;
  }
  try{
    speechSynthesis.cancel();
    const u=new SpeechSynthesisUtterance(word);
    u.lang="en-US";u.rate=0.82;
    const v=speechSynthesis.getVoices().find(x=>/^en/i.test(x.lang));
    if(v)u.voice=v;
    speechSynthesis.speak(u);
  }catch(e){toast("Voice is not available on this device.")}
}
function wireDictSwipe(pop){
  /* Swipe the sheet down to close it, like a native Android bottom sheet. */
  let startY=null,dy=0;
  pop.addEventListener("touchstart",e=>{
    if(pop.scrollTop>0)return;
    startY=e.touches[0].clientY;dy=0;
  },{passive:true});
  pop.addEventListener("touchmove",e=>{
    if(startY===null)return;
    dy=e.touches[0].clientY-startY;
    if(dy>0)pop.style.transform=`translateY(${dy}px)`;
  },{passive:true});
  pop.addEventListener("touchend",()=>{
    if(startY===null)return;
    startY=null;
    if(dy>90)closeDict();else pop.style.transform="";
    dy=0;
  });
}
let dictEntry=null, dictSeq=0;
async function lookupWord(word){
  word=(word||"").replace(/[’]/g,"'").trim();
  if(!/^[A-Za-z\u0600-\u06FF](?:[A-Za-z0-9\u0600-\u06FF' ,.!?/\u200c-]{0,58})?$/.test(word)||word.split(/\s+/).length>6)return;
  closeDict();
  const seq=++dictSeq;
  const backdrop=document.createElement("div");
  backdrop.className="dict-backdrop";backdrop.id="dictBackdrop";
  backdrop.onclick=closeDict;
  document.body.appendChild(backdrop);
  const pop=document.createElement("div");
  pop.className="dict-pop dict-sheet";pop.id="dictPop";
  pop.setAttribute("role","dialog");pop.setAttribute("aria-label",word);
  pop.innerHTML=`<div class="dict-grab" aria-hidden="true"></div>
    <div class="dict-head"><b>${esc(word)}</b>
    <button class="dict-x" onclick="closeDict()" aria-label="Close">✕</button></div>
    <div class="dict-body muted">Looking up meaning…</div>`;
  document.body.appendChild(pop);
  applyLanguage();
  wireDictSwipe(pop);
  try{
    const d=await api("/api/dictionary?word="+encodeURIComponent(word.toLowerCase()));
    if(seq!==dictSeq||!pop.isConnected)return;
    dictEntry=d.entry;const e=d.entry;
    pop.querySelector(".dict-body").innerHTML=`
      ${e.form_label?`<div class="dict-form">${esc(e.form_label)}</div>`:""}
      ${e.phonetic?`<div class="dict-phon">${esc(e.phonetic)}</div>`:""}
      ${e.en?`<div class="dict-row"><span class="dict-lang">English</span><div>${esc(e.en)}</div></div>`:""}
      ${e.ps?`<div class="dict-row"><span class="dict-lang">پښتو Pashto</span><div class="dict-rtl" dir="rtl">${esc(e.ps)}</div></div>`:""}
      ${e.ur?`<div class="dict-row"><span class="dict-lang">اردو Urdu</span><div class="dict-rtl" dir="rtl">${esc(e.ur)}</div></div>`:""}
      ${e.example?`<div class="dict-ex">“${esc(e.example)}”</div>`:""}
      <div class="dict-foot"><span class="small muted">${e.source==="glossary"?"Offline glossary":e.cached?"Saved on this phone":"Online — now saved offline"}</span>
      <button class="btn ghost small" onclick="speakWord()">🔊 Speak</button><button class="btn small" onclick="saveVocab(this)">Save to Notebook</button></div>`;
    applyLanguage();
  }catch(err){
    if(seq!==dictSeq||!pop.isConnected)return;
    pop.querySelector(".dict-body").innerHTML=`<div>${esc(err.message)}</div>`;
  }
}
function closeDict(){$("#dictPop")?.remove();$("#dictBackdrop")?.remove();dictEntry=null;dictSeq++}
async function saveVocab(btn){
  if(!dictEntry){toast("Open a word meaning first, then save it.");return}
  const e=dictEntry;
  const text=[e.en,e.ps&&"پښتو: "+e.ps,e.ur&&"اردو: "+e.ur].filter(Boolean).join(" · ");
  try{
    if(btn){btn.disabled=true;btn.textContent="Saving…"}
    const d=readerState
      ? await api(`/api/books/${readerState.book.id}/notes`,{method:"POST",body:{kind:"vocabulary",
          page:readerState.content.kind==="pdf"?readerState.page:0,chapter:readerState.chapter,
          quote:e.word,text}})
      : await api("/api/notes/vocabulary",{method:"POST",body:{quote:e.word,text}});
    toast(d.already?`“${e.word}” is already in your Notebook`:`Saved “${e.word}” to Notebook ✓`);
    if(readerState)readerState.notes=(await api(`/api/books/${readerState.book.id}/notes`)).notes;
    await loadAll();
    closeDict();
  }catch(err){
    if(btn){btn.disabled=false;btn.textContent="Save to Notebook"}
    toast("Could not save: "+err.message);
  }
}
/* Tap detection: a real tap, not a scroll or a press-and-hold text selection. */
let tapStart=null;
document.addEventListener("pointerdown",e=>{
  tapStart={x:e.clientX,y:e.clientY,t:Date.now()};
},{passive:true});
document.addEventListener("click",e=>{
  if(!readerState)return;
  if(e.target.closest(".dict-pop,.dict-backdrop"))return;
  if(e.target.closest(".reader-bar,.reader-hint,.toc,.notes-panel,.pdf-thumbs,button,a,input,textarea,select"))return;
  const inText=e.target.closest(".textLayer,#pageText");
  if(!inText){closeDict();return}
  if(tapStart&&(Math.hypot(e.clientX-tapStart.x,e.clientY-tapStart.y)>14||Date.now()-tapStart.t>700))return;
  /* If the user just selected text (press-and-hold) for Highlight, do not steal it. */
  const sel=window.getSelection()?.toString().trim()||"";
  if(sel&&sel.split(/\s+/).length>1)return;
  const word=wordAtPoint(e.clientX,e.clientY);
  if(word)lookupWord(word);
  else closeDict();
});
document.addEventListener("dblclick",e=>{
  if(!readerState)return;
  if(e.target.closest(".reader-bar,.toc,.notes-panel,.pdf-thumbs,.dict-pop"))return;
  const sel=window.getSelection()?.toString().trim()||"";
  const word=sel&&sel.split(/\s+/).length<=6?sel:wordAtPoint(e.clientX,e.clientY);
  if(word)lookupWord(word);
});

document.addEventListener("keydown",e=>{
  if(!readerState||readerState.content.kind!=="chapters")return;
  if(e.target.closest("input,textarea,select"))return;
  if(e.key==="ArrowRight"){readerState.mode==="page"?readerPage(1):gotoChapter(readerState.chapter+1)}
  if(e.key==="ArrowLeft"){readerState.mode==="page"?readerPage(-1):gotoChapter(readerState.chapter-1)}
});

/* ---------- Android back button ----------
   Order: dictionary sheet -> dialog -> book detail -> reader panel -> reader ->
   back to Dashboard -> press again to exit. Uses the Capacitor App plugin when
   present (native backButton event); otherwise a history sentinel gives the
   same behaviour in the WebView/browser. */
let lastRootBack=0;
function handleBack(){
  if($("#dictPop")){closeDict();return true}
  if($("#overlay")){closeModal();return true}
  if($("#detailPanel")){closeDetail();return true}
  if(readerState){
    const r=readerState;
    if(r.showToc||r.showNotes||r.showThumbs||r.showAa||r.showMore||r.searchHits){
      r.showToc=r.showNotes=r.showThumbs=r.showAa=r.showMore=false;r.searchHits=null;
      renderReader();return true;
    }
    closeReader();return true;
  }
  if(token&&view!=="dashboard"){view="dashboard";filter.q="";render();return true}
  const now=Date.now();
  if(now-lastRootBack<2200){
    const app=window.Capacitor?.Plugins?.App;
    if(app?.exitApp){app.exitApp();return true}
    return false; /* browser: let history do its thing */
  }
  lastRootBack=now;
  toast("Press back again to exit");
  return true;
}
(function wireBackButton(){
  const app=window.Capacitor?.Plugins?.App;
  if(app?.addListener){
    app.addListener("backButton",()=>{handleBack()});
    return;
  }
  try{
    if(!history.state||history.state.afghan!=="sentinel")
      history.pushState({afghan:"sentinel"},"");
  }catch(e){}
  window.addEventListener("popstate",()=>{
    if(handleBack()){
      try{history.pushState({afghan:"sentinel"},"")}catch(e){}
    }
  });
})();
boot();
