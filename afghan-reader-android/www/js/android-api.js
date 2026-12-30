"use strict";
/* Afghan Reader Android — on-phone backend.
   Developer: Niaz Ur Rehman Alokozai.
   Replaces the desktop Python /api/* server with IndexedDB storage so the
   same premium UI runs fully offline inside the Android app. Books, notes,
   settings and the 20,007-word glossary + 81,390 word forms live on the phone only. */
(function(){
const VERSION="1.2.9", APP_NAME="Afghan Reader", DEVELOPER="Niaz Ur Rehman Alokozai";
const FORMATS=["pdf","epub","txt","docx","mobi","azw3","mp3","m4a","m4b","ogg","wav","aac","flac","amr","webm"];
const AUDIO_EXTS=["mp3","m4a","m4b","ogg","wav","aac","flac","amr","webm","wma"];
const AUDIO_MIME={mp3:"audio/mpeg",m4a:"audio/mp4",m4b:"audio/mp4",ogg:"audio/ogg",wav:"audio/wav",aac:"audio/aac",flac:"audio/flac",amr:"audio/amr",webm:"audio/webm",wma:"audio/x-ms-wma"};

function cleanMetaText(s){s=String(s||"").replace(/\u0000/g,"");
  if((s.match(/\ufffd/g)||[]).length>=2)s=s.replace(/\ufffd/g,"");
  return s.replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f]/g," ").replace(/\s+/g," ").trim()}
function normalizeSearchTitle(s){let t=cleanMetaText(s);
  t=t.replace(/\[[^\]]*\]|\([^)]*\)/g," ");
  t=t.replace(/\b(pashto|urdu|dari|english)?\s*(meaning|translation|summary|audiobook|ebook|pdf|epub|free download|download)\b/gi," ");
  t=t.replace(/\b\d+(st|nd|rd|th)\s+edition\b|\bedition\b/gi," ");
  t=t.replace(/\s+by\s+[A-Z][\w. ]+$/,"");t=t.replace(/[_\-]+/g," ");
  return t.replace(/\s+/g," ").trim().replace(/^[ .,-]+|[ .,-]+$/g,"")}
function sniffAudio(raw){
  if(!raw||!raw.length)return null;
  const ascii=(a,b)=>String.fromCharCode(...raw.slice(a,b));
  if(ascii(0,3)==="ID3"&&raw.length>10){
    const sz=((raw[6]&0x7f)<<21)|((raw[7]&0x7f)<<14)|((raw[8]&0x7f)<<7)|(raw[9]&0x7f);
    const off=10+sz+((raw[5]&0x10)?10:0);
    if(off>10&&off<raw.length){const inner=sniffAudio(raw.slice(off,off+128));if(inner)return inner}
    return {ext:"mp3",mime:"audio/mpeg",label:"MP3"}}
  if(ascii(0,4)==="RIFF"&&ascii(8,12)==="WAVE")return {ext:"wav",mime:"audio/wav",label:"WAV"};
  if(ascii(4,8)==="ftyp")return {ext:ascii(8,11)==="M4B"?"m4b":"m4a",mime:"audio/mp4",label:"M4A/M4B (AAC in MP4)"};
  if(ascii(0,4)==="OggS")return {ext:"ogg",mime:"audio/ogg",label:"OGG"};
  if(ascii(0,4)==="fLaC")return {ext:"flac",mime:"audio/flac",label:"FLAC"};
  if(ascii(0,5)==="#!AMR")return {ext:"amr",mime:"audio/amr",label:"AMR voice audio"};
  if(raw[0]===0x1a&&raw[1]===0x45&&raw[2]===0xdf&&raw[3]===0xa3)return {ext:"webm",mime:"audio/webm",label:"WebM audio"};
  if(raw.length>2&&raw[0]===0xff&&(raw[1]&0xe0)===0xe0)
    return ((raw[1]>>1)&0x3)===0?{ext:"aac",mime:"audio/aac",label:"AAC"}:{ext:"mp3",mime:"audio/mpeg",label:"MP3"};
  return null}
const mimeFor=(ext,fallback)=>AUDIO_MIME[ext]||(ext==="pdf"?"application/pdf":
  ext==="epub"?"application/epub+zip":fallback||"application/octet-stream");
const DEFAULT_SETTINGS={app_name:"My Library",setup_done:"0",auto_backup_enabled:"1",
  auto_backup_last_date:"",auto_backup_last_file:"",daily_goal_minutes:"30",daily_goal_pages:"20",
  accent:"violet",update_auto_check:"1",
  update_last_checked:"",update_snooze_until:"",update_skip_version:""};
const DEFAULT_SHELVES=[["Computer Science","#38bdf8"],["English Learning","#34d399"],["Psychology","#f472b6"],
  ["Philosophy","#a78bfa"],["Business","#fbbf24"],["Science","#22d3ee"],["Personal Development","#fb923c"],
  ["Fiction","#f87171"],["History","#d4a373"],["Design","#e879f9"],["Free Books","#f2b04e"]];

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

const DEMO_BOOKS=[
 ["The Art of Focus (DEMO)","Demo Author","Personal Development",
  "Chapter 1\nAttention is a skill. Like a muscle, it grows when you use it every day in small, honest steps.\nPut the phone in another room. Open one book. Read ten pages. That is enough for today.\nChapter 2\nSmall steps compound. Ten pages a day is more than three thousand pages in a year.\nDo not wait for a perfect day. Begin with the page in front of you.\nChapter 3\nWhen your mind wanders, notice it kindly and return to the sentence. Returning is the exercise.\nFocus is not force. Focus is returning, again and again."],
 ["Computer Science Basics (DEMO)","Demo Author","Computer Science",
  "Chapter 1\nA computer follows instructions. A program is a list of instructions written so clearly that a machine can follow them.\nVariables remember values. Loops repeat work. Conditions choose a path.\nChapter 2\nData structures organize information: lists, dictionaries, stacks and queues.\nChoose the structure that makes the next step simple.\nChapter 3\nGood programmers read more code than they write. Read, test small pieces, and improve step by step."],
 ["English Stories for Learners (DEMO)","Demo Author","English Learning",
  "Chapter 1\nAli woke before the sun. He made tea, opened his notebook, and wrote three new English words.\nHe read them aloud. He made a sentence with each word. Then he smiled and began his day.\nChapter 2\nAt the market, Ali asked for bread in English. The shopkeeper understood him.\nSmall courage, used every day, becomes confidence.\nChapter 3\nIn the evening Ali read one short story. He did not understand every word, but he understood the heart of it.\nThat is how reading grows."]];
class ApiError extends Error{constructor(code,msg){super(msg);this.code=code}}
const nowIso=()=>{const d=new Date(),p=n=>String(n).padStart(2,"0");
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`};
const kabulToday=()=>new Date(Date.now()+4.5*3600e3).toISOString().slice(0,10);
const escHtml=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function b64ToBytes(b64){const bin=atob(b64||"");const out=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}
function bytesToB64(bytes){let s="";const CH=0x8000;
  for(let i=0;i<bytes.length;i+=CH)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));return btoa(s)}
async function sha256Hex(buf){const h=await crypto.subtle.digest("SHA-256",buf);
  return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,"0")).join("")}
async function hashPassword(pw,saltHex){
  const salt=saltHex?Uint8Array.from(saltHex.match(/../g).map(x=>parseInt(x,16)))
                     :crypto.getRandomValues(new Uint8Array(16));
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(pw),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:120000,hash:"SHA-256"},key,256);
  const hex=a=>[...new Uint8Array(a)].map(b=>b.toString(16).padStart(2,"0")).join("");
  return {hash:hex(bits),salt:hex(salt)}}
/* ---------- IndexedDB ---------- */
let dbPromise=null;
function openDb(){
  if(dbPromise)return dbPromise;
  dbPromise=new Promise((res,rej)=>{
    const rq=indexedDB.open("afghan-reader",1);
    rq.onupgradeneeded=()=>{const db=rq.result;
      for(const s of ["users","sessions","settings","books","files","covers","shelves","notes","reading_sessions","activity","backups","dict_cache"])
        db.createObjectStore(s,{keyPath:"id",autoIncrement:true});};
    rq.onsuccess=()=>res(rq.result);rq.onerror=()=>rej(rq.error)});
  return dbPromise}
function tx(store,mode,fn){return openDb().then(db=>new Promise((res,rej)=>{
  const t=db.transaction(store,mode),os=t.objectStore(store);let out;
  Promise.resolve(fn(os)).then(v=>{out=v}).catch(rej);
  t.oncomplete=()=>res(out);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)}))}
const reqP=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const all=async s=>tx(s,"readonly",os=>reqP(os.getAll()));
const getOne=async(s,id)=>tx(s,"readonly",os=>reqP(os.get(id)));
const put=async(s,v)=>tx(s,"readwrite",os=>reqP(os.put(v)));
const del=async(s,id)=>tx(s,"readwrite",os=>reqP(os.delete(id)));
const clearStore=async s=>tx(s,"readwrite",os=>reqP(os.clear()));
let seeded=false;
async function seed(){
  if(seeded)return;seeded=true;
  const settings=await all("settings");
  if(!settings.length){
    for(const [k,v] of Object.entries(DEFAULT_SETTINGS))await put("settings",{id:k,key:k,value:v});
    for(const [name,color] of DEFAULT_SHELVES)await put("shelves",{name,color,created_at:nowIso()});
  }}
async function getSettings(){await seed();const o={};
  for(const r of await all("settings"))o[r.key]=r.value;return o}
async function setSetting(k,v){await put("settings",{id:k,key:k,value:String(v)})}
async function publicSettings(){const d=await getSettings();
  const keySet=!!String(d.ai_api_key||"").trim();
  for(const k of Object.keys(d))
    if(k==="ai_api_key"||k==="organize_job"||k.startsWith("summary_job_")||k.startsWith("summary_saved_"))
      delete d[k];
  d.ai_provider=d.ai_provider||"gemini";d.ai_model=d.ai_model||"";
  d.ai_base_url=d.ai_base_url||"";
  d.ai_api_key_set=keySet?"1":"";d.ai_api_key_masked=keySet?"••••••••":"";
  d.app_version=VERSION;d.app_display_name=APP_NAME;d.developer=DEVELOPER;
  d.update_repo="NiazAlokozai/LumenBooks";
  return d}
async function logActivity(text){await put("activity",{text,created_at:nowIso()})}
/* ---------- sessions ---------- */
async function createSession(userId,keep){
  const tok=bytesToB64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g,"");
  const exp=new Date(Date.now()+(keep?90*86400e3:12*3600e3));
  await put("sessions",{id:await sha256Hex(new TextEncoder().encode(tok)),user_id:userId,
    created_at:nowIso(),expires_at:exp.toISOString(),persistent:keep?1:0});
  return {token:tok,expires_at:exp.toISOString()}}
async function currentUser(headers){
  const tok=(headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
  if(!tok)return null;
  const s=await getOne("sessions",await sha256Hex(new TextEncoder().encode(tok)));
  if(!s)return null;
  if(s.expires_at&&new Date(s.expires_at)<new Date()){await del("sessions",s.id);return null}
  if(s.persistent){s.expires_at=new Date(Date.now()+90*86400e3).toISOString();await put("sessions",s)}
  return (await getOne("users",s.user_id))||null}
async function requireUser(headers){const u=await currentUser(headers);
  if(!u)throw new ApiError(401,"Please sign in again.");return u}
/* ---------- zip reader (EPUB/DOCX), deflate via DecompressionStream ---------- */
async function unzip(bytes){
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let eocd=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-66000);i--)
    if(dv.getUint32(i,true)===0x06054b50){eocd=i;break}
  if(eocd<0)throw new Error("Not a valid zip-based book file.");
  const count=dv.getUint16(eocd+10,true);let off=dv.getUint32(eocd+16,true);
  const entries={};
  for(let n=0;n<count;n++){
    if(dv.getUint32(off,true)!==0x02014b50)break;
    const method=dv.getUint16(off+10,true),csize=dv.getUint32(off+20,true);
    const nlen=dv.getUint16(off+28,true),elen=dv.getUint16(off+30,true),clen=dv.getUint16(off+32,true);
    const lho=dv.getUint32(off+42,true);
    const name=new TextDecoder().decode(bytes.subarray(off+46,off+46+nlen));
    entries[name]={method,csize,lho};off+=46+nlen+elen+clen}
  async function read(name){
    const e=entries[name];if(!e)return null;
    const nlen=dv.getUint16(e.lho+26,true),elen=dv.getUint16(e.lho+28,true);
    const start=e.lho+30+nlen+elen,comp=bytes.subarray(start,start+e.csize);
    if(e.method===0)return comp.slice();
    if(e.method!==8)throw new Error("Unsupported compression in book file.");
    const stream=new Blob([comp]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer())}
  return {names:Object.keys(entries),read}}
const xmlText=b=>b?new TextDecoder("utf-8").decode(b):"";
function stripTags(s){return String(s||"").replace(/<[^>]+>/g," ").replace(/\s+/g," ").trim()}
function sanitizeHtml(s){
  return String(s||"")
    .replace(/<script[\s\S]*?<\/script>/gi,"").replace(/<style[\s\S]*?<\/style>/gi,"")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi,"").replace(/\son\w+="[^"]*"/gi,"")
    .replace(/\son\w+='[^']*'/gi,"").replace(/href\s*=\s*"javascript:[^"]*"/gi,'href="#"')}
function resolvePath(base,href){
  href=decodeURIComponent((href||"").split("#")[0]);
  if(!href)return "";
  const parts=(base?base.split("/").slice(0,-1):[]).concat(href.split("/")),out=[];
  for(const p of parts){if(p===".." )out.pop();else if(p&&p!==".")out.push(p)}
  return out.join("/")}
async function epubParse(raw){
  const zip=await unzip(raw);
  const container=xmlText(await zip.read("META-INF/container.xml"));
  const opfPath=(container.match(/full-path="([^"]+)"/)||[])[1]||"content.opf";
  const opf=xmlText(await zip.read(opfPath));
  const dc=tag=>{const m=opf.match(new RegExp(`<dc:${tag}[^>]*>([\\s\\S]*?)</dc:${tag}>`,"i"));
    return m?stripTags(m[1]):""};
  const meta={title:dc("title"),author:dc("creator"),publisher:dc("publisher"),
    language:dc("language"),isbn:dc("identifier"),description:dc("description"),
    year:(dc("date")||"").slice(0,4)};
  const manifest={};
  for(const m of opf.matchAll(/<item\s+[^>]*>/gi)){
    const tag=m[0],id=(tag.match(/\bid="([^"]+)"/)||[])[1],
      href=(tag.match(/\bhref="([^"]+)"/)||[])[1],
      type=(tag.match(/\bmedia-type="([^"]+)"/)||[])[1]||"",
      props=(tag.match(/\bproperties="([^"]+)"/)||[])[1]||"";
    if(id&&href)manifest[id]={href:resolvePath(opfPath,href),type,props}}
  const spine=[...opf.matchAll(/<itemref\s+[^>]*idref="([^"]+)"/gi)].map(m=>m[1]);
  /* chapter titles from nav / NCX */
  const titles={};
  for(const item of Object.values(manifest)){
    if(item.props.includes("nav")||item.type.includes("ncx")){
      const t=xmlText(await zip.read(item.href));
      for(const m of t.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi))
        titles[resolvePath(item.href,m[1])]=stripTags(m[2]);
      for(const m of t.matchAll(/<navPoint[\s\S]*?<text>([\s\S]*?)<\/text>[\s\S]*?<content[^>]+src="([^"]+)"/gi))
        titles[resolvePath(item.href,m[2])]=stripTags(m[1]);
    }}
  /* cover image */
  let cover=null;
  const coverId=(opf.match(/<meta[^>]+name="cover"[^>]+content="([^"]+)"/i)||[])[1];
  const coverItem=(coverId&&manifest[coverId])||
    Object.values(manifest).find(i=>i.props.includes("cover-image"))||
    Object.values(manifest).find(i=>/cover/i.test(i.href)&&i.type.startsWith("image/"));
  if(coverItem){const b=await zip.read(coverItem.href);
    if(b&&b.length)cover={bytes:b,mime:coverItem.type||"image/jpeg"}}
  const chapters=[];
  for(const id of spine){
    const item=manifest[id];if(!item||!/html|xml/.test(item.type))continue;
    let html=xmlText(await zip.read(item.href));if(!html)continue;
    const body=(html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)||[])[1]||html;
    let clean=sanitizeHtml(body);
    /* inline chapter images so they show offline */
    const imgRefs=[...clean.matchAll(/<img[^>]+src="([^"]+)"/gi)];
    for(const m of imgRefs){
      if(/^(data:|https?:)/i.test(m[1]))continue;
      const p=resolvePath(item.href,m[1]),b=await zip.read(p);
      if(b&&b.length<3e6){
        const mime=/\.png$/i.test(p)?"image/png":/\.gif$/i.test(p)?"image/gif":
          /\.svg$/i.test(p)?"image/svg+xml":"image/jpeg";
        clean=clean.split(m[1]).join(`data:${mime};base64,${bytesToB64(b)}`)}}
    const heading=stripTags((clean.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)||[])[1]||"");
    chapters.push({title:titles[item.href]||heading||`Chapter ${chapters.length+1}`,html:clean})}
  if(!chapters.length)throw new Error("No readable chapters found in this EPUB.");
  return {meta,chapters,cover}}
async function docxParse(raw){
  const zip=await unzip(raw);
  const xml=xmlText(await zip.read("word/document.xml"));
  const paras=[...xml.matchAll(/<w:p[\s>][\s\S]*?<\/w:p>/g)].map(p=>
    [...p[0].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map(t=>t[1]).join(""))
    .map(s=>s.replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"'))
    .filter(s=>s.trim());
  return {meta:{},paras}}
function chaptersFromText(text){
  const lines=String(text||"").split(/\r?\n/),chapters=[];let cur=null;
  for(const line of lines){
    if(/^\s*(chapter|part|section)\s+[\dIVX]+/i.test(line)||(cur&&cur.paras.length>60&&line.trim()&&line.length<70&&line===line.toUpperCase())){
      cur={title:line.trim()||`Chapter ${chapters.length+1}`,paras:[]};chapters.push(cur);continue}
    if(!cur){cur={title:"Chapter 1",paras:[]};chapters.push(cur)}
    if(line.trim())cur.paras.push(line.trim())}
  if(!chapters.length)chapters.push({title:"Chapter 1",paras:["(Empty book)"]});
  return chapters.map(c=>({title:c.title,
    html:c.paras.map(p=>`<p>${escHtml(p)}</p>`).join("")}))}
function cleanTitle(fn){return fn.replace(/\.[^.]+$/,"").replace(/[_-]+/g," ").replace(/\s+/g," ").trim()||"Untitled"}
function pdfPageCount(raw){
  const s=new TextDecoder("latin1").decode(raw);
  const counts=[...s.matchAll(/\/Count\s+(\d+)/g)].map(m=>+m[1]);
  const pages=(s.match(/\/Type\s*\/Page[^s]/g)||[]).length;
  return Math.max(0,...counts,pages)}
function pdfMeta(raw){
  const s=new TextDecoder("latin1").decode(raw.slice(0,400000));
  const grab=k=>{const m=s.match(new RegExp(`/${k}\\s*\\((?:\\\\.|[^()\\\\]){1,400}\\)`));
    if(!m)return "";
    let inner=m[0].slice(m[0].indexOf("(")+1,-1);
    const bytes=new Uint8Array([...inner].map(ch=>ch.charCodeAt(0)&0xff));
    if(bytes[0]===0xfe&&bytes[1]===0xff)return cleanMetaText(new TextDecoder("utf-16be").decode(bytes.slice(2)));
    if(bytes[0]===0xff&&bytes[1]===0xfe)return cleanMetaText(new TextDecoder("utf-16le").decode(bytes.slice(2)));
    if(bytes.length>=4&&bytes[0]===0&&bytes[2]===0)return cleanMetaText(new TextDecoder("utf-16be").decode(bytes));
    try{return cleanMetaText(new TextDecoder("utf-8",{fatal:true}).decode(bytes))}
    catch(e){return cleanMetaText(inner.replace(/\\([()\\])/g,"$1"))}};
  return {title:grab("Title"),author:grab("Author")}}
/* ---------- books ---------- */
async function bookDict(b){
  const shelves=await all("shelves"),notes=await all("notes");
  const clean={...b};for(const f of ["title","author","publisher","genre","language","description"])
    if(clean[f])clean[f]=cleanMetaText(clean[f]);
  return {...clean,content_text:undefined,
    shelves:(b.shelf_ids||[]).map(id=>(shelves.find(s=>s.id===id)||{}).name).filter(Boolean),
    notes_count:notes.filter(n=>n.book_id===b.id).length,
    position:b.position||{}}}
async function importBook(item,fast){const r=await importBookResult(item,fast);return r.id}
async function importBookResult(item,fast){
  const name=String(item.name||"book").split(/[\\/]/).pop();
  const ext=(name.split(".").pop()||"").toLowerCase();
  if(!FORMATS.includes(ext))throw new ApiError(400,`Unsupported file type: ${name}. Use PDF, EPUB, TXT, DOCX or MOBI.`);
  const raw=b64ToBytes(item.data||"");
  if(!raw.length)throw new ApiError(400,`${name} is empty.`);
  if(raw.length>200*1024*1024)throw new ApiError(400,`${name} is too large (max 200 MB).`);
  const hash=await sha256Hex(raw);
  const books=await all("books");
  const dup=books.find(b=>b.file_hash===hash);
  if(dup)return {id:dup.id,duplicate:true};
  let meta={},content="",pages=0,cover=null;
  try{
    if(ext==="epub"&&fast&&raw.length>25*1024*1024){meta={}}
    else if(ext==="epub"){const r=await epubParse(raw);meta=r.meta;cover=r.cover;
      content=r.chapters.map(c=>stripTags(c.html)).join(" ").slice(0,400000);pages=r.chapters.length}
    else if(ext==="docx"){const r=await docxParse(raw);content=r.paras.join("\n").slice(0,400000);
      pages=Math.max(1,Math.floor(content.length/1800))}
    else if(ext==="txt"){content=new TextDecoder().decode(raw).slice(0,400000);
      pages=Math.max(1,Math.floor(content.length/1800))}
    else if(ext==="pdf"){
      if(new TextDecoder().decode(raw.slice(0,4))!=="%PDF")
        throw new ApiError(400,`${name} is not a real PDF file.`);
      meta=pdfMeta(raw);pages=pdfPageCount(raw)}
  }catch(e){if(e instanceof ApiError)throw e;meta=meta||{}}
  let realExt=ext;
  if(AUDIO_EXTS.includes(ext)){const sn=sniffAudio(raw.slice(0,262144));if(sn)realExt=sn.ext}
  meta=Object.fromEntries(Object.entries(meta||{}).map(([k,v])=>[k,cleanMetaText(v)]));
  const title=(meta.title||"").trim()||cleanTitle(name);
  const book={title,author:meta.author||"",publisher:meta.publisher||"",year:meta.year||"",
    isbn:meta.isbn||"",language:meta.language||"",genre:item.genre||(AUDIO_EXTS.includes(ext)?"Audiobook":""),description:meta.description||"",
    format:realExt,file_name:name,stored_name:name,cover_name:cover?"cover":"",cover_source:cover?"epub":"",
    file_size:raw.length,pages,progress:0,position:{},status:"want",favorite:0,rating:0,
    content_text:content,demo:0,added_at:nowIso(),last_opened:"",file_hash:hash,shelf_ids:[]};
  const _sug=suggestShelfName(book.genre,book.title,book.author,name);
  if(_sug){
    let _sh=(await all("shelves")).find(x=>x.name===_sug);
    if(!_sh){const _id=await put("shelves",{name:_sug,color:_sug==="Design"?"#e879f9":"#7c5cff",created_at:nowIso()});_sh={id:_id,name:_sug}}
    book.shelf_ids=[_sh.id];
  }
  const id=await put("books",book);
  await put("files",{id,bytes:raw,mime:(sniffAudio(raw.slice(0,262144))||{}).mime||mimeFor(realExt)});
  if(cover)await put("covers",{id,bytes:cover.bytes,mime:cover.mime});
  await logActivity(`Imported “${title}”`);
  return {id,duplicate:false}}
async function readContent(book){
  const f=await getOne("files",book.id);
  if(!f)throw new ApiError(404,"Book file is missing from the library.");
  const raw=f.bytes instanceof Uint8Array?f.bytes:new Uint8Array(f.bytes);
  if(book.format==="epub"){const r=await epubParse(raw);
    return {kind:"chapters",format:"epub",chapters:r.chapters}}
  if(book.format==="docx"){const r=await docxParse(raw);
    return {kind:"chapters",chapters:chaptersFromText(r.paras.join("\n"))}}
  if(book.format==="txt")return {kind:"chapters",
    chapters:chaptersFromText(new TextDecoder().decode(raw))};
  if(book.format==="pdf")return {kind:"pdf",pages:book.pages,text:(book.content_text||"").slice(0,200000)};
  if(AUDIO_EXTS.includes(book.format)){const sn=sniffAudio(raw.slice(0,262144));
    return {kind:"audio",format:sn?sn.ext:book.format,mime:sn?sn.mime:"",detected:sn?sn.label:""}}
  return {kind:"unsupported",message:"MOBI/AZW3 is stored safely in your library, but this app cannot render it yet. Convert it to EPUB or PDF (for example with Calibre) and import that copy to read here."}}
/* ---------- Book Summary / Great Reader Notes (offline, extractive) ----------
   No AI and no internet: sentences are scored from the book's own text
   (term frequency + position + cue words), then picked with a diversity
   penalty so the notes cover different parts/ideas instead of repeating
   near-identical lines. Difficult words come from the offline glossary. */
const SUMMARY_STOP=new Set(("the a an and or but if then else when while of to in on at for with by from as into over under after before between through during about against within without upon per via is am are was were be been being have has had do does did done will would shall should can could may might must ought i you he she it we they me him her us them my your his its our their mine yours hers ours theirs this that these those there here what which who whom whose where why how all any some no not only own same so than too very just also more most other such because until again further once out up down off above below both each few many much one two first second said say says asked ask replied reply cried exclaimed whispered shouted answered added remarked observed").split(" "));
const SUMMARY_GENERIC=new Set(("chapter chapters page pages book books author reader readers reading read text story stories part section volume edition contents preface introduction appendix illustration illustrations figure table isbn copyright published publisher printing printed rights reserved").split(" "));
const SUMMARY_CUES=/\b(important|key|main|remember|learn|lesson|because|therefore|however|result|reason|must|should|never|always|first|finally|in fact|for example|means|shows|teaches|truth|idea|purpose|goal|success|failure|change|choice|power|love|life|death|fear|hope|courage|wisdom|knowledge|freedom)\b/gi;
function summaryWordCount(text){
  return (String(text||"").match(/[\p{L}\p{N}]+(?:['\u2019-][\p{L}]+)*/gu)||[]).length}
function summaryTokens(text){
  return (String(text||"").toLowerCase().match(/[a-z][a-z'\u2019-]*/g)||[])
    .map(w=>w.replace(/\u2019/g,"'").replace(/'s$/,"").replace(/^-+|-+$/g,""))
    .filter(w=>w.length>1)}
function summaryDecode(s){
  return String(s||"")
    .replace(/&#x([0-9a-f]+);/gi,(m,h)=>String.fromCodePoint(parseInt(h,16)))
    .replace(/&#(\d+);/g,(m,d)=>String.fromCodePoint(+d))
    .replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<")
    .replace(/&gt;/gi,">").replace(/&quot;/gi,'"').replace(/&apos;/gi,"'")}
function summaryHtmlText(html){
  return summaryDecode(String(html||"")
    .replace(/<script[\s\S]*?<\/script>/gi," ").replace(/<style[\s\S]*?<\/style>/gi," ")
    .replace(/<\/(p|div|h[1-6]|li|blockquote|tr)>/gi,"\n\n").replace(/<br\s*\/?>/gi,"\n")
    .replace(/<[^>]+>/g," "))
    .replace(/[ \t]+/g," ").replace(/\n{3,}/g,"\n\n").trim()}
function summarySegmentsFromText(text){
  const segments=[];let cur={title:"",lines:[]};
  const push=()=>{const t=cur.lines.join("\n").trim();
    if(t)segments.push({title:cur.title,text:t})};
  for(const rawLine of String(text||"").split(/\r?\n/)){
    const line=rawLine.trim();
    const heading=line.length<=80&&
      /^(chapter|part|book|section|lesson)\s+([\divx]+|[a-z]+)\b.*$/i.test(line);
    if(heading&&(cur.lines.join(" ").trim().length>200||!segments.length&&cur.lines.join(" ").trim())){
      push();cur={title:line.replace(/\s+/g," "),lines:[]};continue}
    if(heading&&!cur.lines.join(" ").trim()){cur.title=line.replace(/\s+/g," ");continue}
    if(line)cur.lines.push(line);
    else if(cur.lines.length&&cur.lines[cur.lines.length-1]!=="")cur.lines.push("")}
  push();
  return segments.length?segments:[{title:"",text:String(text||"").trim()}]}
function summaryCleanSentence(s){
  return summaryDecode(s).replace(/\u00ad/g,"").replace(/\s+/g," ").trim()
    .replace(/^[\s>*#\-–—•·]+/,"").replace(/^\d{1,4}[.)]\s+/,"")
    .replace(/\s+([,.;:!?])/g,"$1").trim()}
function summarySplitSentences(segments,relaxed,lineMode){
  const out=[],seen=new Set();
  const boiler=/project gutenberg|gutenberg|copyright|all rights reserved|table of contents|transcriber|produced by|isbn|https?:\/\/|www\.|illustration|list of illustrations|end of (the )?project/i;
  let charBase=0;
  segments.forEach((seg,segIdx)=>{
    let inSeg=0;
    /* Wrapped TXT lines are one paragraph: unwrap single newlines, keep
       blank-line paragraph breaks. lineMode is only a poetry/list fallback. */
    const paras=lineMode?String(seg.text||"").split(/\n+/)
      :String(seg.text||"").split(/\n\s*\n+/).map(p=>p.replace(/\n/g," "));
    for(const para of paras){
      /* Protect abbreviations / initials / decimals before splitting. */
      const guarded=para
        .replace(/\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|U\.S|U\.K)\./gi,m=>m.replace(/\./g,"\u0001"))
        .replace(/\b([A-Z])\./g,"$1\u0001")
        .replace(/(\d)\.(\d)/g,"$1\u0001$2");
      const parts=guarded.match(/[^.!?]+[.!?]+["'\u201d\u2019)\]]*|[^.!?]+$/g)||[];
      for(const part of parts){
        const text=summaryCleanSentence(part.replace(/\u0001/g,"."));
        const words=text.split(/\s+/).filter(Boolean);
        const minWords=relaxed?4:6,maxWords=relaxed?60:48;
        if(words.length<minWords||words.length>maxWords)continue;
        if(text.length<(relaxed?25:35)||text.length>380)continue;
        if(boiler.test(text))continue;
        const alphaWords=words.filter(w=>/[A-Za-z]/.test(w)).length;
        if(alphaWords<words.length*0.75)continue;
        if((text.match(/\d/g)||[]).length>Math.max(6,text.length*0.12))continue;
        if(words.filter(w=>w.length>1&&w===w.toUpperCase()&&/[A-Z]/.test(w)).length>words.length*0.4)continue;
        if(!relaxed&&!/^[A-Z0-9"'\u201c\u2018(]/.test(text))continue;
        const key=text.toLowerCase().replace(/[^a-z0-9 ]/g,"").replace(/\s+/g," ").trim();
        if(!key||seen.has(key))continue;seen.add(key);
        out.push({text,index:out.length,segIdx,segTitle:seg.title||"",
          inSeg:inSeg++,charPos:charBase+Math.max(0,seg.text.indexOf(text.slice(0,40))),
          tokens:new Set(summaryTokens(text).filter(w=>w.length>=3&&!SUMMARY_STOP.has(w)))})}}
    charBase+=String(seg.text||"").length+1});
  return out}
function summaryJaccard(a,b){
  if(!a.size||!b.size)return 0;let both=0;
  for(const w of a)if(b.has(w))both++;
  return both/(a.size+b.size-both)}
function summarySelect(pool,count,segmentCount){
  const ranked=[...pool].sort((a,b)=>b.score-a.score).slice(0,300);
  const picked=[];
  while(picked.length<Math.min(count,ranked.length)){
    let best=null,bestScore=-Infinity;
    for(const cand of ranked){
      if(picked.includes(cand))continue;
      let overlap=0;
      for(const p of picked)overlap=Math.max(overlap,summaryJaccard(cand.tokens,p.tokens));
      let adj=cand.norm-0.38*overlap;
      if(segmentCount>1&&picked.length&&!picked.some(p=>p.segIdx===cand.segIdx))adj+=0.05;
      const third=Math.min(2,Math.floor(cand.rel*3));
      if(picked.length&&!picked.some(p=>Math.min(2,Math.floor(p.rel*3))===third))adj+=0.04;
      if(adj>bestScore){bestScore=adj;best=cand}}
    if(!best)break;picked.push(best)}
  return picked}
async function summaryDifficultWords(text,freq,selectedTokens,skipWords,totalWords){
  const capCount={},totalCount={};
  for(const m of String(text||"").matchAll(/[A-Za-z][A-Za-z'\u2019-]+/g)){
    const w=m[0].toLowerCase().replace(/\u2019/g,"'").replace(/'s$/,"");
    totalCount[w]=(totalCount[w]||0)+1;
    if(/^[A-Z]/.test(m[0]))capCount[w]=(capCount[w]||0)+1}
  const maxFreq=Math.max(10,Math.floor(totalWords/2500));
  const candidates=[];
  for(const [word,count] of freq){
    if(word.length<7||count>maxFreq)continue;
    if(SUMMARY_STOP.has(word)||SUMMARY_GENERIC.has(word)||skipWords.has(word))continue;
    if(!/^[a-z]+$/.test(word))continue;
    if(count>1&&(capCount[word]||0)/Math.max(1,totalCount[word]||count)>0.7)continue;
    let score=word.length*1.2+(count===1?4:count<=3?3:count<=8?1.5:0.5);
    if(selectedTokens.has(word))score+=3;
    if(/(tion|sion|ness|ity|ous|ive|ology|phobia|ism|ist|ance|ence|ment|able|ible|ful|less)$/.test(word))score+=2;
    if(/(ing|ed|ly|er|est)$/.test(word))score-=1;
    candidates.push({word,count,score})}
  candidates.sort((a,b)=>b.score-a.score||a.word.localeCompare(b.word));
  try{await glossary()}catch(e){return []}
  const out=[],seenBase=new Set();
  for(const cand of candidates.slice(0,70)){
    let entry=null;
    try{entry=await offlineEntry(cand.word)}catch(e){entry=null}
    if(!entry)continue;
    const en=String(entry.en||"").trim(),ps=String(entry.ps||"").trim(),ur=String(entry.ur||"").trim();
    if(!en||(!ps&&!ur)||/^a name\b/i.test(en))continue;
    const base=String(entry.base||cand.word).toLowerCase();
    if(seenBase.has(base))continue;seenBase.add(base);
    out.push({word:cand.word,en:en.slice(0,220),ps,ur,
      _score:cand.score+(ps&&ur?2:0)});
    if(out.length>=24)break}
  return out.sort((a,b)=>b._score-a._score).slice(0,12)
    .map(({word,en,ps,ur})=>({word,en,ps,ur}))}
async function bookSummary(book){
  const title=cleanMetaText(book.title||"Untitled")||"Untitled";
  const author=cleanMetaText(book.author||"");
  const format=String(book.format||"").toLowerCase();
  const empty=(note,wordCount)=>({title,author,short_summary:"",important_lines:[],
    key_ideas:[],difficult_words:[],questions:[],honest_note:note,word_count:wordCount||0});
  if(AUDIO_EXTS.includes(format))
    return empty("This is an audiobook and no written transcript is stored in Afghan Reader, so an honest summary cannot be made offline from the sound alone. Import a text copy (EPUB, TXT or a text PDF) of the same book to make Great Reader Notes.",0);
  const stored=String(book.content_text||"");
  let segments=[],source="stored",unsupportedNote="";
  if(summaryWordCount(stored)>=80){
    segments=summarySegmentsFromText(stored);
  }else{
    let fallback=[];
    try{
      const content=await readContent(book);
      if(content.kind==="chapters")
        fallback=(content.chapters||[]).map(c=>({title:cleanMetaText(c.title||""),
          text:summaryHtmlText(c.html||"")})).filter(s=>s.text);
      else if(content.kind==="pdf"&&content.text)
        fallback=summarySegmentsFromText(content.text);
      else if(content.kind==="audio")
        return empty("This is an audiobook and no written transcript is stored in Afghan Reader, so an honest summary cannot be made offline from the sound alone. Import a text copy (EPUB, TXT or a text PDF) of the same book to make Great Reader Notes.",0);
      else if(content.kind==="unsupported")
        unsupportedNote="This book format cannot be read as text inside Afghan Reader yet, so no honest summary can be made from it offline. Convert it to EPUB or TXT and import that copy to make Great Reader Notes.";
    }catch(e){/* fall through to whatever stored text exists */}
    const fallbackWords=fallback.reduce((a,s)=>a+summaryWordCount(s.text),0);
    if(fallbackWords>summaryWordCount(stored)){segments=fallback;source="chapters"}
    else if(stored.trim())segments=summarySegmentsFromText(stored);
    else segments=fallback}
  const fullText=segments.map(s=>s.text).join("\n");
  const wordCount=summaryWordCount(fullText);
  if(wordCount<25){
    if(unsupportedNote)return empty(unsupportedNote,wordCount);
    if(format==="pdf")
      return empty("No readable text was found in this PDF. It may be a scanned / picture-only PDF, and Afghan Reader cannot read pictures of pages offline (no OCR), so no honest summary can be made. Import a text PDF, EPUB or TXT copy to make Great Reader Notes.",wordCount);
    return empty(wordCount
      ?`Only ${wordCount} readable word${wordCount===1?"":"s"} were found in this book, which is not enough for an honest summary.`
      :"No readable text was found in this book, so no honest summary can be made offline. Import an EPUB, TXT or text-PDF copy to make Great Reader Notes.",wordCount)}
  let sentences=summarySplitSentences(segments,false);
  if(sentences.length<3)sentences=summarySplitSentences(segments,true);
  if(sentences.length<3)sentences=summarySplitSentences(segments,true,true);
  if(sentences.length<2)
    return empty(`Readable text was found (${wordCount.toLocaleString()} words), but it does not contain enough complete sentences for an honest extractive summary.`,wordCount);
  /* Term frequency over the whole text. */
  const freq=new Map();
  for(const w of summaryTokens(fullText))
    if(w.length>=3&&!SUMMARY_STOP.has(w))freq.set(w,(freq.get(w)||0)+1);
  const titleWords=new Set(summaryTokens(title+" "+author));
  const totalChars=Math.max(1,fullText.length);
  let maxScore=0.0001;
  for(const s of sentences){
    s.rel=Math.min(1,s.index/Math.max(1,sentences.length-1));
    let tf=0;for(const w of s.tokens)tf+=Math.log1p(freq.get(w)||0);
    tf=s.tokens.size?tf/Math.sqrt(s.tokens.size):0;
    let score=tf;
    if(s.rel<0.08)score+=0.55*(1-s.rel/0.08);
    else if(s.rel<0.2)score+=0.15;
    if(s.rel>0.92)score+=0.18;
    if(s.inSeg<3)score+=0.30/(s.inSeg+1);
    const cues=(s.text.match(SUMMARY_CUES)||[]).length;
    score+=Math.min(0.45,cues*0.15);
    let titleHits=0;for(const w of s.tokens)if(titleWords.has(w))titleHits++;
    score+=Math.min(0.36,titleHits*0.12);
    const wc=s.text.split(/\s+/).length;
    if(wc>=12&&wc<=30)score+=0.25;else if(wc>40||wc<8)score-=0.2;
    if((s.text.match(/["\u201c\u201d]/g)||[]).length>2)score-=0.25;
    if(/^["\u201c\u2018]/.test(s.text))score-=0.35;
    if((s.text.match(/\u201c/g)||[]).length!==(s.text.match(/\u201d/g)||[]).length)score-=0.35;
    if(/[,;:]$/.test(s.text))score-=0.45;
    if(/[?!]$/.test(s.text))score-=0.1;
    s.score=score;if(score>maxScore)maxScore=score}
  for(const s of sentences)s.norm=s.score/maxScore;
  const importantCount=Math.max(6,Math.min(10,Math.round(wordCount/1200)||6));
  const summaryCount=Math.max(4,Math.min(6,Math.round(wordCount/1800)||4));
  const important=summarySelect(sentences,importantCount,segments.length);
  const summaryPicks=summarySelect(important,Math.min(summaryCount,important.length),segments.length)
    .sort((a,b)=>a.index-b.index);
  const locationOf=s=>{
    if(s.segTitle&&segments.length>1)return s.segTitle;
    if(s.segTitle&&!/^chapter 1$/i.test(s.segTitle))return s.segTitle;
    return `About ${Math.max(1,Math.min(99,Math.round((s.charPos/totalChars)*100)||Math.round(s.rel*100)))}% through the book`};
  const importantLines=[...important].sort((a,b)=>a.index-b.index)
    .map(s=>({text:s.text,location:locationOf(s)}));
  /* Key ideas: strongest repeated terms, each with its best supporting
     sentence that is not already in the short summary. */
  const topTerms=[...freq.entries()]
    .filter(([w,c])=>w.length>=4&&!SUMMARY_GENERIC.has(w)&&!titleWords.has(w)&&(c>=2||wordCount<800))
    .sort((a,b)=>(Math.log1p(b[1])*(1+b[0].length/14))-(Math.log1p(a[1])*(1+a[0].length/14)))
    .map(([w])=>w);
  const inSummary=new Set(summaryPicks),keyIdeas=[],ideaSentences=[];
  for(const term of topTerms){
    if(keyIdeas.length>=5)break;
    const best=sentences.filter(s=>s.tokens.has(term)&&!inSummary.has(s)&&
      ideaSentences.every(u=>summaryJaccard(s.tokens,u.tokens)<0.45))
      .sort((a,b)=>b.score-a.score)[0];
    if(!best)continue;
    ideaSentences.push(best);
    keyIdeas.push(`${term[0].toUpperCase()+term.slice(1)}: ${best.text}`)}
  if(keyIdeas.length<3)
    for(const s of [...important].sort((a,b)=>b.score-a.score)){
      if(keyIdeas.length>=Math.min(5,important.length))break;
      if(inSummary.has(s)||ideaSentences.includes(s))continue;
      ideaSentences.push(s);keyIdeas.push(s.text)}
  const term1=topTerms[0],term2=topTerms[1];
  const questions=[
    `What is the main idea ${author?author:"the author"} wants you to remember from “${title}”?`,
    term1?`How does the book explain “${term1}”, and which important line supports it?`
         :"Which important line best supports the main idea, and why?",
    term2?`Where in the book do you see “${term2}” in action — in an example, an event, or a person's choice?`
         :"Which example or event in the book shows the main idea in action?",
    "Which important line do you agree or disagree with most? Give your reason in your own words.",
    "What is one idea from this book that you can use in your daily life this week?"];
  const selectedTokens=new Set();
  for(const s of [...important,...ideaSentences])for(const w of s.tokens)selectedTokens.add(w);
  const difficultWords=await summaryDifficultWords(fullText,freq,selectedTokens,titleWords,wordCount);
  let note="Made offline on your phone from the book's own sentences (an extractive summary, not AI and not a rewrite). It chooses important-looking lines, so it can miss ideas — read the book itself for the full meaning.";
  if(source==="chapters")note+=" The text was read from the book's chapters because no stored text was available.";
  if(source==="stored"&&stored.length>=399000)
    note+=" Only the stored text was used, which may be the first part of a very long book.";
  if(wordCount<800)note+=" This book's text is short, so these notes cover most of it.";
  return {title,author,
    short_summary:summaryPicks.map(s=>s.text).join(" "),
    important_lines:importantLines,key_ideas:keyIdeas,
    difficult_words:difficultWords,questions,honest_note:note,word_count:wordCount}}
const FREE_QUOTE_TITLES=new Set(["Aesop's Fables","The Wonderful Wizard of Oz","Alice's Adventures in Wonderland","A Christmas Carol","The Time Machine","Treasure Island","The Adventures of Sherlock Holmes","Pride and Prejudice"]);
function cleanQuoteSentence(sent){
  sent=String(sent||"").replace(/\u00ad/g,"").replace(/\s+/g," ").trim().replace(/^["\u201c\u201d]|["\u201c\u201d]$/g,"");
  sent=sent.replace(/^\d{1,4}[.)]?\s+/,"").replace(/\s+([,.;:!?])/g,"$1");
  if(sent.length<55||sent.length>190)return null;
  if(!/^[A-Z]/.test(sent)||!/[.!?]$/.test(sent))return null;
  if(/[()\[\]{}<>|\\/@#$%^*+=_~`]/.test(sent))return null;
  if((sent.match(/\d/g)||[]).length>2)return null;
  const words=sent.split(" ");
  if(words.length<8||words.length>30)return null;
  const good=words.filter(w=>/^[A-Za-z][A-Za-z'\u2019-]*[.,;:!?]?$/.test(w));
  if(good.length<words.length*0.95)return null;
  if(words.filter(w=>w.replace(/[.,;:!?]/g,"").length===1).length>2)return null;
  const alpha=[...sent].filter(ch=>/[A-Za-z\s]/.test(ch)).length;
  if(alpha<sent.length*0.9)return null;
  if(/chapter|exact title|speculum|gutenberg|copyright|illustration|contents|transcriber|figure \d|table \d|http|www\./i.test(sent))return null;
  if(!/\b(the|and|of|to|a|in|is|that|it|was|for|on|are|with|as|his|they|be|at|one|have|this)\b/i.test(sent))return null;
  return sent;}
function quoteOfDay(books){
  const today=new Date().toISOString().slice(0,10);
  let seed=0;for(const ch of today)seed=(seed*31+ch.charCodeAt(0))>>>0;
  const prio=b=>FREE_QUOTE_TITLES.has(b.title)?0:({epub:1,txt:2,docx:3}[(b.format||"").toLowerCase()]??4);
  const cands=[];
  for(const b of [...books].sort((a,b)=>prio(a)-prio(b))){
    const text=String(b.content_text||"").replace(/\s+/g," ");
    for(const raw of text.split(/(?<=[.!?])\s+/)){const t=cleanQuoteSentence(raw);
      if(t)cands.push({text:t,title:b.title,author:b.author||""});}
    if(cands.length>400)break;}
  if(cands.length)return cands[seed%cands.length];
  const fb=[["A reader lives a thousand lives before he dies. The man who never reads lives only one.","George R.R. Martin"],
  ["Once you learn to read, you will be forever free.","Frederick Douglass"],
  ["Today a reader, tomorrow a leader.","Margaret Fuller"],
  ["There is no friend as loyal as a book.","Ernest Hemingway"]];
  const pair=fb[seed%fb.length];return {text:pair[0],title:"Free Books",author:pair[1]};}

async function dashboard(){
  const books=await all("books"),sessions=await all("reading_sessions"),s=await getSettings();
  const today=kabulToday(),weekAgo=new Date(Date.parse(today)-6*86400e3).toISOString().slice(0,10);
  const sum=fn=>sessions.filter(fn).reduce((a,x)=>a+(x.minutes||0),0);
  const days=new Set(sessions.filter(x=>x.minutes>0).map(x=>x.day));
  let streak=0,d=new Date(Date.parse(today));
  if(!days.has(d.toISOString().slice(0,10)))d=new Date(d-86400e3);
  while(days.has(d.toISOString().slice(0,10))){streak++;d=new Date(d-86400e3)}
  const daily=[];for(let i=6;i>=0;i--){const day=new Date(Date.parse(today)-i*86400e3).toISOString().slice(0,10);
    daily.push({day,minutes:Math.round(sum(x=>x.day===day)*10)/10})}
  const activity=(await all("activity")).sort((a,b)=>b.id-a.id).slice(0,12);
  return {total:books.length,reading:books.filter(b=>b.status==="reading").length,
    completed:books.filter(b=>b.status==="completed").length,
    favorites:books.filter(b=>b.favorite).length,
    minutes_today:Math.round(sum(x=>x.day===today)*10)/10,
    minutes_week:Math.round(sum(x=>x.day>=weekAgo)*10)/10,
    minutes_total:Math.round(sum(()=>true)*10)/10,
    pages_read:sessions.reduce((a,x)=>a+(x.pages||0),0),streak,daily,
    goal_minutes:parseInt(s.daily_goal_minutes)||30,goal_pages:parseInt(s.daily_goal_pages)||20,
    activity,quote:quoteOfDay(books)}}
/* ---------- dictionary ---------- */
let glossaryCache=null;
async function fetchJsonGz(name){
  try{
    const r=await realFetch(name+".gz");
    if(r.ok&&typeof DecompressionStream!=="undefined"){
      const ds=new DecompressionStream("gzip");
      const text=await new Response(r.body.pipeThrough(ds)).text();
      return JSON.parse(text)}}
  catch(e){}
  const r=await realFetch(name);return await r.json()}
async function glossary(){
  if(glossaryCache)return glossaryCache;
  glossaryCache=await fetchJsonGz("glossary.json");return glossaryCache}
/* ---------- word-form morphology: every form translates ---------- */
let formsCache=null;
async function wordForms(){
  if(formsCache)return formsCache;
  try{formsCache=await fetchJsonGz("forms.json")}catch(e){formsCache={}}
  return formsCache}
const MORPH_TABLES={"labels": {"past": ["past form", "تېر وخت", "ماضی"], "participle": ["past participle form", "بشپړ بڼه", "مکمل صورت"], "ing": ["-ing form", "روان بڼه", "جاری صورت"], "s": ["-s form (present / plural)", "حال یا جمع بڼه", "حال یا جمع کی صورت"], "plural": ["plural form", "جمع", "جمع"], "comparative": ["comparative form (more)", "پرتلیزه بڼه، ترې زیات", "تقابلی صورت، زیادہ"], "superlative": ["superlative form (most)", "تر ټولو لوړه بڼه", "سب سے اعلیٰ صورت"], "adverb": ["adverb form", "قید بڼه", "متعلق فعل کی صورت"], "noun": ["noun form", "نوم بڼه", "اسم کی صورت"], "adjective": ["adjective form", "صفت بڼه", "صفت کی صورت"], "verb": ["verb form", "فعل بڼه", "فعل کی صورت"], "agent": ["person form (-er)", "کوونکی کس", "کرنے والا شخص"], "family": ["word-family form", "د کلمې کورنۍ بڼه", "لفظ کے خاندان کی صورت"], "contraction": ["short form", "لنډه بڼه", "مختصر صورت"], "possessive": ["possessive form (belonging)", "ملکیت بڼه", "ملکیت کی صورت"], "prefix": ["prefixed form", "مختاړی لرونکې بڼه", "سابقے والی صورت"]}, "form_psur": {"went": ["لاړ، ولاړ", "گیا"], "gone": ["تللی، لاړ", "گیا ہوا"], "children": ["ماشومان", "بچے"], "men": ["سړي، نارینه", "مرد"], "women": ["ښځې", "عورتیں"], "people": ["خلک", "لوگ"], "feet": ["پښې", "پاؤں"], "teeth": ["غاښونه", "دانت"], "geese": ["هېلۍ ګانې، قازان", "بطخیں، ہنس"], "mice": ["موږکان", "چوہے"], "better": ["ښه، ترې ښه", "بہتر، زیادہ اچھا"], "best": ["تر ټولو ښه", "سب سے اچھا، بہترین"], "worse": ["بدتر، ترې بد", "بدتر، زیادہ برا"], "worst": ["تر ټولو بد", "سب سے برا"], "was": ["و، وه", "تھا، تھی"], "were": ["وو، وې", "تھے، تھیں"], "been": ["و، شوی و", "رہا، ہوا تھا"], "being": ["اوسېدونکی، موجود", "ہوتے ہوئے"], "had": ["درلود، لرل یې", "رکھتا تھا، پاس تھا"], "did": ["وکړ، کړی و", "کیا، کیا تھا"], "done": ["شوی، بشپړ", "کیا ہوا، مکمل"], "saw": ["ولید، لیدلی و", "دیکھا"], "seen": ["لیدل شوی", "دیکھا ہوا"], "took": ["واخیست", "لیا"], "taken": ["اخیستل شوی", "لیا ہوا"], "gave": ["ورکړ", "دیا"], "given": ["ورکړل شوی", "دیا ہوا"], "came": ["راغی", "آیا"], "ran": ["منډه یې ووهله", "دوڑا"], "ate": ["وخوړ", "کھایا"], "wrote": ["ولیکل", "لکھا"], "written": ["لیکلی، لیکل شوی", "لکھا ہوا"], "spoke": ["وویل، خبرې یې وکړې", "بولا"], "spoken": ["ویل شوی", "بولا ہوا"], "thought": ["فکر یې وکړ، ګومان یې وکړ", "سوچا"], "bought": ["واخیست، پېرود یې وکړ", "خریدا"], "brought": ["راوړ", "لایا"], "taught": ["درس یې ورکړ، وښودل", "پڑھایا، سکھایا"], "found": ["وموند", "پایا، ملا"], "left": ["پرېښود، لاړ", "چھوڑا، گیا"], "felt": ["احساس یې وکړ", "محسوس کیا"], "kept": ["وساتل", "رکھا"], "slept": ["ویده شو", "سویا"], "met": ["ولیدل، سره مخ شو", "ملا"], "paid": ["ورکړ، پیسې یې ورکړې", "ادا کیا"], "said": ["وویل", "کہا"], "told": ["وویل، خبر یې ورکړ", "بتایا"], "became": ["شو، وګرځېد", "بن گیا، ہوا"], "began": ["پیل یې وکړ", "شروع کیا"], "drank": ["وڅښل", "پیا"], "sang": ["سندره یې وویله", "گایا"], "sat": ["کېناست", "بیٹھا"], "stood": ["ودرېد", "کھڑا ہوا"], "won": ["وګټل", "جیتا"], "lost": ["بایلل، ورک شو", "ہارا، کھو گیا"], "made": ["جوړ کړ، وکړ", "بنایا، کیا"], "heard": ["واورېدل", "سنا"], "knew": ["پوهېده، پېژندل یې", "جانتا تھا"], "grew": ["وده یې وکړه، لوی شو", "بڑھا"], "fell": ["ولوېد", "گرا"], "broke": ["مات کړ، مات شو", "توڑا، ٹوٹا"], "chose": ["وټاکل", "چنا"], "drove": ["موټر یې چلاوه", "چلایا"], "forgot": ["هېر کړ", "بھول گیا"], "understood": ["پوه شو", "سمجھ گیا"], "more": ["نور، زیات", "مزید، زیادہ"], "most": ["تر ټولو زیات، ډېر", "سب سے زیادہ، بیشتر"], "less": ["لږ، کم", "کم"], "least": ["تر ټولو لږ", "سب سے کم"]}, "special": {"decision": "decide", "truth": "true", "marriage": "marry", "student": "study", "responsible": "respond", "visible": "see", "admission": "admit", "permission": "permit", "explanation": "explain", "pronunciation": "pronounce", "comparison": "compare", "preparation": "prepare", "invitation": "invite", "imagination": "imagine", "historical": "history", "length": "long", "strength": "strong", "width": "wide", "depth": "deep", "strengthen": "strong", "simplify": "simple", "classification": "classify", "description": "describe", "destruction": "destroy", "introduction": "introduce", "production": "produce", "reduction": "reduce", "conclusion": "conclude", "inclusion": "include", "expansion": "expand", "extension": "extend", "tension": "tense", "division": "divide", "provision": "provide", "solution": "solve", "resolution": "resolve", "revolution": "revolve", "competition": "compete", "repetition": "repeat", "recognition": "recognize", "definition": "define", "construction": "construct", "instruction": "instruct", "connection": "connect", "collection": "collect", "protection": "protect", "selection": "select", "direction": "direct", "correction": "correct", "election": "elect", "injection": "inject", "inspection": "inspect", "objection": "object", "reflection": "reflect", "satisfaction": "satisfy", "attraction": "attract", "distraction": "distract", "extraction": "extract", "subtraction": "subtract", "addition": "add", "edition": "edit", "composition": "compose", "opposition": "oppose", "supposition": "suppose", "exposition": "expose", "deposition": "depose", "disposition": "dispose", "proposition": "propose", "transposition": "transpose", "knowledge": "know", "acknowledgement": "acknowledge", "judgement": "judge", "argument": "argue", "agreement": "agree", "movement": "move", "improvement": "improve", "achievement": "achieve", "announcement": "announce", "arrangement": "arrange", "appointment": "appoint", "assignment": "assign", "assistance": "assist", "existence": "exist", "insistence": "insist", "persistence": "persist", "resistance": "resist", "appearance": "appear", "disappearance": "disappear", "performance": "perform", "importance": "important", "difference": "different", "preference": "prefer", "reference": "refer", "conference": "confer", "inference": "infer", "interference": "interfere", "occurrence": "occur", "absence": "absent", "presence": "present", "silence": "silent", "violence": "violent", "confidence": "confident", "evidence": "evident", "residence": "resident", "president": "preside", "servant": "serve", "assistant": "assist", "active": "act", "creative": "create", "expensive": "expense", "effective": "effect", "attractive": "attract", "protective": "protect", "productive": "produce", "sensitive": "sense", "negative": "negate", "representative": "represent", "imaginative": "imagine", "informative": "inform", "educative": "educate", "national": "nation", "natural": "nature", "personal": "person", "original": "origin", "political": "politics", "believable": "believe", "changeable": "change", "desirable": "desire", "enjoyable": "enjoy", "lovable": "love", "memorable": "memory", "observable": "observe", "preferable": "prefer", "readable": "read", "recognizable": "recognize", "reliable": "rely", "remarkable": "remark", "removable": "remove", "respectable": "respect", "tolerable": "tolerate", "usable": "use", "washable": "wash", "wearable": "wear", "writable": "write", "healthy": "health", "wealthy": "wealth", "noisy": "noise", "sunny": "sun", "rainy": "rain", "cloudy": "cloud", "windy": "wind", "snowy": "snow", "dirty": "dirt", "hungry": "hunger", "angry": "anger", "thirsty": "thirst", "sleepy": "sleep", "easy": "ease", "heavy": "heaviness", "lucky": "luck", "funny": "fun", "growth": "grow", "health": "heal", "warmth": "warm", "youth": "young", "death": "die", "breath": "breathe", "bath": "bathe", "cloth": "clothe", "failure": "fail", "pleasure": "please", "measure": "measurable", "treasure": "treasury", "pressure": "press", "exposure": "expose", "closure": "close", "creature": "create", "structure": "construct", "adventure": "advent", "departure": "depart", "mixture": "mix", "signature": "sign", "furniture": "furnish", "architecture": "architect", "agriculture": "agricultural", "manufacture": "manufacturing"}, "contractions": {"don't": "do", "doesn't": "does", "didn't": "did", "can't": "can", "couldn't": "could", "won't": "will", "wouldn't": "would", "shouldn't": "should", "isn't": "is", "aren't": "are", "wasn't": "was", "weren't": "were", "haven't": "have", "hasn't": "has", "hadn't": "had", "mustn't": "must", "needn't": "need", "daren't": "dare", "i'm": "i", "you're": "you", "he's": "he", "she's": "she", "it's": "it", "we're": "we", "they're": "they", "i've": "i", "you've": "you", "we've": "we", "they've": "they", "i'll": "i", "you'll": "you", "he'll": "he", "she'll": "she", "we'll": "we", "they'll": "they", "i'd": "i", "you'd": "you", "he'd": "he", "she'd": "she", "we'd": "we", "they'd": "they", "let's": "let", "that's": "that", "there's": "there", "here's": "here", "what's": "what", "who's": "who", "where's": "where", "when's": "when", "why's": "why", "how's": "how", "ain't": "be", "shan't": "shall", "o'clock": "clock"}, "func": ["the", "a", "an", "of", "to", "in", "on", "at", "for", "with", "by", "from", "as", "and", "but", "or", "if", "when", "than", "then", "there", "here", "what", "which", "who", "how", "why", "where", "all", "any", "some", "no", "not", "very", "too", "also", "just", "can", "will", "may", "might", "must", "shall", "should", "would", "could", "ought", "is", "are", "was", "were", "am", "be", "been", "being", "have", "has", "had", "do", "does", "did", "i", "you", "he", "she", "it", "we", "they", "my", "your", "his", "her", "its", "our", "their", "this", "that", "these", "those", "me", "him", "us", "them", "mine", "yours", "hers", "ours", "theirs"]};
function undouble(s){return s.length>2&&s[s.length-1]===s[s.length-2]&&!"aeiou".includes(s[s.length-1])?s.slice(0,-1):s}
function morphCandidates(w){
  const out=[],seen=new Set();
  const add=(cand,label)=>{if(cand&&cand!==w&&cand.length>=2&&/^[a-z]+$/.test(cand)&&!seen.has(cand)){seen.add(cand);out.push([cand,label])}};
  const t=MORPH_TABLES;
  if(t.contractions[w])add(t.contractions[w],"contraction");
  if(t.special[w])add(t.special[w],"family");
  if(w.endsWith("'s"))add(w.slice(0,-2),"possessive");
  if(w.endsWith("s'"))add(w.slice(0,-2),"possessive");
  for(const [suf,lab] of [["iness","noun"],["iest","superlative"],["ier","comparative"],["ily","adverb"],["ies","s"],["ied","past"]])
    if(w.endsWith(suf)&&w.length>suf.length+1)add(w.slice(0,-suf.length)+"y",lab);
  if(w.endsWith("ves")&&w.length>4){add(w.slice(0,-3)+"fe","plural");add(w.slice(0,-3)+"f","plural")}
  if(/(oes|ches|shes|sses|xes|zes)$/.test(w))add(w.slice(0,-2),"s");
  if(w.endsWith("ying")&&w.length>5)add(w.slice(0,-4)+"ie","ing");
  if(w.endsWith("cking"))add(w.slice(0,-5)+"c","ing");
  if(w.endsWith("ing")&&w.length>4){const s=w.slice(0,-3);add(s,"ing");add(s+"e","ing");add(undouble(s),"ing")}
  if(w.endsWith("ed")&&w.length>3){const s=w.slice(0,-2);add(s,"past");add(w.slice(0,-1),"past");add(undouble(s),"past")}
  if(w.endsWith("est")&&w.length>4){const s=w.slice(0,-3);add(s,"superlative");add(s+"e","superlative");add(undouble(s),"superlative")}
  if(w.endsWith("er")&&w.length>3){const s=w.slice(0,-2);add(s,"family");add(s+"e","family");add(undouble(s),"comparative")}
  if(w.endsWith("or")&&w.length>3){add(w.slice(0,-2),"agent");add(w.slice(0,-2)+"e","agent")}
  if(w.endsWith("ly")&&w.length>3){
    if(w.endsWith("ally")){add(w.slice(0,-4),"adverb");add(w.slice(0,-2),"adverb")}
    else if(w.endsWith("bly"))add(w.slice(0,-3)+"ble","adverb");
    add(w.slice(0,-2),"adverb");add(w.slice(0,-1)+"e","adverb")}
  if(w.endsWith("ness")&&w.length>6)add(w.slice(0,-4),"noun");
  if(w.endsWith("ivity"))add(w.slice(0,-5)+"ive","noun");
  if(w.endsWith("ility"))add(w.slice(0,-5)+"le","noun");
  if(w.endsWith("osity"))add(w.slice(0,-5)+"ous","noun");
  if(w.endsWith("ity")&&w.length>4){add(w.slice(0,-3),"noun");add(w.slice(0,-3)+"e","noun")}
  if(w.endsWith("ssion")){add(w.slice(0,-5)+"ss","noun");add(w.slice(0,-5)+"mit","noun")}
  if(w.endsWith("sion")&&w.length>5){add(w.slice(0,-4)+"de","noun");add(w.slice(0,-4)+"d","noun");add(w.slice(0,-4)+"se","noun")}
  if(w.endsWith("tion")&&w.length>5){add(w.slice(0,-4)+"t","noun");add(w.slice(0,-3),"noun");add(w.slice(0,-3)+"e","noun")}
  if(w.endsWith("ation")&&w.length>6){add(w.slice(0,-5),"noun");add(w.slice(0,-5)+"e","noun")}
  if(w.endsWith("ion")&&w.length>4){add(w.slice(0,-3),"noun");add(w.slice(0,-3)+"e","noun")}
  if(w.endsWith("ment")&&w.length>6)add(w.slice(0,-4),"noun");
  if(w.endsWith("ful")&&w.length>5)add(w.slice(0,-3),"adjective");
  if(w.endsWith("less")&&w.length>6)add(w.slice(0,-4),"adjective");
  if((w.endsWith("able")||w.endsWith("ible"))&&w.length>6){const s=w.slice(0,-4);add(s,"adjective");add(s+"e","adjective");add(undouble(s),"adjective")}
  if(w.endsWith("ive")&&w.length>5){add(w.slice(0,-3),"adjective");add(w.slice(0,-3)+"e","adjective")}
  if(w.endsWith("ous")&&w.length>5){add(w.slice(0,-3),"adjective");add(w.slice(0,-3)+"e","adjective")}
  if(w.endsWith("ical")&&w.length>6)add(w.slice(0,-2),"adjective");
  if(w.endsWith("al")&&w.length>4){add(w.slice(0,-2),"adjective");add(w.slice(0,-2)+"e","adjective")}
  if(w.endsWith("ics")&&w.length>5)add(w.slice(0,-1),"noun");
  if(w.endsWith("ic")&&w.length>4){add(w.slice(0,-2),"adjective");add(w.slice(0,-2)+"e","adjective")}
  if(w.endsWith("ish")&&w.length>5)add(w.slice(0,-3),"adjective");
  if(w.endsWith("like")&&w.length>6)add(w.slice(0,-4),"adjective");
  if(w.endsWith("wards"))add(w.slice(0,-5),"adverb");
  if(w.endsWith("ward")&&w.length>6)add(w.slice(0,-4),"adverb");
  if(w.endsWith("wise")&&w.length>6)add(w.slice(0,-4),"adverb");
  for(const [suf,lab] of [["hood","noun"],["ship","noun"],["dom","noun"],["ism","noun"],["ist","agent"],["ance","noun"],["ence","noun"]])
    if(w.endsWith(suf)&&w.length>suf.length+2){add(w.slice(0,-suf.length),lab);
      if(suf==="ance")add(w.slice(0,-4)+"ant",lab);
      if(suf==="ence")add(w.slice(0,-4)+"ent",lab)}
  if((w.endsWith("ant")||w.endsWith("ent"))&&w.length>5)add(w.slice(0,-3),"family");
  if(w.endsWith("age")&&w.length>5){add(w.slice(0,-3),"noun");add(w.slice(0,-3)+"e","noun")}
  if(w.endsWith("ure")&&w.length>5){add(w.slice(0,-3),"noun");add(w.slice(0,-3)+"e","noun")}
  if(w.endsWith("th")&&w.length>4){add(w.slice(0,-2),"noun");add(w.slice(0,-2)+"e","noun")}
  if(w.endsWith("ify")&&w.length>5){add(w.slice(0,-3),"verb");add(w.slice(0,-3)+"e","verb")}
  if((w.endsWith("ize")||w.endsWith("ise"))&&w.length>5)add(w.slice(0,-3),"verb");
  if(w.endsWith("en")&&w.length>4){add(w.slice(0,-2),"verb");add(w.slice(0,-1),"verb")}
  if(w.endsWith("y")&&w.length>3){add(w.slice(0,-1),"adjective");add(w.slice(0,-1)+"e","adjective");add(undouble(w.slice(0,-1)),"adjective")}
  if(w.endsWith("es")&&w.length>3){add(w.slice(0,-2),"s");add(w.slice(0,-1),"s")}
  if(w.endsWith("s")&&!/(ss|us|is)$/.test(w)&&w.length>3)add(w.slice(0,-1),"s");
  const EXC=new Set(["understand","overcome","outstanding","research","remember","receive","recent","result","return","report","reason","respect","response","resource","reduce","require","remain","design","detail","decide","describe","develop","discover","discuss","disease","distance","disturb","prepare","present","prevent","provide","produce","protect","promise","propose","universe","university","unique","united","unit","union","unless","until","upon","coast","code","cold","collect","college","color","colour","come","common","company","compare","complete","computer","concern","condition","consider","contain","continue","control","correct","cost","country","course","cover","create","culture","custom"]);
  for(const pre of ["un","re","dis","mis","pre","non","anti","over","under","out","sub","super","inter","trans","de","co"])
    if(w.startsWith(pre)&&w.length>pre.length+3&&!EXC.has(w))add(w.slice(pre.length),"prefix");
  return out}
function formEntry(word,base,label,exact,g){
  const be=g[base]||{},lab=MORPH_TABLES.labels[label]||[label+" form",label,label];
  const psur=MORPH_TABLES.form_psur[word];
  let en,ps,ur,example,phonetic;
  if(exact){en=exact.en||"";ps=exact.ps||"";ur=exact.ur||"";example=exact.ex||be.ex||"";phonetic=exact.phonetic||""}
  else{en=`${lab[0]} of ${base} — ${be.en||""}`.replace(/ —$/,"");
    ps=`(${lab[1]} · ${base}) ${be.ps||""}`.trim();ur=`(${lab[2]} · ${base}) ${be.ur||""}`.trim();
    example=be.ex||"";phonetic=be.phonetic||""}
  if(example.toLowerCase().startsWith("please "+word.toLowerCase())){
    example=be.ex||"";if(example.toLowerCase().startsWith("please "+base.toLowerCase()))example=""}
  if(psur){ps=psur[0];ur=psur[1]}
  return {word,base,form:label,form_label:`${word} → ${base} · ${lab[0]}`,
    en,ps,ur,phonetic,example,source:"glossary"}}
const PREFIX_MEANINGS={un:["not / opposite","نه / برعکس","نہیں / الٹ"],re:["again","بیا","دوبارہ"],pre:["before","مخکې","پہلے"],mis:["wrongly","غلط","غلطی سے"],dis:["not / opposite","نه / برعکس","نہیں / الٹ"],over:["too much / above","ډېر / پورته","زیادہ / اوپر"],under:["too little / below","کم / لاندې","کم / نیچے"],anti:["against","خلاف","خلاف"],non:["not","نه","نہیں"],inter:["between","ترمنځ","درمیان"],trans:["across","په اوږدو کې","پار"],sub:["under","لاندې","نیچے"],super:["above / more","پورته / زیات","اوپر / زیادہ"],out:["more / beyond","زیات / هاخوا","زیادہ / آگے"],co:["together","یوځای","ساتھ"],de:["remove / down","لرې کول / ښکته","ہٹانا / نیچے"],pro:["for / in favour","لپاره / ملاتړ","کے لیے / حمایت"],auto:["self","خپله","خود"],micro:["very small","ډېر کوچنی","بہت چھوٹا"],macro:["large","لوی","بڑا"],multi:["many","ډېر","کئی"],semi:["half","نیم","آدھا"],bi:["two","دوه","دو"],tri:["three","درې","تین"],mono:["one","یو","ایک"],poly:["many","ډېر","کئی"],tele:["far","لرې","دور"],photo:["light","رڼا","روشنی"],bio:["life","ژوند","زندگی"],geo:["earth","ځمکه","زمین"],hydro:["water","اوبه","پانی"],thermo:["heat","تودوخه","گرمی"],chrono:["time","وخت","وقت"],psych:["mind","ذهن","ذہن"],phil:["love","مینه","محبت"]};
const SUFFIX_MEANINGS={ology:["study of","مطالعه","مطالعہ"],phobia:["fear of","وېره","خوف"],cide:["killing","وژنه","قتل"],vore:["eating","خوړل","کھانا"],graph:["writing / drawing","لیکل","لکھنا"],scope:["seeing instrument","لیدلو آله","دیکھنے کا آلہ"],phone:["sound","غږ","آواز"],itis:["inflammation","پړسوب","سوجن"],ectomy:["removal by surgery","عملیات لرې کول","آپریشن سے نکالنا"],able:["can be done","کېدای شي","ہو سکتا ہے"],less:["without","پرته","بغیر"],ful:["full of","ډک","بھرا ہوا"]};
function spellingVariants(w){const out=[];const add=x=>{if(x&&x!==w&&!out.includes(x))out.push(x)};
  if(w.endsWith("our"))add(w.slice(0,-3)+"or"); if(w.endsWith("or"))add(w.slice(0,-2)+"our");
  if(w.endsWith("re"))add(w.slice(0,-2)+"er"); if(w.endsWith("er"))add(w.slice(0,-2)+"re");
  if(w.endsWith("ise"))add(w.slice(0,-3)+"ize"); if(w.endsWith("ize"))add(w.slice(0,-3)+"ise");
  if(w.endsWith("yse"))add(w.slice(0,-3)+"yze"); if(w.endsWith("yze"))add(w.slice(0,-3)+"yse");
  if(w.endsWith("ogue"))add(w.slice(0,-4)+"og"); if(w.endsWith("og"))add(w.slice(0,-2)+"ogue");
  if(w.includes("ae"))add(w.replace(/ae/g,"e")); if(w.includes("oe"))add(w.replace(/oe/g,"e"));
  if(w.includes("ll"))add(w.replace(/ll/g,"l"));
  if(w.endsWith("amme"))add(w.slice(0,-4)+"am"); if(w.endsWith("ette"))add(w.slice(0,-4)+"et");
  return out}
function fallbackEntry(word,g,forms){
  const known=x=>{if(g[x])return[x,g[x]];
    if(forms[x]&&g[forms[x][0]])return[forms[x][0],g[forms[x][0]]];
    for(const[cand]of morphCandidates(x))if(g[cand])return[cand,g[cand]];return null};
  for(const v of spellingVariants(word)){const k=known(v);if(k)return formEntry(word,k[0],"family",null,g)}
  if(word.includes("-")){const parts=word.split("-").filter(Boolean),ks=parts.map(known);
    if(parts.length&&ks.every(Boolean))return{word,base:parts.join(" + "),form:"compound",
      form_label:`${word} = ${parts.join(" + ")}`,
      en:parts.map((p,i)=>`${p}: ${ks[i][1].en||""}`).join("; "),
      ps:ks.map(k=>k[1].ps||"").join(" + "),ur:ks.map(k=>k[1].ur||"").join(" + "),
      phonetic:"",example:"",source:"glossary"};
    const k=known(word.replace(/-/g,""));if(k)return formEntry(word,k[0],"family",null,g)}
  if(word.length>=6&&/^[a-z]+$/.test(word)){let best=null;
    for(let i=3;i<word.length-2;i++){const a=word.slice(0,i),b=word.slice(i),ka=known(a),kb=known(b);
      if(ka&&kb&&(!best||Math.min(a.length,b.length)>best[0]))best=[Math.min(a.length,b.length),a,b,ka,kb]}
    if(best){const[,a,b,ka,kb]=best;return{word,base:`${a} + ${b}`,form:"compound",
      form_label:`${word} = ${a} + ${b}`,en:`${a}: ${ka[1].en||""}; ${b}: ${kb[1].en||""}`,
      ps:`${ka[1].ps||""} + ${kb[1].ps||""}`,ur:`${ka[1].ur||""} + ${kb[1].ur||""}`,
      phonetic:"",example:"",source:"glossary"}}}
  for(const pre of Object.keys(PREFIX_MEANINGS).sort((x,y)=>y.length-x.length))
    if(word.startsWith(pre)&&word.length>pre.length+2){const k=known(word.slice(pre.length));
      if(k){const[en,ps,ur]=PREFIX_MEANINGS[pre];return{word,base:`${pre}- + ${word.slice(pre.length)}`,form:"prefix",
        form_label:`${word} = ${pre}- (${en}) + ${word.slice(pre.length)}`,
        en:`${pre}- means ${en}; ${word.slice(pre.length)}: ${k[1].en||""}`,
        ps:`${ps} + ${k[1].ps||""}`,ur:`${ur} + ${k[1].ur||""}`,phonetic:"",example:k[1].ex||"",source:"glossary"}}}
  for(const suf of Object.keys(SUFFIX_MEANINGS))
    if(word.endsWith(suf)&&word.length>suf.length+2){
      const k=known(word.slice(0,-suf.length))||known(word.slice(0,-suf.length)+"e");
      if(k){const[en,ps,ur]=SUFFIX_MEANINGS[suf];return{word,base:`${word.slice(0,-suf.length)} + -${suf}`,form:"family",
        form_label:`${word} = ${word.slice(0,-suf.length)} + -${suf} (${en})`,
        en:`-${suf} means ${en}; ${k[0]}: ${k[1].en||""}`,
        ps:`${k[1].ps||""} + ${ps}`,ur:`${k[1].ur||""} + ${ur}`,phonetic:"",example:"",source:"glossary"}}}
  return null}
async function offlineEntry(word){
  const g=await glossary(),forms=await wordForms();
  if(word.includes(" ")){const e=g[word];
    return e?{word,en:e.en||"",ps:e.ps||"",ur:e.ur||"",phonetic:e.phonetic||"",example:e.ex||"",source:"glossary"}:null}
  const exact=g[word];
  /* Grammar words (is, am, could...) have their own exact meaning — never
     label them as an "-s form" of another word. */
  if(exact&&MORPH_TABLES.func.includes(word))
    return {word,en:exact.en||"",ps:exact.ps||"",ur:exact.ur||"",phonetic:exact.phonetic||"",example:exact.ex||"",source:"glossary"};
  if(forms[word]&&g[forms[word][0]])return formEntry(word,forms[word][0],forms[word][1],exact,g);
  if(exact){
    if(!MORPH_TABLES.func.includes(word))
      for(const [cand,label] of morphCandidates(word))
        if(g[cand])return formEntry(word,cand,label,exact,g);
    return {word,en:exact.en||"",ps:exact.ps||"",ur:exact.ur||"",phonetic:exact.phonetic||"",example:exact.ex||"",source:"glossary"}}
  for(const [cand,label] of morphCandidates(word)){
    if(g[cand])return formEntry(word,cand,label,null,g);
    if(forms[cand]&&g[forms[cand][0]])return formEntry(word,forms[cand][0],label,null,g)}
  for(const suf of ["tion","sion","ment","ness","ity","er","ing","ed","ly","ful","less","able","ive","ous","al","y","s"])
    for(const cand of [word+suf,word.endsWith("e")?word.slice(0,-1)+suf:null])
      if(cand&&g[cand])return formEntry(word,cand,"family",null,g);
  return fallbackEntry(word,g,forms)}
/* ---------- reverse dictionary: Pashto/Urdu -> English ----------
   Built lazily on the first Arabic-script lookup, then kept in memory.
   Whole glosses and their ،,;/ segments rank as exact matches; single
   tokens inside a gloss rank lower. Within a rank the shorter English
   word wins (then the shorter definition, then Pashto before Urdu). */
let reverseIndexCache=null;
const AR_SPECIAL=/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200C\u200D\u064A\u0643]/,
  AR_SPECIAL_G=/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u200C\u200D\u064A\u0643]/g,
  AR_EDGE=".,;:!?؟۔،؛\"'«»()[]{}<>\\/\\|_-";
function stripArabicEdges(t){
  let a=0,b=t.length;
  while(a<b&&(t[a]===" "||AR_EDGE.includes(t[a])))a++;
  while(b>a&&(t[b-1]===" "||AR_EDGE.includes(t[b-1])))b--;
  return a||b<t.length?t.slice(a,b):t}
function normalizeArabic(s){
  let t=String(s||"");
  if(AR_SPECIAL.test(t))
    t=t.replace(AR_SPECIAL_G,c=>c==="\u064A"?"\u06CC":c==="\u0643"?"\u06A9":"");
  if(/[\t\n\r]| {2}/.test(t))t=t.replace(/\s+/g," ");
  return stripArabicEdges(t)}
function reverseIndex(g){
  if(reverseIndexCache)return reverseIndexCache;
  const idx=new Map();
  const add=(key,english,lang,pri,entry)=>{
    if(!key||key.length>60||!/[\u0600-\u06FF]/.test(key))return;
    const old=idx.get(key);
    if(old){
      if(pri>old.pri)return;
      if(pri===old.pri){
        if(english.length>old.english.length)return;
        if(english.length===old.english.length){
          const ad=(entry.en||"").length||1e9,bd=(old.entry.en||"").length||1e9;
          if(ad>bd)return;
          if(ad===bd){
            if(lang!==old.lang){if(lang!=="ps")return}
            else if(english>=old.english)return}}}}
    idx.set(key,{english,lang,pri,entry})};
  for(const english in g){
    const entry=g[english];if(!entry)continue;
    for(const lang of ["ps","ur"]){
      const gloss=entry[lang];if(!gloss)continue;
      const norm=normalizeArabic(gloss);if(!norm)continue;
      add(norm,english,lang,0,entry);
      if(/[،,;\/]/.test(norm))
        for(const seg of norm.split(/[،,;\/]/))
          add(stripArabicEdges(seg),english,lang,0,entry);
      if(norm.includes(" "))
        for(const tok of norm.split(" ")){
          const key=stripArabicEdges(tok);
          if(key.length>=2)add(key,english,lang,1,entry)}}}
  reverseIndexCache=idx;return idx}
async function reverseEntry(tapped){
  const g=await glossary();
  const hit=reverseIndex(g).get(normalizeArabic(tapped));
  if(!hit)return {word:tapped,english_word:"",
    en:`No English meaning found for “${tapped}” in the offline dictionary yet.`,
    ps:"په آفلاین قاموس کې یې انګلیسي مانا ونه موندل شوه.",
    ur:"آف لائن لغت میں اس کا انگریزی مطلب نہیں ملا۔",
    phonetic:"",form_label:"Pashto / Urdu → English",example:"",
    source:"glossary",reverse:true};
  const e=hit.entry,gloss=(e.en||"").trim();
  return {word:tapped,english_word:hit.english,
    en:gloss?`${hit.english} — ${gloss}`:hit.english,
    ps:e.ps||"",ur:e.ur||"",phonetic:e.phonetic||"",
    form_label:hit.lang==="ps"?"Pashto → English":"Urdu → English",
    example:e.ex||"",source:"glossary",reverse:true}}
async function dictionaryLookup(wordIn){
  const rawIn=String(wordIn||"").trim(),proper=/^[A-Z][a-z]+$/.test(rawIn);
  if(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(rawIn)){
    const tapped=rawIn.replace(/\s+/g," ")
      .replace(/^[\s.,;:!?؟۔،؛"'«»()\[\]{}<>\/\\|_-]+|[\s.,;:!?؟۔،؛"'«»()\[\]{}<>\/\\|_-]+$/g,"").trim();
    if(!tapped||tapped.length>60||tapped.split(" ").length>6)
      throw new ApiError(400,"Select one word or a short phrase first.");
    return reverseEntry(tapped)}
  let word=rawIn.replace(/\s+/g," ").trim().toLowerCase().replace(/^['\- ]+|['\- ]+$/g,"");
  if(!word||word.length>60||word.split(" ").length>6)
    throw new ApiError(400,"Select one English word or a short phrase first.");
  const g=await glossary();
  if(!g[word]){const alt=word.replace(/[^a-z0-9' \-]/g,"").replace(/\s+/g," ").trim();
    if(g[alt])word=alt;else if(!word.includes(" "))word=alt}
  const offline=await offlineEntry(word);
  if(offline)return offline;
  if(proper)return{word:rawIn,en:"a name (person or place) — names are not translated, read it as it is",
    ps:"نوم دی (سړی یا ځای) — نومونه نه ژباړل کېږي",ur:"نام ہے (شخص یا جگہ) — ناموں کا ترجمہ نہیں ہوتا",
    phonetic:"",example:"",source:"glossary"};
  const cached=await getOne("dict_cache",word).catch(()=>null);
  if(cached&&cached.source==="ai")return {...cached,word,cached:true};
  if(cached)return {...cached,word,cached:true};
  /* online fallback only when internet is available; result cached offline */
  let en="",phonetic="",example="",ps="",ur="";
  try{const r=await realFetch("https://api.dictionaryapi.dev/api/v2/entries/en/"+encodeURIComponent(word));
    if(r.ok){const data=await r.json(),entry=data[0]||{};phonetic=entry.phonetic||"";
      for(const m of entry.meanings||[])for(const dfn of m.definitions||[]){
        if(dfn.definition&&!en)en=dfn.definition;
        if(dfn.example&&!example)example=dfn.example}}}
  catch(e){}
  const translate=async target=>{try{
    const r=await realFetch("https://api.mymemory.translated.net/get?q="+
      encodeURIComponent(word)+"&langpair=en|"+target);
    const d=await r.json();const t=(d.responseData||{}).translatedText||"";
    return /[A-Za-z]{3,}/.test(t)?"":t}catch(e){return ""}};
  [ps,ur]=await Promise.all([translate("ps"),translate("ur")]);
  if(!en&&!ps&&!ur)throw new ApiError(404,
    `No meaning found for “${word}”. It is not in the offline glossary, and online lookup needs internet. Connect to internet once and the word will be saved for offline use.`);
  const entry={id:word,word,en,ps,ur,phonetic,example,source:"online"};
  await put("dict_cache",entry);return entry}
/* ---------- backup (JSON export inside the phone) ---------- */
const BACKUP_LABELS=["manual","auto","before-organize","before-restore"];
function backupWarning(totalSize){
  return totalSize>500*1024*1024
    ?"Backups use "+Math.round(totalSize/1024/1024)+" MB of phone storage. "+
     "Download the newest backup to your computer to keep it safe."
    :""}
async function backupTotals(){
  const backups=await all("backups");
  const total_size=backups.reduce((a,b)=>a+(b.size||(b.bytes?b.bytes.length:0)||0),0);
  return {backups,total_size,warning:backupWarning(total_size)}}
async function makeBackupDetailed(label){
  label=BACKUP_LABELS.includes(label)?label:"manual";
  /* Same-day dedupe: an auto / before-organize backup made today is reused
     instead of writing another full copy of the library. */
  if(label==="auto"||label==="before-organize"){
    const today=nowIso().slice(0,10);
    const existing=(await all("backups"))
      .filter(b=>String(b.name||"").includes("-backup-"+label+"-")&&
                 String(b.created_at||"").slice(0,10)===today)
      .sort((a,b)=>b.id-a.id)[0];
    if(existing){
      const t=await backupTotals();
      return {name:existing.name,reused:true,size:existing.size||0,
        total_size:t.total_size,warning:t.warning}}}
  const books=await all("books"),files=await all("files"),covers=await all("covers");
  const data={app:"afghan-reader-android",version:VERSION,created_at:nowIso(),
    books,shelves:await all("shelves"),notes:await all("notes"),
    reading_sessions:await all("reading_sessions"),
    files:files.map(f=>({id:f.id,mime:f.mime,data:bytesToB64(f.bytes instanceof Uint8Array?f.bytes:new Uint8Array(f.bytes))})),
    covers:covers.map(c=>({id:c.id,mime:c.mime,data:bytesToB64(c.bytes instanceof Uint8Array?c.bytes:new Uint8Array(c.bytes))}))};
  const raw=new TextEncoder().encode(JSON.stringify(data));
  const stamp=nowIso().replace(/[-: ]/g,"").slice(0,14);
  const name=`afghan-reader-backup-${label}-${stamp}.json`;
  await put("backups",{name,bytes:raw,size:raw.length,created_at:nowIso()});
  const t=await backupTotals();
  return {name,reused:false,size:raw.length,total_size:t.total_size,warning:t.warning}}
/* Existing signature kept for internal callers (restore safety backup). */
async function makeBackup(label){return (await makeBackupDetailed(label)).name}
async function restoreBackup(name){
  const backups=await all("backups"),b=backups.find(x=>x.name===name);
  if(!b)throw new ApiError(404,"Backup not found.");
  const safety=await makeBackup("before-restore");
  const data=JSON.parse(new TextDecoder().decode(b.bytes instanceof Uint8Array?b.bytes:new Uint8Array(b.bytes)));
  if(data.app!=="afghan-reader-android")throw new ApiError(400,"This is not an Afghan Reader Android backup.");
  for(const s of ["books","files","covers","shelves","notes","reading_sessions"])await clearStore(s);
  for(const x of data.books||[])await put("books",x);
  for(const x of data.shelves||[])await put("shelves",x);
  for(const x of data.notes||[])await put("notes",x);
  for(const x of data.reading_sessions||[])await put("reading_sessions",x);
  for(const f of data.files||[])await put("files",{id:f.id,mime:f.mime,bytes:b64ToBytes(f.data)});
  for(const c of data.covers||[])await put("covers",{id:c.id,mime:c.mime,bytes:b64ToBytes(c.data)});
  await logActivity("Restored library backup");
  return safety}

/* ---------- phone <-> computer transfer file (one JSON, both directions) ---------- */
async function transferExport(){
  const books=[],files=await all("files"),covers=await all("covers"),shelves=await all("shelves");
  const shelfName=id=>(shelves.find(x=>x.id===id)||{}).name;
  const _allShelves=await all("shelves");
  for(const b of await all("books")){
    const f=files.find(x=>x.id===b.id),cv=covers.find(x=>x.id===b.id);
    const bytes=v=>v?(v instanceof Uint8Array?v:new Uint8Array(v)):new Uint8Array();
    books.push({title:b.title,author:b.author||"",publisher:b.publisher||"",year:b.year||"",
      isbn:b.isbn||"",language:b.language||"",genre:b.genre||"",description:b.description||"",
      format:b.format,file_name:b.file_name,pages:b.pages||0,progress:b.progress||0,
      position:b.position||{},status:b.status||"want",favorite:b.favorite||0,rating:b.rating||0,
      shelves:(b.shelf_ids||[]).map(shelfName).filter(Boolean),file_hash:b.file_hash||"",
      data:f?bytesToB64(bytes(f.bytes)):"",cover_data:cv?bytesToB64(bytes(cv.bytes)):""})}
  const titles={};for(const b of await all("books"))titles[b.id]=b.title;
  const notes=(await all("notes")).map(n=>({book_title:titles[n.book_id]||"",kind:n.kind,
    page:n.page||0,chapter:n.chapter||0,quote:n.quote||"",text:n.text||"",
    color:n.color||"yellow",created_at:n.created_at||nowIso()}));
  return {app:"afghan-reader-transfer",version:1,created_at:nowIso(),books,notes,
    shelves:shelves.map(x=>({name:x.name,color:x.color}))}}
async function transferImport(data){
  if(!data||data.app!=="afghan-reader-transfer")
    throw new ApiError(400,"This is not an Afghan Reader transfer file.");
  let shelves=await all("shelves");
  for(const sh of data.shelves||[]){
    if(sh.name&&!shelves.some(x=>x.name===sh.name)){
      const id=await put("shelves",{name:sh.name,color:sh.color||"#7c5cff",created_at:nowIso()});
      shelves.push({id,name:sh.name,color:sh.color})}}
  const existing=await all("books");let added=0,skipped=0;const titleToId={};
  for(const bk of data.books||[]){
    const title=String(bk.title||"Untitled").trim();
    const ex=(bk.file_hash&&existing.find(b=>b.file_hash===bk.file_hash))||
             existing.find(b=>b.title===title&&(b.author||"")===(bk.author||""));
    if(ex){titleToId[title]=ex.id;skipped++;continue}
    const raw=bk.data?b64ToBytes(bk.data):new Uint8Array();
    let ext=String(bk.format||"txt").toLowerCase().replace(".","");
    if(!FORMATS.includes(ext))ext="txt";
    const id=await put("books",{title,author:bk.author||"",publisher:bk.publisher||"",
      year:bk.year||"",isbn:bk.isbn||"",language:bk.language||"",genre:bk.genre||"",
      description:bk.description||"",format:ext,file_name:bk.file_name||(title+"."+ext),
      stored_name:bk.file_name||(title+"."+ext),cover_name:bk.cover_data?"cover":"",
      cover_source:bk.cover_data?"upload":"",file_size:raw.length,pages:bk.pages||0,
      progress:bk.progress||0,position:bk.position||{},status:bk.status||"want",
      favorite:bk.favorite||0,rating:bk.rating||0,
      content_text:ext==="txt"?new TextDecoder().decode(raw).slice(0,2000000):"",
      demo:0,added_at:nowIso(),last_opened:"",file_hash:bk.file_hash||"",
      shelf_ids:(bk.shelves||[]).map(n=>(shelves.find(x=>x.name===n)||{}).id).filter(Boolean)});
    await put("files",{id,bytes:raw,mime:"application/octet-stream"});
    if(bk.cover_data){
      const craw=b64ToBytes(bk.cover_data);
      const mime=craw[0]===0x89?"image/png":craw[0]===0x52?"image/webp":"image/jpeg";
      await put("covers",{id,bytes:craw,mime})}
    titleToId[title]=id;added++}
  let notesAdded=0;const oldNotes=await all("notes");
  for(const n of data.notes||[]){
    if(oldNotes.some(x=>x.kind===(n.kind||"note")&&(x.quote||"")===(n.quote||"")&&(x.text||"")===(n.text||"")))continue;
    await put("notes",{book_id:titleToId[n.book_title||""]||null,kind:n.kind||"note",
      page:+n.page||0,chapter:+n.chapter||0,quote:n.quote||"",text:n.text||"",
      color:n.color||"yellow",created_at:n.created_at||nowIso()});notesAdded++}
  await logActivity(`Imported transfer file: ${added} book(s), ${notesAdded} note(s)`);
  return {added,skipped,notes_added:notesAdded}}
/* ---------- demo ---------- */

async function loadFreeBooks(){
  let shelves=await all("shelves");
  let shelf=shelves.find(x=>x.name==="Free Books");
  if(!shelf){const sid=await put("shelves",{name:"Free Books",color:"#f2b04e",created_at:nowIso()});shelf={id:sid,name:"Free Books"}}
  const man=await (await realFetch("starter-books/manifest.json")).json();
  const books=await all("books");const added=[];let present=0;
  for(const bk of (man.books||[])){
    const ex=books.find(b=>b.title===bk.title&&b.author===bk.author);
    if(ex){present++;if(!(ex.shelf_ids||[]).includes(shelf.id)){ex.shelf_ids=[...(ex.shelf_ids||[]),shelf.id];await put("books",ex)}continue}
    const text=await (await realFetch("starter-books/"+bk.file)).text();
    const raw=new TextEncoder().encode(text);
    const eng=shelves.find(x=>x.name==="English Learning");
    const id=await put("books",{title:bk.title,author:bk.author,publisher:"",year:"",isbn:"",language:"en",genre:"English Learning",
      description:"Free book inside Afghan Reader · Level "+(bk.level||"")+" · Public domain · Source: "+(bk.source_url||""),
      format:"txt",file_name:bk.file,stored_name:bk.file,cover_name:"",cover_source:"",file_size:raw.length,
      pages:Math.max(1,Math.floor(text.length/3000)),progress:0,position:{},status:"want",favorite:0,rating:0,
      content_text:text,demo:0,added_at:nowIso(),last_opened:"",file_hash:"starter-"+bk.file,
      shelf_ids:[shelf.id,...(eng?[eng.id]:[])]});
    await put("files",{id,bytes:raw,mime:"text/plain"});added.push(id);present++}
  if(added.length)await logActivity("Added "+added.length+" free books");
  return {added,present,total:(man.books||[]).length}}
async function loadDemo(){
  const books=await all("books");
  if(books.some(b=>b.demo))throw new ApiError(400,"Demonstration books are already loaded.");
  const shelves=await all("shelves"),ids=[];
  for(const [title,author,genre,text] of DEMO_BOOKS){
    const raw=new TextEncoder().encode(text);
    const shelf=shelves.find(s=>s.name===genre);
    const id=await put("books",{title,author,publisher:"",year:"",isbn:"",language:"en",genre,
      description:"Demonstration book — delete it any time. Clean demo before real library counts matter.",
      format:"txt",file_name:title+".txt",stored_name:title+".txt",cover_name:"",cover_source:"",
      file_size:raw.length,pages:3,progress:0,position:{},status:"want",favorite:0,rating:0,
      content_text:text,demo:1,added_at:nowIso(),last_opened:"",file_hash:"demo"+ids.length,
      shelf_ids:shelf?[shelf.id]:[]});
    await put("files",{id,bytes:raw,mime:"text/plain"});ids.push(id)}
  ids.push(...(await loadFreeBooks()).added);
  const b0=await getOne("books",ids[0]);b0.status="reading";b0.progress=35;await put("books",b0);
  const b1=await getOne("books",ids[1]);b1.favorite=1;await put("books",b1);
  await logActivity("Loaded demonstration books");return ids}
async function clearDemo(){
  const books=(await all("books")).filter(b=>b.demo);
  for(const b of books){await del("books",b.id);await del("files",b.id);await del("covers",b.id);
    for(const n of (await all("notes")).filter(n=>n.book_id===b.id))await del("notes",n.id)}
  await logActivity("Removed demonstration books");return books.length}
/* ---------- book metadata auto-fill (Edit Book: write name, fill form) ---------- */
const STARTER_META={
 "aesop's fables":{genre:"Fiction",year:"1912",publisher:"Project Gutenberg",language:"English",description:"Short animal fables with a moral lesson at the end of each story. Easy English, one story at a time."},
 "the wonderful wizard of oz":{genre:"Fiction",year:"1900",publisher:"George M. Hill Company",language:"English",description:"Dorothy and her dog Toto are carried to the magical Land of Oz and journey to the Emerald City to find the Wizard."},
 "alice's adventures in wonderland":{genre:"Fiction",year:"1865",publisher:"Macmillan",language:"English",description:"Alice falls down a rabbit hole into Wonderland, a strange world of talking animals, riddles and curious characters."},
 "a christmas carol":{genre:"Fiction",year:"1843",publisher:"Chapman & Hall",language:"English",description:"Ebenezer Scrooge, a cold and greedy old man, is visited by three spirits who teach him kindness and generosity."},
 "the time machine":{genre:"Science",year:"1895",publisher:"William Heinemann",language:"English",description:"A scientist invents a machine that travels through time and journeys far into the future of humankind."},
 "treasure island":{genre:"Fiction",year:"1883",publisher:"Cassell & Co.",language:"English",description:"Young Jim Hawkins finds a treasure map and sails with pirates, including the famous Long John Silver, to find buried gold."},
 "the adventures of sherlock holmes":{genre:"Fiction",year:"1892",publisher:"George Newnes",language:"English",description:"Twelve detective stories: Sherlock Holmes and Dr Watson solve difficult mysteries in London with logic and observation."},
 "pride and prejudice":{genre:"Fiction",year:"1813",publisher:"T. Egerton",language:"English",description:"Elizabeth Bennet and Mr Darcy learn to overcome pride and prejudice in this classic novel of love, family and society."}};
const LANG_NAMES={eng:"English",en:"English",spa:"Spanish",fre:"French",ger:"German",ara:"Arabic",urd:"Urdu",
  pus:"Pashto",per:"Persian",hin:"Hindi",rus:"Russian",tur:"Turkish",ita:"Italian",por:"Portuguese",
  jpn:"Japanese",chi:"Chinese",kor:"Korean",dut:"Dutch",lat:"Latin"};
const normTitle=s=>String(s||"").toLowerCase().replace(/[^a-z0-9 ]/g," ").split(/\s+/).filter(Boolean);
function metaScore(qt,qa,cand){
  const q=normTitle(qt),c=normTitle(cand.title);let score=0;
  if(q.length&&c.length){
    if(q.join(" ")===c.join(" "))score+=100;
    else if(c.join(" ").includes(q.join(" "))||q.join(" ").includes(c.join(" ")))score+=60;
    score+=40*q.filter(w=>c.includes(w)).length/Math.max(1,new Set(q).size)}
  const a=normTitle(qa),ca=normTitle(cand.author);
  if(a.length&&ca.length)score+=30*a.filter(w=>ca.includes(w)).length/Math.max(1,new Set(a).size);
  if(cand.cover_url)score+=3;if(cand.description)score+=3;
  score+=Math.min(30,6*Math.log10(1+(cand.popularity||0)));
  if(/summary|workbook|study guide|analysis of/i.test(cand.title||""))score-=40;
  return score}
function pickIsbn(list){
  const clean=(list||[]).map(i=>String(i).replace(/[^0-9Xx]/g,""));
  return clean.find(i=>i.length===13&&i.startsWith("978"))||clean.find(i=>[10,13].includes(i.length))||clean[0]||""}
function cleanGenre(subjects){
  const shelf=suggestShelfName((subjects||[]).join(" "));if(shelf)return shelf;
  for(const raw of subjects||[]){const s=String(raw).trim();
    if(s.length>2&&s.length<=40&&!/\d{4}|accessible|protected|in library|large type/i.test(s))
      return s===s.toLowerCase()||s===s.toUpperCase()?s.replace(/\b\w/g,ch=>ch.toUpperCase()):s}
  return ""}
async function fetchJsonTimeout(url,ms){
  const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),ms||8000);
  try{const r=await realFetch(url,{signal:ctl.signal});
    if(!r.ok)throw new Error("HTTP "+r.status);return await r.json()}
  finally{clearTimeout(t)}}
async function offlineCandidates(title,author,isbn){
  const out=[];
  try{
    const man=await (await realFetch("starter-books/manifest.json")).json();
    for(const bk of man.books||[]){
      const cand={title:bk.title||"",author:bk.author||"",genre:"",language:"English",publisher:"",
        year:"",isbn:"",description:"",cover_url:"",source:"Free book in this app (offline)",
        ...(STARTER_META[String(bk.title||"").toLowerCase()]||{})};
      cand.score=metaScore(title,author,cand);
      if(cand.score>=25)out.push(cand)}
  }catch(e){}
  const _allShelves=await all("shelves");
  for(const b of await all("books")){
    const cand={title:b.title||"",author:b.author||"",genre:b.genre||"",language:b.language||"",
      publisher:b.publisher||"",year:b.year||"",isbn:b.isbn||"",description:b.description||"",
      cover_url:"",source:"Your library (offline)",cover_book_id:b.cover_name?b.id:null,
      shelves:(b.shelf_ids||[]).map(id=>(_allShelves.find(x=>x.id===id)||{}).name).filter(Boolean)};
    cand.score=(isbn&&cand.isbn&&cand.isbn.replace(/[^0-9Xx]/g,"")===isbn)?120:metaScore(title,author,cand);
    if(cand.score>=25)out.push(cand)}
  return out}
async function openLibraryCandidates(title,author,isbn){
  let url=isbn?`https://openlibrary.org/search.json?isbn=${encodeURIComponent(isbn)}&limit=5`
    :`https://openlibrary.org/search.json?q=${encodeURIComponent((title+" "+author).trim())}&limit=10`;
  url+="&fields=title,subtitle,author_name,first_publish_year,publish_year,isbn,publisher,language,subject,cover_i,first_sentence,key,edition_count,ratings_count";
  const data=await fetchJsonTimeout(url,8000),out=[];
  for(const d of (data.docs||[]).slice(0,8)){
    const langs=d.language||[];
    const cand={title:d.title||"",author:(d.author_name||[]).join(", "),
      genre:cleanGenre(d.subject),subjects:(d.subject||[]).map(String).slice(0,12),language:langs.includes("eng")?"English":(LANG_NAMES[langs[0]]||""),
      publisher:(d.publisher||[""])[0],
      year:String(d.first_publish_year||(d.publish_year||[""])[0]||""),
      isbn:pickIsbn(d.isbn),description:(d.first_sentence||[])[0]||"",
      cover_url:d.cover_i?`https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg`:"",
      popularity:(d.edition_count||0)+(d.ratings_count||0),source:"Open Library",_key:d.key||""};
    if(cand.title)out.push(cand)}
  for(const cand of out.slice(0,3)){
    if(cand.description||!cand._key)continue;
    try{
      const w=await fetchJsonTimeout("https://openlibrary.org"+cand._key+".json",5000);
      let desc=w.description||"";if(typeof desc==="object")desc=desc.value||"";
      if(desc)cand.description=String(desc).replace(/\s+/g," ").trim().slice(0,1500);
      if(w.subjects)cand.subjects=w.subjects.map(String).slice(0,12);cand.genre=cleanGenre(cand.subjects)||cand.genre;
    }catch(e){}}
  out.forEach(c=>delete c._key);return out}
async function googleBooksCandidates(title,author,isbn){
  const q=isbn?`isbn:${isbn}`:`"${title}"`+(author?` ${author}`:"");
  const data=await fetchJsonTimeout(
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=8&printType=books`,8000);
  const out=[];
  for(const item of (data.items||[]).slice(0,8)){
    const v=item.volumeInfo||{};
    const cand={title:v.title||"",author:(v.authors||[]).join(", "),
      genre:cleanGenre(v.categories),subjects:(v.categories||[]).map(String).slice(0,12),language:LANG_NAMES[v.language]||v.language||"",
      publisher:v.publisher||"",year:String(v.publishedDate||"").slice(0,4),
      isbn:pickIsbn((v.industryIdentifiers||[]).map(x=>x.identifier)),
      description:String(v.description||"").replace(/<[^>]+>/g,"").trim().slice(0,1500),
      cover_url:String((v.imageLinks||{}).thumbnail||"").replace("http://","https://"),
      popularity:v.ratingsCount||0,source:"Google Books"};
    if(cand.title)out.push(cand)}
  return out}
async function metadataSearch(title,author,isbn){
  title=(normalizeSearchTitle(title)||cleanMetaText(title)).slice(0,200);author=cleanMetaText(author).slice(0,120);
  isbn=String(isbn||"").replace(/[^0-9Xx]/g,"").slice(0,13);
  if(!title&&!isbn)throw new ApiError(400,"Write the book name first, then press Fill automatically.");
  let candidates=await offlineCandidates(title,author,isbn),online=false;
  const results=await Promise.allSettled([openLibraryCandidates(title,author,isbn),
                                          googleBooksCandidates(title,author,isbn)]);
  for(const r of results)if(r.status==="fulfilled"){online=true;candidates=candidates.concat(r.value)}
  const merged={};
  for(const cand of candidates){
    for(const f of ["title","author","genre","language","publisher","description"])
      if(cand[f])cand[f]=cleanMetaText(cand[f]);
    const _qt=new Set(normTitle(title)),_ct=new Set(normTitle(cand.title));
    if(_qt.size&&_ct.size&&[..._qt].filter(w=>_ct.has(w)).length/Math.max(1,_qt.size)<0.3&&(cand.popularity||0)>50)
      cand.title=title;
    if(cand.score===undefined)cand.score=metaScore(title,author,cand);
    const tkey=normTitle(cand.title).join(" ");let key=null;
    for(const k of Object.keys(merged)){const keep=merged[k],kt=normTitle(keep.title).join(" ");
      if((cand.isbn&&keep.isbn&&cand.isbn===keep.isbn)||(tkey&&kt&&(tkey===kt||tkey.includes(kt)||kt.includes(tkey)))){key=k;break}}
    if(key===null)key=cand.isbn||(tkey+"|"+normTitle(cand.author).slice(0,2).join(" "));
    if(merged[key]){
      const keep=merged[key];
      for(const f of ["author","genre","subjects","language","publisher","year","isbn","description","cover_url","cover_book_id","shelves"])
        if(!keep[f]&&cand[f])keep[f]=cand[f];
      if((cand.description||"").length>(keep.description||"").length)keep.description=cand.description;
      keep.score=Math.max(keep.score,cand.score);
      if(!keep.source.includes(cand.source))keep.source+=" + "+cand.source;
    }else merged[key]=cand}
  for(const cand of Object.values(merged)){if(cand.genre&&cand.genre.trim().toLowerCase()===String(cand.title||"").trim().toLowerCase())cand.genre=""} // genre equals title
  const out=Object.values(merged).sort((a,b)=>b.score-a.score).slice(0,8);
  out.forEach(c=>delete c.score);
  const message=out.length&&!online
    ?"Offline matches from free books and your library. Connect to internet for more books."
    :!out.length&&!online
    ?"No offline match for this book. Connect to internet once and press Fill automatically — author, year, description and cover will be found for you."
    :!out.length
    ?"No match found online. Check the book name spelling, or write the ISBN and try again."
    :"Tap the correct book and the form fills automatically. Check it, then press Save.";
  return {candidates:out,online,message}}
async function downloadCoverUrl(url){
  let host="";try{host=new URL(url).hostname.toLowerCase()}catch(e){}
  if(!String(url||"").startsWith("https://")||!(
      host==="covers.openlibrary.org"||host==="books.google.com"||
      host==="books.googleapis.com"||host.endsWith(".googleusercontent.com")))
    throw new ApiError(400,"That cover address is not allowed.");
  const r=await realFetch(url);
  if(!r.ok)throw new ApiError(400,"Cover image could not be downloaded. The other fields are still saved.");
  const raw=new Uint8Array(await r.arrayBuffer());
  const mime=raw[0]===0x89?"image/png":raw[0]===0x52?"image/webp":
             (raw[0]===0xff&&raw[1]===0xd8)?"image/jpeg":"";
  if(raw.length>6*1024*1024||!mime)
    throw new ApiError(400,"Cover image could not be downloaded. The other fields are still saved.");
  return {raw,mime}}

/* ---------- Auto-Organize: preview (no writes) -> apply (revalidated) ----------
   Preview only reads: book row, covers/files stores, offlineCandidates /
   metadataSearch, EPUB cover reparse and ID3 APIC extraction. It never puts,
   deletes, creates shelves or logs activity.
   Apply trusts nothing in the plan blindly: a field is written only when the
   current value is still empty / garbled / Unknown (or a generic placeholder
   such as genre "Audiobook", a language code, or a wrong "Dutch"), except
   (a) a known Voxelyraa-style audio summary may take its canonical
   title/author, and (b) its original Hindi title may be preserved in the
   description. Shelves are add-only; nothing is ever removed. */
const ORG_FIELDS=["title","author","publisher","year","isbn","language","genre","description"];
/* Known audio summaries (Voxelyraa set): [canonical title, author, genre, aliases].
   Matched only for audio files, against title and file name. */
const ORG_KNOWN_AUDIO=[
 ["Stolen Focus","Johann Hari","Personal Development"],
 ["Rich Dad Poor Dad","Robert T. Kiyosaki","Business"],
 ["Think and Grow Rich","Napoleon Hill","Business"],
 ["The Art of Thinking Clearly","Rolf Dobelli","Psychology"],
 ["Meditations","Marcus Aurelius","Philosophy"],
 ["The Status Game","Will Storr","Psychology",["Status Game"]],
 ["Essentialism","Greg McKeon","Personal Development"],
 ["Ikigai","Héctor García, Francesc Miralles","Personal Development"],
 ["Discipline Is Destiny","Ryan Holiday","Personal Development"],
 ["The Wealth Money Can't Buy","Robin Sharma","Personal Development"],
 ["Never Split the Difference","Chris Voss","Business"],
 ["The Richest Man in Babylon","George S. Clason","Business"],
 ["The Power of Self-Love","","Personal Development",["Power of Self Love","Power of Self-Love"]],
 ["Deep Work","Cal Newport","Personal Development"],
 ["Zero to One","Peter Thiel","Business"],
 ["Sapiens","Yuval Noah Harari","History"],
 ["The Anxious Generation","Jonathan Haidt","Psychology"],
 ["Thinking, Fast and Slow","Daniel Kahneman","Psychology"],
 ["Mastery","Robert Greene","Personal Development"],
 ["The 7 Habits of Highly Effective People","Stephen R. Covey","Personal Development",
  ["7 Habits of Highly Effective People","Seven Habits of Highly Effective People"]],
 ["The Laws of Human Nature","Robert Greene","Psychology"],
 ["Die with Zero","Bill Perkins","Business"],
 ["Can't Hurt Me","David Goggins","Biography",["Cant Hurt Me"]],
 ["The Mountain Is You","Brianna Wiest","Personal Development"],
 ["Indistractable","Nir Eyal","Personal Development"],
 ["Man's Search for Meaning","Viktor E. Frankl","Psychology"],
 ["Dopamine Nation","Anna Lembke","Psychology"],
 ["Ego Is the Enemy","Ryan Holiday","Philosophy"],
 ["Chanakya Neeti","Chanakya","Philosophy"],
 ["How to Win Friends and Influence People","Dale Carnegie","Personal Development"],
 ["The Subtle Art of Not Giving a F*ck","Mark Manson","Personal Development",
  ["Subtle Art of Not Giving a Fuck","Subtle Art of Not Giving"]],
 ["The Secret","Rhonda Byrne","Personal Development"],
 ["Atomic Habits","James Clear","Personal Development"],
 ["The Power of Your Subconscious Mind","Joseph Murphy","Psychology"],
 ["Same as Ever","Morgan Housel","Business"],
 ["The Psychology of Money","Morgan Housel","Business",["Psychology of Money"]],
 ["Predictably Irrational","Dan Ariely","Psychology"],
 ["The Millionaire Fastlane","MJ DeMarco","Business"],
 ["Smartphone Addiction","","Psychology"],
 ["Surrounded by Idiots","Thomas Erikson","Psychology"],
 ["The 48 Laws of Power","Robert Greene","Psychology",["48 Laws of Power"]],
 ["Influence","Robert B. Cialdini","Psychology"],
 ["Slow Productivity","Cal Newport","Personal Development"],
 ["The Let Them Theory","Mel Robbins","Personal Development",["Let Them Theory"]],
 ["The Alchemist","Paulo Coelho","Fiction"],
 ["Think Like a Monk","Jay Shetty","Personal Development"],
 ["The Monk Who Sold His Ferrari","Robin Sharma","Personal Development"],
 ["The 5 AM Club","Robin Sharma","Personal Development",["5 AM Club"]],
 ["The Compound Effect","Darren Hardy","Personal Development"],
 ["The Power of Habit","Charles Duhigg","Psychology"],
 ["Mindset","Carol S. Dweck","Psychology"],
 ["Grit","Angela Duckworth","Psychology"],
 ["The Four Agreements","Don Miguel Ruiz","Philosophy"],
 ["The Art of War","Sun Tzu","Philosophy"],
 ["Eat That Frog!","Brian Tracy","Personal Development"],
 ["The One Thing","Gary Keller","Personal Development"],
 ["The Miracle Morning","Hal Elrod","Personal Development"]];
function orgNormKey(s){
  return cleanMetaText(s).toLowerCase()
    .replace(/\.[a-z0-9]{2,4}$/,"")
    .replace(/^\s*\d{1,4}\s*[-._)]?\s*/,"")
    .replace(/\bvoxelyraa\b/g," ")
    .replace(/\b(hindi|urdu|pashto|dari|english)?\s*(book\s*)?(summary|summaries|audiobook|audio book|meaning|translation|explained|review)\b/g," ")
    .replace(/[^a-z0-9]+/g," ").replace(/\s+/g," ").trim()
    .replace(/^the /,"")}
function orgKnownAudio(book){
  const ext=String(book.format||"").toLowerCase()||
    String(book.file_name||"").split(".").pop().toLowerCase();
  if(!AUDIO_EXTS.includes(ext))return null;
  const hays=[orgNormKey(book.title),orgNormKey(book.file_name)].filter(Boolean);
  if(!hays.length)return null;
  let best=null;
  for(const [title,author,genre,aliases] of ORG_KNOWN_AUDIO){
    for(const key of [title,...(aliases||[])].map(orgNormKey).filter(Boolean)){
      for(const hay of hays){
        const hit=hay===key||hay.startsWith(key+" ")||
          (key.includes(" ")&&(" "+hay+" ").includes(" "+key+" "));
        if(hit&&(!best||key.length>best.key.length))
          best={title,author,genre,key}}}}
  return best?{title:best.title,author:best.author,genre:best.genre}:null}
function orgIsUnknown(v){
  return /^(unknown( author| title)?|untitled|no title|n\/a|none|null|anonymous author)$/i
    .test(cleanMetaText(v))}
function orgIsGarbled(v,field){
  const s=cleanMetaText(v);
  if(!s||orgIsUnknown(s))return true;
  if(/�|Ã[\u0080-\u00bf]|â€|Ð[\u0080-\u00bf]|Ñ[\u0080-\u00bf]/.test(s))return true;
  if(/^(microsoft word|untitled document|document\d*|scan\d*|img[_-]?\d+|dsc[_-]?\d+|new document)/i.test(s))return true;
  if(field==="author"&&/^(voxelyraa|audiobook|narrator|unknown)\b/i.test(s))return true;
  if(field==="title"&&(/\.(pdf|epub|mp3|m4a|m4b|docx|txt)$/i.test(s)||(s.match(/_/g)||[]).length>=2))return true;
  const letters=(s.match(/\p{L}/gu)||[]).length;
  if(letters<2)return true;
  const symbols=(s.match(/[^\p{L}\p{N}\s.,'’\-:;()&/]/gu)||[]).length;
  return symbols>Math.max(3,letters)}
const ORG_LANG_CODES={en:"English",eng:"English",hi:"Hindi",hin:"Hindi",ur:"Urdu",urd:"Urdu",
  ps:"Pashto",pus:"Pashto",fa:"Dari",per:"Dari",fas:"Dari",ar:"Arabic",ara:"Arabic",
  nl:"Dutch",dut:"Dutch",nld:"Dutch",es:"Spanish",spa:"Spanish",fr:"French",fre:"French",
  de:"German",ger:"German",ru:"Russian",rus:"Russian",tr:"Turkish",tur:"Turkish",
  it:"Italian",ita:"Italian",pt:"Portuguese",por:"Portuguese",ja:"Japanese",jpn:"Japanese",
  zh:"Chinese",chi:"Chinese",ko:"Korean",kor:"Korean",la:"Latin",lat:"Latin"};
function orgLanguageName(v){
  const s=cleanMetaText(v);if(!s)return "";
  return ORG_LANG_CODES[s.toLowerCase()]||LANG_NAMES[s.toLowerCase()]||
    (s.length<=3?s.toUpperCase():s[0].toUpperCase()+s.slice(1))}
function orgIsDutch(v){return orgLanguageName(v)==="Dutch"}
/* Language from the book itself, not from a foreign edition's metadata:
   Devanagari / "Hindi" audio -> Hindi; Pashto-only letters -> Pashto;
   Urdu-only letters -> Urdu; mostly Latin -> English. Plain Arabic script
   with no Pashto/Urdu markers is ambiguous (could be Dari) -> "". */
function orgDetectLanguage(book,known){
  const head=[book.title,book.file_name].map(x=>String(x||"")).join(" ");
  const sample=head+" "+String(book.description||"")+" "+
    String(book.content_text||"").slice(0,2000);
  const count=re=>(sample.match(re)||[]).length;
  const devanagari=count(/[\u0900-\u097F]/g);
  const isAudio=AUDIO_EXTS.includes(String(book.format||"").toLowerCase());
  if(devanagari>=2||((known||isAudio)&&/\bhindi\b/i.test(head)))return "Hindi";
  const pashto=count(/[\u067C\u0681\u0685\u0689\u0693\u0696\u069A\u06AB\u06BC\u06CD\u06D0]/g);
  const urdu=count(/[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/g);
  if(pashto&&pashto>=urdu)return "Pashto";
  if(urdu)return "Urdu";
  const latin=count(/[A-Za-z]/g),arabic=count(/[\u0600-\u06FF]/g);
  if(latin>=10&&latin>arabic*2)return "English";
  return ""}
function orgFieldNeedsFill(book,field){
  const v=book[field];
  if(field==="year")return !/^(1[0-9]{3}|20[0-9]{2})$/.test(cleanMetaText(v));
  if(field==="isbn"){
    const d=String(v||"").replace(/[^0-9Xx]/g,"");
    return !(d.length===10||d.length===13)}
  if(field==="genre"){
    const s=cleanMetaText(v);
    return orgIsGarbled(s,field)||/^audiobooks?$/i.test(s)||
      s.toLowerCase()===cleanMetaText(book.title).toLowerCase()}
  if(field==="language"){
    const s=cleanMetaText(v);
    return !s||orgIsUnknown(s)||!!ORG_LANG_CODES[s.toLowerCase()]||orgIsDutch(s)}
  if(field==="description")
    return orgIsGarbled(v,field)||cleanMetaText(v).length<12;
  return orgIsGarbled(v,field)}
function orgHindiOriginal(book,known){
  if(!known)return "";
  const title=cleanMetaText(book.title),file=cleanMetaText(book.file_name);
  if(/[\u0900-\u097F]/.test(title))return title;
  if(/\bhindi\b/i.test(title)&&orgNormKey(title)!==orgNormKey(known.title))return title;
  if(/[\u0900-\u097F]/.test(file))return cleanTitle(file);
  return ""}
function orgCleanValue(field,v){
  if(field==="description")
    return String(v||"").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g," ")
      .replace(/\r\n?/g,"\n").trim().slice(0,2000);
  let s=cleanMetaText(v);
  if(field==="year")s=(s.match(/(1[0-9]{3}|20[0-9]{2})/)||[""])[0];
  if(field==="isbn")s=s.replace(/[^0-9Xx]/g,"").slice(0,13);
  if(field==="language")s=orgLanguageName(s);
  return s.slice(0,field==="title"?300:200)}
function orgPickCandidate(candidates,searchTitle,author,book){
  let best=null,bestScore=0;
  const q=new Set(normTitle(searchTitle));
  for(const cand of candidates||[]){
    if(!cand||!cleanMetaText(cand.title))continue;
    const ct=new Set(normTitle(cand.title));
    const overlap=q.size?[...q].filter(w=>ct.has(w)).length/q.size:0;
    let score=metaScore(searchTitle,author,cand);
    if(book.isbn&&cand.isbn&&
       String(cand.isbn).replace(/[^0-9Xx]/g,"")===String(book.isbn).replace(/[^0-9Xx]/g,""))
      score+=100;
    if(score>bestScore&&(overlap>=0.5||score>=160)){best=cand;bestScore=score}}
  return bestScore>=45?best:null}
async function orgFileBytes(book){
  const f=await getOne("files",book.id);
  if(!f||!f.bytes)return null;
  return f.bytes instanceof Uint8Array?f.bytes:new Uint8Array(f.bytes)}
function orgImageMime(bytes,declared){
  if(!bytes||bytes.length<500||bytes.length>6*1024*1024)return "";
  if(bytes[0]===0xff&&bytes[1]===0xd8)return "image/jpeg";
  if(bytes[0]===0x89&&bytes[1]===0x50)return "image/png";
  if(bytes[0]===0x52&&bytes[1]===0x49)return "image/webp";
  if(bytes[0]===0x47&&bytes[1]===0x49)return "image/gif";
  return /^image\/(jpeg|png|webp|gif)$/.test(declared||"")?declared:""}
/* EPUB cover only (no chapter parse): container -> OPF -> cover item. */
async function orgEpubCover(raw){
  const zip=await unzip(raw);
  const container=xmlText(await zip.read("META-INF/container.xml"));
  const opfPath=(container.match(/full-path="([^"]+)"/)||[])[1]||"content.opf";
  const opf=xmlText(await zip.read(opfPath));
  const manifest={};
  for(const m of opf.matchAll(/<item\s+[^>]*>/gi)){
    const tag=m[0],id=(tag.match(/\bid="([^"]+)"/)||[])[1],
      href=(tag.match(/\bhref="([^"]+)"/)||[])[1],
      type=(tag.match(/\bmedia-type="([^"]+)"/)||[])[1]||"",
      props=(tag.match(/\bproperties="([^"]+)"/)||[])[1]||"";
    if(id&&href)manifest[id]={href:resolvePath(opfPath,href),type,props}}
  const coverId=(opf.match(/<meta[^>]+name="cover"[^>]+content="([^"]+)"/i)||[])[1];
  const item=(coverId&&manifest[coverId])||
    Object.values(manifest).find(i=>i.props.includes("cover-image"))||
    Object.values(manifest).find(i=>/cover/i.test(i.href)&&i.type.startsWith("image/"));
  if(!item)return null;
  const bytes=await zip.read(item.href);
  const mime=orgImageMime(bytes,item.type);
  return mime?{bytes,mime}:null}
/* ID3v2 APIC (v2.3/v2.4) and PIC (v2.2) embedded picture extraction. */
function orgId3Cover(raw){
  if(!raw||raw.length<20||raw[0]!==0x49||raw[1]!==0x44||raw[2]!==0x33)return null;
  const major=raw[3],flags=raw[5];
  let tagSize=((raw[6]&0x7f)<<21)|((raw[7]&0x7f)<<14)|((raw[8]&0x7f)<<7)|(raw[9]&0x7f);
  let tag=raw.subarray(10,Math.min(raw.length,10+tagSize));
  if(flags&0x80){ /* unsynchronisation: FF 00 -> FF */
    const out=[];for(let i=0;i<tag.length;i++){
      out.push(tag[i]);if(tag[i]===0xff&&tag[i+1]===0x00)i++}
    tag=new Uint8Array(out)}
  let off=0;
  if((flags&0x40)&&major===3&&tag.length>4) /* extended header v2.3 */
    off=4+((tag[0]<<24)|(tag[1]<<16)|(tag[2]<<8)|tag[3]);
  else if((flags&0x40)&&major===4&&tag.length>4) /* extended header v2.4 (synchsafe) */
    off=((tag[0]&0x7f)<<21)|((tag[1]&0x7f)<<14)|((tag[2]&0x7f)<<7)|(tag[3]&0x7f);
  const latin=(a,b)=>String.fromCharCode(...tag.subarray(a,b));
  while(off+ (major===2?6:10)<=tag.length){
    let id,size,head;
    if(major===2){id=latin(off,off+3);
      size=(tag[off+3]<<16)|(tag[off+4]<<8)|tag[off+5];head=6}
    else{id=latin(off,off+4);
      size=major===4?((tag[off+4]&0x7f)<<21)|((tag[off+5]&0x7f)<<14)|
                      ((tag[off+6]&0x7f)<<7)|(tag[off+7]&0x7f)
                    :((tag[off+4]<<24)|(tag[off+5]<<16)|(tag[off+6]<<8)|tag[off+7])>>>0;
      head=10}
    if(!/^[A-Z0-9]+$/.test(id)||size<=0||off+head+size>tag.length)break;
    const body=tag.subarray(off+head,off+head+size);
    if(id==="APIC"||id==="PIC"){
      const enc=body[0];let p=1,mime="";
      if(id==="PIC"){const fmt=latin(off+head+1,off+head+4).toUpperCase();
        mime=fmt==="PNG"?"image/png":"image/jpeg";p=4}
      else{let end=p;while(end<body.length&&body[end]!==0)end++;
        mime=latin(off+head+p,off+head+end).toLowerCase();p=end+1}
      p++; /* picture type */
      if(enc===1||enc===2){while(p+1<body.length&&!(body[p]===0&&body[p+1]===0))p+=2;p+=2}
      else{while(p<body.length&&body[p]!==0)p++;p++}
      if(p<body.length){
        const bytes=body.slice(p),realMime=orgImageMime(bytes,mime);
        if(realMime)return {bytes,mime:realMime}}
      return null}
    off+=head+size}
  return null}
async function orgEmbeddedCover(book){
  const fmt=String(book.format||"").toLowerCase();
  const isAudio=AUDIO_EXTS.includes(fmt);
  if(fmt!=="epub"&&!isAudio)return null;
  const raw=await orgFileBytes(book);
  if(!raw||!raw.length)return null;
  try{
    if(fmt==="epub")return await orgEpubCover(raw);
    if(raw[0]===0x49&&raw[1]===0x44&&raw[2]===0x33)return orgId3Cover(raw);
  }catch(e){}
  return null}
function orgCoverUrlAllowed(url){
  let host="";try{host=new URL(url).hostname.toLowerCase()}catch(e){return false}
  return String(url||"").startsWith("https://")&&(
    host==="covers.openlibrary.org"||host==="books.google.com"||
    host==="books.googleapis.com"||host.endsWith(".googleusercontent.com"))}
async function organizePreview(id){
  const book=await getOne("books",+id);
  if(!book)throw new ApiError(404,"Book not found.");
  const plan={id:book.id,current_title:book.title||"",changes:{},
    cover:{kind:"none",url:"",book_id:null},shelves_add:[],notes:[],skip_reason:""};
  if(book.demo){plan.skip_reason="Demonstration book — skipped";return {plan}}
  const known=orgKnownAudio(book);
  const detected=orgDetectLanguage(book,known);
  const hindiOriginal=orgHindiOriginal(book,known);
  const searchTitle=(known&&known.title)||normalizeSearchTitle(book.title)||
    normalizeSearchTitle(cleanTitle(book.file_name||""))||cleanMetaText(book.title);
  const searchAuthor=(known&&known.author)||
    (orgIsGarbled(book.author,"author")?"":cleanMetaText(book.author));
  let candidate=null;
  if(searchTitle&&!orgIsGarbled(searchTitle,"title")){
    try{
      const found=await metadataSearch(searchTitle,searchAuthor,
        orgFieldNeedsFill(book,"isbn")?"":book.isbn);
      candidate=orgPickCandidate(found.candidates,searchTitle,searchAuthor,book);
      if(candidate)plan.notes.push("Metadata: "+(candidate.source||"match"));
      else plan.notes.push(found.online?"No confident metadata match":
        "Offline: no confident metadata match");
    }catch(e){plan.notes.push("Metadata search failed: "+e.message)}}
  else plan.notes.push("No usable title to search");
  if(known)plan.notes.push("Known audio summary: "+known.title);
  /* Field changes: only empty / garbled / Unknown, plus canonical audio. */
  const wanted={};
  if(known){wanted.title=known.title;if(known.author)wanted.author=known.author;
    wanted.genre=known.genre}
  if(candidate)for(const f of ORG_FIELDS)
    if(!(f in wanted)&&candidate[f])wanted[f]=candidate[f];
  for(const f of ORG_FIELDS){
    if(f==="language"||f==="description")continue;
    if(!(f in wanted))continue;
    const value=orgCleanValue(f,wanted[f]);
    if(!value||value===cleanMetaText(book[f]))continue;
    if(f==="genre"&&value.toLowerCase()===cleanMetaText(book.title).toLowerCase())continue;
    const canonical=known&&(f==="title"||f==="author")&&value===known[f];
    if(canonical||orgFieldNeedsFill(book,f))plan.changes[f]=value}
  /* Language: detected from the book wins over an edition's language;
     a wrong "Dutch" (or a bare code) is corrected, a good language is kept. */
  const languageValue=detected||
    (candidate?orgLanguageName(candidate.language):"");
  if(languageValue&&languageValue!==orgLanguageName(book.language)){
    const cur=cleanMetaText(book.language);
    if(!cur||orgIsUnknown(cur)||ORG_LANG_CODES[cur.toLowerCase()]||
       (orgIsDutch(cur)&&languageValue!=="Dutch"))
      plan.changes.language=languageValue}
  if(detected)plan.notes.push("Language detected: "+detected);
  /* Description, preserving an original Hindi title. */
  const candDesc=candidate?orgCleanValue("description",candidate.description):"";
  if(hindiOriginal&&!String(book.description||"").includes(hindiOriginal)){
    const base=orgFieldNeedsFill(book,"description")?candDesc:
      orgCleanValue("description",book.description);
    plan.changes.description=(orgFieldNeedsFill(book,"description")
      ?"Original Hindi title: "+hindiOriginal+(base?"\n\n"+base:"")
      :base+"\n\nOriginal Hindi title: "+hindiOriginal).slice(0,2000);
    plan.notes.push("Original Hindi title kept in description");
  }else if(candDesc&&orgFieldNeedsFill(book,"description")&&
           candDesc!==orgCleanValue("description",book.description))
    plan.changes.description=candDesc;
  /* Cover: embedded (EPUB / ID3 APIC) -> library copy -> online -> PDF page. */
  const existingCover=await getOne("covers",book.id);
  const hasCover=!!(book.cover_name&&existingCover&&existingCover.bytes&&
    existingCover.bytes.length);
  if(hasCover)plan.notes.push("Cover already present");
  else{
    if(book.cover_name)plan.notes.push("Cover record missing — looking for a real cover");
    const embedded=await orgEmbeddedCover(book);
    if(embedded){plan.cover={kind:"embedded",url:"",book_id:null};
      plan.notes.push(String(book.format).toLowerCase()==="epub"
        ?"Cover inside the EPUB file":"Cover embedded in the audio file (ID3)")}
    else if(candidate&&candidate.cover_book_id&&+candidate.cover_book_id!==book.id){
      plan.cover={kind:"library",url:"",book_id:+candidate.cover_book_id};
      plan.notes.push("Cover from another copy in your library")}
    else if(candidate&&orgCoverUrlAllowed(candidate.cover_url)){
      plan.cover={kind:"url",url:candidate.cover_url,book_id:null};
      plan.notes.push("Cover found online")}
    else if(String(book.format||"").toLowerCase()==="pdf"){
      plan.cover={kind:"pdf-page",url:"",book_id:null};
      plan.notes.push("Cover will be made from the first PDF page")}
    else plan.notes.push("No cover found")}
  /* Shelves: add-only suggestions, never removals. */
  const shelves=await all("shelves");
  const currentNames=(book.shelf_ids||[])
    .map(sid=>(shelves.find(s=>s.id===sid)||{}).name).filter(Boolean);
  const finalTitle=plan.changes.title||book.title;
  const finalGenre=plan.changes.genre||book.genre;
  const suggested=suggestShelfName(finalGenre,
    candidate?(candidate.subjects||[]).join(" "):"",finalTitle,
    plan.changes.author||book.author);
  const add=[];
  if(suggested)add.push(suggested);
  if(candidate&&/Your library/.test(candidate.source||""))
    for(const name of candidate.shelves||[])add.push(name);
  plan.shelves_add=[...new Set(add.map(n=>cleanMetaText(n)).filter(Boolean))]
    .filter(n=>!currentNames.includes(n)).slice(0,3);
  return {plan}}
async function organizeApply(id,plan){
  const book=await getOne("books",+id||+(plan&&plan.id));
  if(!book)throw new ApiError(404,"Book not found.");
  plan=plan&&typeof plan==="object"?plan:{};
  const changed=[],skipped=[];
  if(book.demo)return {book:await bookDict(book),changed,skipped:["demo"]};
  const known=orgKnownAudio(book);
  const detected=orgDetectLanguage(book,known);
  const hindiOriginal=orgHindiOriginal(book,known);
  const changes=plan.changes&&typeof plan.changes==="object"?plan.changes:{};
  for(const f of ORG_FIELDS){
    if(!(f in changes))continue;
    const value=orgCleanValue(f,changes[f]);
    const current=f==="description"?orgCleanValue(f,book[f]):cleanMetaText(book[f]);
    if(!value||value===current){skipped.push(f);continue}
    let allowed=false;
    if(known&&(f==="title"||f==="author")&&value===known[f])allowed=true;
    else if(f==="language"){
      const cur=cleanMetaText(book.language);
      allowed=!cur||orgIsUnknown(cur)||!!ORG_LANG_CODES[cur.toLowerCase()]||
        (orgIsDutch(cur)&&value!=="Dutch"&&
         (!detected||value===detected||value==="English"||value==="Hindi"))}
    else if(f==="description"&&hindiOriginal&&
            value.includes("Original Hindi title: "+hindiOriginal)&&
            (orgFieldNeedsFill(book,f)||value.startsWith(current)||
             value.endsWith(current)))allowed=true;
    else allowed=orgFieldNeedsFill(book,f);
    if(f==="genre"&&value.toLowerCase()===cleanMetaText(book.title).toLowerCase())
      allowed=false;
    if(allowed){book[f]=value;changed.push(f)}else skipped.push(f)}
  /* Cover, only when the book still has no real cover stored. */
  const coverPlan=plan.cover&&typeof plan.cover==="object"?plan.cover:{};
  if(coverPlan.kind&&coverPlan.kind!=="none"){
    const existingCover=await getOne("covers",book.id);
    const hasCover=!!(book.cover_name&&existingCover&&existingCover.bytes&&
      existingCover.bytes.length);
    if(hasCover)skipped.push("cover");
    else{
      try{
        if(coverPlan.kind==="embedded"){
          const embedded=await orgEmbeddedCover(book);
          if(!embedded)throw new Error("no embedded cover");
          await put("covers",{id:book.id,bytes:embedded.bytes,mime:embedded.mime});
          book.cover_name="cover";
          book.cover_source=String(book.format).toLowerCase()==="epub"?"epub":"embedded";
          changed.push("cover")}
        else if(coverPlan.kind==="library"){
          const srcId=+coverPlan.book_id;
          const src=srcId&&srcId!==book.id?await getOne("covers",srcId):null;
          if(!src||!src.bytes||!src.bytes.length)throw new Error("library cover missing");
          await put("covers",{id:book.id,bytes:src.bytes,mime:src.mime||"image/jpeg"});
          book.cover_name="cover";book.cover_source="library";changed.push("cover")}
        else if(coverPlan.kind==="url"){
          const got=await downloadCoverUrl(coverPlan.url);
          await put("covers",{id:book.id,bytes:got.raw,mime:got.mime});
          book.cover_name="cover";book.cover_source="online";changed.push("cover")}
        else if(coverPlan.kind==="pdf-page"){
          if(String(book.format||"").toLowerCase()!=="pdf")
            throw new Error("not a PDF");
          /* Rendering happens in the UI (pdf.js); clearing a previous
             "failed" mark lets that backfill retry this book. */
          if(book.cover_source==="failed")book.cover_source="";
          changed.push("cover")}
        else skipped.push("cover");
      }catch(e){if(!skipped.includes("cover"))skipped.push("cover")}}}
  /* Shelves: add-only, creating a suggested shelf when needed. */
  const shelvesAdd=Array.isArray(plan.shelves_add)?plan.shelves_add.slice(0,5):[];
  if(shelvesAdd.length){
    let shelves=await all("shelves");
    book.shelf_ids=Array.isArray(book.shelf_ids)?book.shelf_ids:[];
    for(const rawName of shelvesAdd){
      const name=cleanMetaText(rawName).slice(0,60);
      if(!name){skipped.push("shelf");continue}
      let shelf=shelves.find(s=>s.name===name);
      if(!shelf){
        const sid=await put("shelves",{name,
          color:name==="Design"?"#e879f9":"#7c5cff",created_at:nowIso()});
        shelf={id:sid,name};shelves.push(shelf)}
      if(book.shelf_ids.includes(shelf.id))skipped.push("shelf:"+name);
      else{book.shelf_ids.push(shelf.id);changed.push("shelf:"+name)}}}
  if(changed.length)await put("books",book);
  return {book:await bookDict(book),changed,skipped}}


/* ---------- resumable jobs + AI summaries (1.6.7 parity) ----------
   Job state lives in the IndexedDB "settings" store as JSON strings, so it
   survives closing the dialog, the app, or the phone restarting. The API
   key also lives there and is stripped from every public settings reply,
   backup and transfer file. */
async function jobLoad(key){
  const row=await getOne("settings",key);
  if(!row||!row.value)return null;
  try{return JSON.parse(row.value)}catch(e){return null}}
async function jobSave(key,job){
  job.updated_at=nowIso();
  await setSetting(key,JSON.stringify(job));return job}
function jobPublic(job){
  if(!job)return null;
  const total=Math.max(0,+job.total||0),done=Math.max(0,+job.done||0);
  const remaining=Math.max(0,total-done);
  const {book_ids,chunk_ranges,partials,...rest}=job;
  return {...rest,total,done,completed:done,failed:Math.max(0,+job.failed||0),
    remaining,percent:total?Math.round(done/total*100):100};
}
/* ----- Auto-Organize job: preview+apply per book, in step chunks ----- */
const ORGANIZE_JOB_KEY="organize_job";
async function organizeJobStart(restart){
  const existing=await jobLoad(ORGANIZE_JOB_KEY);
  if(existing&&!restart&&existing.status!=="done"){
    existing.status="running";
    return {job:jobPublic(await jobSave(ORGANIZE_JOB_KEY,existing))}}
  const books=(await all("books")).sort((a,b)=>a.id-b.id);
  let backupName="",warning="";
  try{const bk=await makeBackupDetailed("before-organize");
    backupName=bk.name||"";warning=bk.warning||""}
  catch(e){warning="Safety backup could not be made: "+e.message}
  const job={kind:"organize",status:books.length?"running":"done",
    total:books.length,done:0,failed:0,changed:0,skipped:0,
    book_ids:books.map(b=>b.id),next_index:0,current_title:"",
    backup_name:backupName,warning,errors:[],created_at:nowIso()};
  return {job:jobPublic(await jobSave(ORGANIZE_JOB_KEY,job))};
}
async function organizeJobStep(limit){
  const job=await jobLoad(ORGANIZE_JOB_KEY);
  if(!job)throw new ApiError(404,"No Auto-Organize job yet. Press Start first.");
  if(job.status!=="running")return {job:jobPublic(job)};
  const n=Math.max(1,Math.min(10,+limit||2));
  for(let i=0;i<n&&job.next_index<job.book_ids.length;i++){
    const id=job.book_ids[job.next_index];
    const book=await getOne("books",id);
    job.current_title=book?book.title||"":"";
    try{
      if(!book)job.skipped++;
      else{
        const {plan}=await organizePreview(id);
        const res=await organizeApply(id,plan);
        if((res.changed||[]).length)job.changed++;else job.skipped++;
      }
    }catch(e){
      job.failed++;
      if(job.errors.length<50)job.errors.push({id,title:job.current_title,error:e.message});
    }
    job.next_index++;job.done=job.next_index;
    if(job.done>=job.total){job.status="done";job.current_title=""}
    await jobSave(ORGANIZE_JOB_KEY,job); /* persist after every book */
  }
  if(job.done>=job.total){job.status="done";job.current_title="";
    await jobSave(ORGANIZE_JOB_KEY,job);
    await logActivity(`Auto-organized library (${job.changed} changed, ${job.failed} failed)`)}
  return {job:jobPublic(job)};
}
async function organizeJobAction(action){
  const job=await jobLoad(ORGANIZE_JOB_KEY);
  if(!job)return {job:null};
  if(action==="pause"&&job.status==="running")job.status="paused";
  if(action==="cancel"&&job.status!=="done")job.status="cancelled";
  if(action==="resume"&&job.status!=="done")job.status="running";
  return {job:jobPublic(await jobSave(ORGANIZE_JOB_KEY,job))};
}
/* ----- AI provider config + calls (Gemini / OpenAI-compatible / Local) ----- */
function aiNormProvider(p){
  p=String(p||"").toLowerCase().replace(/[\s_]+/g,"-");
  if(p.includes("gemini")||p.includes("google"))return "gemini";
  if(p.includes("ollama")||p.includes("lm-studio")||p.includes("lmstudio")||p==="local")return "local";
  if(p.includes("openai")||p.includes("compatible"))return "openai";
  return p||"gemini";
}
async function aiConfig(overrides){
  const s=await getSettings(),o=overrides||{};
  const pick=(...vals)=>{for(const v of vals)if(v!==undefined&&v!==null&&String(v).trim()!=="")return String(v).trim();return ""};
  return {
    provider:aiNormProvider(pick(o.provider,o.ai_provider,s.ai_provider,"gemini")),
    model:pick(o.model,o.ai_model,s.ai_model),
    base_url:pick(o.base_url,o.ai_base_url,s.ai_base_url).replace(/\/+$/,""),
    api_key:pick(o.api_key,o.ai_api_key,s.ai_api_key)};
}
async function aiPublicConfig(){
  const c=await aiConfig();
  return {provider:c.provider,model:c.model,base_url:c.base_url,
    ai_provider:c.provider,ai_model:c.model,ai_base_url:c.base_url,
    ai_api_key_set:c.api_key?"1":"",ai_api_key_masked:c.api_key?"••••••••":""};
}
async function aiSettingsReply(){
  const c=await aiConfig();
  return {ok:true,
    settings:{provider:c.provider,model:c.model,base_url:c.base_url,api_key:"",
      has_api_key:!!c.api_key,api_key_masked:c.api_key?"••••"+c.api_key.slice(-4):""},
    ai:await aiPublicConfig()};
}
async function aiSaveSettings(body){
  const c=await aiConfig(body);
  await setSetting("ai_provider",c.provider);
  await setSetting("ai_model",c.model);
  await setSetting("ai_base_url",c.base_url);
  const typed=String(body.api_key||body.ai_api_key||"").trim();
  if(body.clear_api_key||c.provider==="local")await setSetting("ai_api_key","");
  else if(typed&&!typed.includes("•"))await setSetting("ai_api_key",typed);
  /* blank key = keep the saved key */
  return aiSettingsReply();
}
async function aiRemoveKey(){
  await setSetting("ai_api_key","");
  return aiSettingsReply();
}
async function aiFetchJson(url,opts,timeoutMs){
  const ctl=new AbortController();
  const t=setTimeout(()=>ctl.abort(),timeoutMs||120000);
  let r;
  try{r=await realFetch(url,{...opts,signal:ctl.signal})}
  catch(e){
    if(e&&e.name==="AbortError")
      throw new ApiError(400,"The AI took too long to answer. Try again, or use a smaller/faster model.");
    throw new ApiError(400,"Could not reach the AI ("+(e.message||e)+"). "+
      "Check internet, the server address, and — for Local AI — that Ollama / LM Studio is running "+
      "and allows connections from this phone (same Wi-Fi; use the computer's address, not localhost).");
  }finally{clearTimeout(t)}
  const data=await r.json().catch(()=>({}));
  if(!r.ok){
    const msg=(data.error&&(data.error.message||data.error))||data.message||("HTTP "+r.status);
    throw new ApiError(400,"AI error: "+String(msg).slice(0,300)+
      (r.status===401||r.status===403?" — check your API key.":"")+
      (r.status===404?" — check the model name and Base URL.":"")+
      (r.status===429?" — rate limit or quota: wait, or check your provider account.":""));
  }
  return data;
}
async function aiChat(cfg,system,user,timeoutMs){
  if(!cfg.model)throw new ApiError(400,
    "Write the model name in Settings → AI for Book Summaries first.");
  if(cfg.provider==="gemini"){
    if(!cfg.api_key)throw new ApiError(400,"No Gemini API key saved. Add it in Settings → AI for Book Summaries.");
    const base=cfg.base_url||"https://generativelanguage.googleapis.com/v1beta";
    const data=await aiFetchJson(
      `${base}/models/${encodeURIComponent(cfg.model)}:generateContent`,
      {method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":cfg.api_key},
       body:JSON.stringify({systemInstruction:{parts:[{text:system}]},
         contents:[{role:"user",parts:[{text:user}]}],
         generationConfig:{temperature:0.3,maxOutputTokens:4096}})},timeoutMs);
    const text=(((data.candidates||[])[0]||{}).content||{}).parts
      ?.map(p=>p.text||"").join("").trim();
    if(!text)throw new ApiError(400,"Gemini answered with no text. Try again or another model.");
    return text;
  }
  if(cfg.provider==="local"){
    const base=cfg.base_url||"http://localhost:11434";
    if(/\/v1$/.test(base)||/:1234(\/|$)/.test(base)){
      /* LM Studio (and Ollama's /v1) speak the OpenAI-compatible API. */
      const root=/\/v1$/.test(base)?base:base+"/v1";
      const data=await aiFetchJson(root+"/chat/completions",
        {method:"POST",headers:{"Content-Type":"application/json",
           ...(cfg.api_key?{Authorization:"Bearer "+cfg.api_key}:{})},
         body:JSON.stringify({model:cfg.model,temperature:0.3,
           messages:[{role:"system",content:system},{role:"user",content:user}]})},timeoutMs);
      const text=data.choices?.[0]?.message?.content?.trim();
      if(!text)throw new ApiError(400,"Local AI answered with no text. Is the model loaded in LM Studio?");
      return text;
    }
    const data=await aiFetchJson(base+"/api/chat",
      {method:"POST",headers:{"Content-Type":"application/json"},
       body:JSON.stringify({model:cfg.model,stream:false,
         messages:[{role:"system",content:system},{role:"user",content:user}]})},timeoutMs);
    const text=data.message?.content?.trim();
    if(!text)throw new ApiError(400,"Local AI answered with no text. Is the model downloaded in Ollama?");
    return text;
  }
  /* OpenAI-compatible */
  if(!cfg.api_key)throw new ApiError(400,"No API key saved. Add it in Settings → AI for Book Summaries.");
  const base=cfg.base_url||"https://api.openai.com/v1";
  const data=await aiFetchJson(base+"/chat/completions",
    {method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+cfg.api_key},
     body:JSON.stringify({model:cfg.model,temperature:0.3,
       messages:[{role:"system",content:system},{role:"user",content:user}]})},timeoutMs);
  const text=data.choices?.[0]?.message?.content?.trim();
  if(!text)throw new ApiError(400,"The AI answered with no text. Try again or another model.");
  return text;
}
async function aiTest(body){
  const cfg=await aiConfig(body);
  const reply=await aiChat(cfg,"You are a connection test. Answer very briefly.",
    "Reply with exactly: Afghan Reader AI works",60000);
  return {ok:true,provider:cfg.provider,model:cfg.model,
    message:`Connection works ✓ ${cfg.provider} model “${cfg.model}” answered: ${reply.slice(0,120)}`};
}
/* ----- Book Summary job: AI online / Local AI / Offline extractive ----- */
const summaryJobKey=id=>"summary_job_"+id;
const summarySavedKey=id=>"summary_saved_"+id;
function summaryNormMode(m){
  m=String(m||"extractive").toLowerCase().replace(/[\s-]+/g,"_");
  if(["ai","ai_online","online","gemini","openai"].includes(m))return "ai";
  if(["local","local_ai","ollama","lm_studio","lmstudio"].includes(m))return "local";
  if(["offline_ai","offline","on_device","ondevice","qwen","llama"].includes(m))return "offline-ai";
  return "extractive";
}
let summaryTextCache={id:0,text:"",segments:[],wordCount:0};
async function summaryBookText(book){
  if(summaryTextCache.id===book.id&&summaryTextCache.text)return summaryTextCache;
  const stored=String(book.content_text||"");
  let segments=[];
  if(summaryWordCount(stored)>=80)segments=summarySegmentsFromText(stored);
  else{
    let fallback=[];
    try{
      const content=await readContent(book);
      if(content.kind==="chapters")
        fallback=(content.chapters||[]).map(c=>({title:cleanMetaText(c.title||""),
          text:summaryHtmlText(c.html||"")})).filter(s=>s.text);
      else if(content.kind==="pdf"&&content.text)
        fallback=summarySegmentsFromText(content.text);
    }catch(e){}
    const fw=fallback.reduce((a,s)=>a+summaryWordCount(s.text),0);
    segments=fw>summaryWordCount(stored)?fallback
      :(stored.trim()?summarySegmentsFromText(stored):fallback);
  }
  const text=segments.map(s=>s.text).join("\n\n");
  summaryTextCache={id:book.id,text,segments,wordCount:summaryWordCount(text)};
  return summaryTextCache;
}
function summaryChunkRanges(text,mode){
  /* AI online: fewer, bigger parts (cost). Local: smaller parts (RAM).
     Extractive: many small parts so progress moves and notes stay long. */
  const target=mode==="ai"?14000:mode==="local"?6000:mode==="offline-ai"?3500:9000;
  const maxChunks=mode==="ai"?20:mode==="local"?30:mode==="offline-ai"?40:40;
  const size=Math.max(target,Math.ceil(text.length/maxChunks));
  const ranges=[];let start=0;
  while(start<text.length){
    let end=Math.min(text.length,start+size);
    if(end<text.length){
      const window=text.slice(start,end);
      const cut=Math.max(window.lastIndexOf("\n\n"),window.lastIndexOf(". "),
        window.lastIndexOf("\n"));
      if(cut>size*0.5)end=start+cut+1;
    }
    ranges.push([start,end]);start=end;
  }
  return ranges.length?ranges:[[0,text.length]];
}
function extractiveChunkNotes(chunkText,freq,titleWords){
  const sentences=summarySplitSentences([{title:"",text:chunkText}],true,true);
  if(!sentences.length)return "";
  let max=0.0001;
  for(const s of sentences){
    let tf=0;for(const w of s.tokens)tf+=Math.log1p(freq.get(w)||0);
    tf=s.tokens.size?tf/Math.sqrt(s.tokens.size):0;
    let score=tf+Math.min(0.45,(s.text.match(SUMMARY_CUES)||[]).length*0.15);
    for(const w of s.tokens)if(titleWords.has(w))score+=0.1;
    const wc=s.text.split(/\s+/).length;
    if(wc>=12&&wc<=30)score+=0.2;
    s.score=score;if(score>max)max=score;
  }
  for(const s of sentences)s.norm=s.score/max;
  const picked=summarySelect(sentences,Math.min(7,sentences.length),1)
    .sort((a,b)=>a.index-b.index);
  return picked.map(s=>s.text).join(" ");
}
function parseSummarySections(text){
  const sections=[];let cur=null;
  for(const raw of String(text||"").split(/\n/)){
    const line=raw.trim();
    const head=line.match(/^#{1,4}\s+(.+)$/)||line.match(/^\*\*([^*]{3,80})\*\*:?$/);
    if(head){cur={title:head[1].trim(),body:""};sections.push(cur);continue}
    if(!cur){if(!line)continue;cur={title:"Overview",body:""};sections.push(cur)}
    cur.body+=(cur.body?"\n":"")+raw;
  }
  return sections.map(s=>({title:s.title,body:s.body.trim()})).filter(s=>s.body);
}
async function summaryJobStart(book,modeIn,restart){
  const mode=summaryNormMode(modeIn);
  const existing=await jobLoad(summaryJobKey(book.id));
  if(existing&&!restart&&existing.status!=="done"&&existing.mode===mode){
    existing.status="running";
    return {job:await summaryJobPublic(book,await jobSave(summaryJobKey(book.id),existing))};
  }
  if(AUDIO_EXTS.includes(String(book.format||"").toLowerCase()))
    throw new ApiError(400,"This is an audiobook with no written transcript stored, so no honest summary can be made. Import a text copy (EPUB, TXT or text PDF) of the same book.");
  const {text,wordCount}=await summaryBookText(book);
  if(wordCount<25)throw new ApiError(400,
    "No readable text was found in this book (it may be a scanned/picture PDF or an unsupported format), so no honest summary can be made. Import an EPUB, TXT or text-PDF copy.");
  if(mode==="offline-ai"){
    const st=await offlineAiStatus();
    if(!st.available)throw new ApiError(400,st.error||
      "Offline AI is not available in this build.");
    if(!st.ready)throw new ApiError(400,
      "Offline AI model is not downloaded yet. Download it in Settings first (one time, about 462 MB), or choose Offline extractive.");
  }else if(mode!=="extractive"){
    const cfg=await aiConfig();
    if(mode==="ai"&&cfg.provider==="local")
      throw new ApiError(400,"Your Settings provider is Local — choose “Local AI”, or change the provider in Settings.");
    if(mode==="local"&&cfg.provider!=="local")
      throw new ApiError(400,"Local AI is not set up. In Settings choose “Local — Ollama / LM Studio”, write the model and address, and Test it.");
    if(!cfg.model)throw new ApiError(400,"Write the model name in Settings → AI for Book Summaries first.");
    if(mode==="ai"&&!cfg.api_key)throw new ApiError(400,"No API key saved. Add it in Settings → AI for Book Summaries, or use Offline extractive.");
  }
  const ranges=summaryChunkRanges(text,mode);
  const combine=(mode!=="extractive"&&ranges.length>1)?1:0; /* offline-ai too */
  const job={kind:"summary",book_id:book.id,mode,status:"running",
    total:ranges.length+combine,done:0,failed:0,next_index:0,
    chunk_ranges:ranges,partials:[],current_title:book.title||"",
    word_count:wordCount,error:"",created_at:nowIso()};
  return {job:await summaryJobPublic(book,await jobSave(summaryJobKey(book.id),job))};
}
async function summaryJobPublic(book,job){
  const pub=jobPublic(job);
  if(pub&&pub.status==="done"){
    const saved=await jobLoad(summarySavedKey(book.id));
    if(saved)pub.summary=saved;
  }
  return pub;
}
async function summaryAssemble(book,job){
  const base=await bookSummary(book); /* short summary, lines, words, questions */
  const partials=job.partials.filter(Boolean);
  let longText="",sections=[],note="";
  if(job.mode==="extractive"){
    const groupCount=Math.min(6,Math.max(1,partials.length));
    const per=Math.ceil(partials.length/groupCount);
    for(let g=0;g<groupCount;g++){
      const body=partials.slice(g*per,(g+1)*per).join("\n\n");
      if(body)sections.push({title:groupCount>1?`Part ${g+1} of the book`:"The book in detail",body});
    }
    longText=sections.map(s=>`## ${s.title}\n${s.body}`).join("\n\n");
    note="Made offline on your phone from the book's own sentences (extractive, not AI). "+
      "It chooses important-looking lines part by part, so it can miss ideas — read the book itself for the full meaning.";
  }else{
    longText=partials[partials.length-1]||"";
    sections=parseSummarySections(longText);
    const cfg=await aiConfig();
    note=job.mode==="ai"
      ?`Made with AI online (${cfg.provider}, model ${cfg.model}). The book's text was sent in parts to your provider. AI can make mistakes — check important ideas in the book itself.`
      :job.mode==="offline-ai"
      ?"Made with Offline AI on this phone (Qwen3-0.6B). No internet was used and the book text never left your phone. A small on-phone model can make mistakes — check important ideas in the book itself."
      :`Made with Local AI on your own computer (${cfg.model}). The book text stayed on your devices. AI can make mistakes — check important ideas in the book itself.`;
  }
  const overview=(sections.find(s=>/overview|short summary|introduction/i.test(s.title))||{}).body;
  const saved={title:base.title,author:base.author,mode:job.mode,
    short_summary:(overview?overview.split(/\n\s*\n/)[0]:base.short_summary)||base.short_summary,
    long_summary:longText,sections,
    key_ideas:base.key_ideas,important_lines:base.important_lines,
    difficult_words:base.difficult_words,questions:base.questions,
    honest_note:note,word_count:job.word_count||base.word_count,
    created_at:nowIso()};
  await setSetting(summarySavedKey(book.id),JSON.stringify(saved));
  await logActivity(`Made a ${job.mode} summary of “${book.title}”`);
  return saved;
}
async function summaryJobStep(book,limit){
  const job=await jobLoad(summaryJobKey(book.id));
  if(!job)throw new ApiError(404,"No summary job yet. Press Generate first.");
  if(job.status!=="running")return {job:await summaryJobPublic(book,job)};
  const n=Math.max(1,Math.min(3,+limit||1));
  const {text}=await summaryBookText(book);
  for(let i=0;i<n&&job.next_index<job.total;i++){
    const idx=job.next_index;
    try{
      if(idx<job.chunk_ranges.length){
        const [a,b]=job.chunk_ranges[idx];
        const chunk=text.slice(a,b);
        if(job.mode==="extractive"){
          const freq=new Map();
          for(const w of summaryTokens(text))
            if(w.length>=3&&!SUMMARY_STOP.has(w))freq.set(w,(freq.get(w)||0)+1);
          const titleWords=new Set(summaryTokens((book.title||"")+" "+(book.author||"")));
          job.partials[idx]=extractiveChunkNotes(chunk,freq,titleWords);
        }else if(job.mode==="offline-ai"){
          job.partials[idx]=await offlineGenerate(
            `You summarize one part of a book for an Afghan English learner. `+
            `Use only the text given; never invent events, names or quotes. `+
            `Write clear, simple English. /no_think\n\n`+
            `Book: "${book.title}"${book.author?" by "+book.author:""}\n`+
            `This is part ${idx+1} of ${job.chunk_ranges.length}. `+
            `Write short notes on this part only: what happens / what is taught, `+
            `the main ideas with reasons or examples, important names explained simply. `+
            `Use short headings or bullet points. About 150-220 words.\n\n---\n`+chunk,
            320,0.3);
        }else{
          const cfg=await aiConfig();
          job.partials[idx]=await aiChat(cfg,
            "You summarize one part of a book for an Afghan English learner. "+
            "Use only the text given; never invent events, names or quotes. "+
            "Write clear, simple English.",
            `Book: “${book.title}”${book.author?" by "+book.author:""}\n`+
            `This is part ${idx+1} of ${job.chunk_ranges.length}. `+
            "Write detailed notes on this part only: what happens / what is taught, "+
            "the main ideas with their reasons or examples, and any important names or terms explained simply. "+
            "Use short headings and bullet points where helpful. Aim for 250-450 words.\n\n---\n"+chunk);
        }
      }else{
        /* Final combine step for multi-part AI summaries. */
        const cfg=await aiConfig();
        let notes=job.partials.slice(0,job.chunk_ranges.length)
          .map((p,i)=>`### Notes on part ${i+1}\n${p}`).join("\n\n");
        if(job.mode==="offline-ai"){
          if(notes.length>9000)notes=notes.slice(0,4500)+"\n...\n"+notes.slice(-4500);
          job.partials[idx]=await offlineGenerate(
            `You write a structured book summary for an Afghan English learner, `+
            `from part-by-part notes. Use only the notes; never invent events, names or quotes. `+
            `Write clear, simple English with markdown headings. /no_think\n\n`+
            `Book: "${book.title}"${book.author?" by "+book.author:""}\n\n`+
            `Write the final summary with exactly these headings:\n`+
            `## Overview\n## Main ideas\n## The book part by part\n## Themes and lessons\n`+
            `## Words and ideas to remember\n## Questions to think\n`+
            `Be specific to this book (about 600-900 words).\n\n---\n`+notes,
            900,0.3);
        }else job.partials[idx]=await aiChat(cfg,
          "You write a long, structured book summary for an Afghan English learner, "+
          "from part-by-part notes. Use only the notes; never invent events, names or quotes. "+
          "Write clear, simple English with markdown headings.",
          `Book: “${book.title}”${book.author?" by "+book.author:""}\n\n`+
          "Write the final long summary with exactly these headings:\n"+
          "## Overview\n## Main ideas\n## The book part by part\n## Themes and lessons\n"+
          "## Words and ideas to remember\n## Questions to think\n"+
          "Be detailed and specific to this book (about 900-1400 words). "+
          "Do not quote sentences you are not sure are exact.\n\n---\n"+notes);
      }
    }catch(e){
      job.failed++;job.error=e.message;job.status="error";
      await jobSave(summaryJobKey(book.id),job);
      return {job:await summaryJobPublic(book,job)};
    }
    job.next_index++;job.done=job.next_index;job.error="";
    await jobSave(summaryJobKey(book.id),job); /* persist after every part */
  }
  if(job.done>=job.total){
    await summaryAssemble(book,job);
    job.status="done";job.current_title="";
    await jobSave(summaryJobKey(book.id),job);
  }
  return {job:await summaryJobPublic(book,job)};
}
async function summaryJobAction(book,action){
  const job=await jobLoad(summaryJobKey(book.id));
  if(!job)return {job:null};
  if(action==="pause"&&job.status==="running")job.status="paused";
  if(action==="cancel"&&job.status!=="done")job.status="cancelled";
  if(action==="resume"&&job.status!=="done"){job.status="running";job.error=""}
  return {job:await summaryJobPublic(book,await jobSave(summaryJobKey(book.id),job))};
}
/* ----- summary PDF: simple multi-page PDF built in JS (no library) ----- */
function pdfWinAnsi(s){
  const map={"•":149,"–":150,"—":151,"‘":145,"’":146,"“":147,"”":148,"…":133,
    "✓":0x76,"✅":0x76,"📝":0,"🤖":0,"💻":0,"⬇":0,"↗":0,"⏸":0,"▶":0,"↺":0,"✨":0};
  let out="";
  for(const ch of String(s||"")){
    const code=ch.codePointAt(0);
    if(map[ch]!==undefined){if(map[ch])out+=String.fromCharCode(map[ch]);continue}
    if(code>=32&&code<=126||code>=160&&code<=255)out+=ch;
    else if(code===9)out+=" ";
    /* Pashto/Urdu script cannot be drawn with the built-in PDF fonts;
       it stays readable in the app and Notebook. */
  }
  return out.replace(/\s+/g," ").trim();
}
function summaryPdfLines(s){
  const blocks=[];
  const add=(kind,text)=>{if(text&&String(text).trim())blocks.push([kind,String(text).trim()])};
  add("title",s.title);add("author",s.author?"by "+s.author:"");
  add("meta",(s.mode?"Made with: "+s.mode+" summary":"")+
    (s.word_count?` · book: ${Number(s.word_count).toLocaleString()} words`:"")+
    " · Afghan Reader");
  if(s.short_summary){add("h","Short summary");add("p",s.short_summary)}
  const sections=Array.isArray(s.sections)?s.sections:[];
  if(sections.length){add("h","Long summary");
    for(const sec of sections){add("h2",sec.title);add("p",sec.body)}}
  else if(s.long_summary){add("h","Long summary");
    for(const raw of String(s.long_summary).split(/\n/)){
      const line=raw.trim();if(!line)continue;
      const head=line.match(/^#{1,4}\s+(.+)$/)||line.match(/^\*\*([^*]{3,80})\*\*:?$/);
      if(head)add("h2",head[1]);
      else add(/^[-*•]\s+/.test(line)?"li":"p",line.replace(/^[-*•]\s+/,""));
    }}
  if((s.key_ideas||[]).length){add("h","Key ideas");
    for(const x of s.key_ideas)add("li",x)}
  if((s.important_lines||[]).length){add("h","Important lines");
    for(const x of s.important_lines)add("quote",`"${x.text}"${x.location?" ("+x.location+")":""}`)}
  if((s.difficult_words||[]).length){add("h","Difficult words");
    for(const x of s.difficult_words)add("li",`${x.word} — ${x.en||""}`);
    add("note","Pashto and Urdu meanings are in the app / Notebook (built-in PDF fonts cannot draw that script).")}
  if((s.questions||[]).length){add("h","Questions to think");
    s.questions.forEach((x,i)=>add("li",(i+1)+". "+x))}
  add("note",s.honest_note);
  add("note","Developer: Niaz Ur Rehman Alokozai · Afghan Reader");
  return blocks;
}
function wrapPdfText(text,maxChars){
  const words=pdfWinAnsi(text).split(" ").filter(Boolean),lines=[];let line="";
  for(const w of words){
    if((line+" "+w).trim().length>maxChars&&line){lines.push(line);line=w}
    else line=(line+" "+w).trim();
    while(line.length>maxChars){lines.push(line.slice(0,maxChars));line=line.slice(maxChars)}
  }
  if(line)lines.push(line);
  return lines.length?lines:[""];
}
function buildSummaryPdf(s,style){
  const hand=style==="handwritten";
  const W=595,H=842,margin=hand?64:56,top=64,bottom=56;
  const fonts={title:["F2",hand?21:20],author:["F3",13],meta:["F1",9.5],
    h:["F2",hand?15:14],h2:["F2",12],p:[hand?"F3":"F1",hand?12:11],
    li:[hand?"F3":"F1",hand?12:11],quote:["F3",11.5],note:["F3",9.5]};
  const leading={title:26,author:18,meta:14,h:22,h2:18,p:hand?24:16.5,
    li:hand?24:16.5,quote:17,note:14};
  const pages=[];let page=[],y=H-top;
  const newPage=()=>{pages.push(page);page=[];y=H-top};
  const escPdf=t=>t.replace(/\\/g,"\\\\").replace(/\(/g,"\\(").replace(/\)/g,"\\)");
  for(const [kind,text] of summaryPdfLines(s)){
    const [font,size]=fonts[kind]||fonts.p;
    const maxChars=Math.max(30,Math.floor((W-margin*2)/(size*0.5)));
    const lines=wrapPdfText(text,maxChars-(kind==="li"?3:0));
    const need=lines.length*leading[kind]+(kind==="h"?12:kind==="title"?4:7);
    if(y-need<bottom&&page.length)newPage();
    if(kind==="h")y-=8;
    for(const line of lines){
      if(y-leading[kind]<bottom)newPage();
      y-=leading[kind];
      const x=margin+(kind==="li"?16:kind==="quote"?12:0);
      const shown=(kind==="li"&&line===lines[0]?"- ":"")+line;
      page.push({font,size,x,y,text:escPdf(pdfWinAnsi(shown)),kind});
    }
    y-=kind==="h"?4:6;
  }
  if(page.length||!pages.length)pages.push(page);
  /* Assemble objects with byte-accurate xref (latin-1 string = bytes). */
  const objects=[];
  const addObj=body=>{objects.push(body);return objects.length};
  const fontObjs={
    F1:addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
    F2:addObj("<< /Type /Font /Subtype /Type1 /BaseFont /"+(hand?"Times-BoldItalic":"Helvetica-Bold")+" /Encoding /WinAnsiEncoding >>"),
    F3:addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>")};
  const pageObjNums=[];
  pages.forEach((lines,pi)=>{
    let content="";
    if(hand){
      content+="0.999 0.988 0.941 rg 0 0 "+W+" "+H+" re f\n";
      content+="0.55 0.71 0.94 RG 0.7 w\n";
      for(let ly=H-88;ly>44;ly-=24)content+=`36 ${ly} m ${W-30} ${ly} l S\n`;
      content+="0.91 0.42 0.42 RG 1.2 w 52 0 m 52 "+H+" l S\n";
      content+="0.17 0.13 0.09 rg\n";
    }else{
      content+="0.88 0.54 0.18 rg 0 "+(H-10)+" "+W+" 10 re f\n";
      content+="0.13 0.10 0.07 rg\n";
    }
    for(const l of lines)
      content+=`BT /${l.font} ${l.size} Tf ${l.x} ${Math.round(l.y)} Td (${l.text}) Tj ET\n`;
    content+=`BT /F1 9 Tf ${W/2-28} 34 Td (Afghan Reader - page ${pi+1} of ${pages.length}) Tj ET\n`;
    const streamNum=addObj(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
    pageObjNums.push(addObj(
      `<< /Type /Page /Parent PAGES /MediaBox [0 0 ${W} ${H}] `+
      `/Resources << /Font << /F1 ${fontObjs.F1} 0 R /F2 ${fontObjs.F2} 0 R /F3 ${fontObjs.F3} 0 R >> >> `+
      `/Contents ${streamNum} 0 R >>`));
  });
  const pagesNum=addObj(`<< /Type /Pages /Kids [${pageObjNums.map(n=>n+" 0 R").join(" ")}] /Count ${pages.length} >>`);
  const catalogNum=addObj(`<< /Type /Catalog /Pages ${pagesNum} 0 R >>`);
  let pdf="%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";const offsets=[0];
  objects.forEach((body,i)=>{
    offsets.push(pdf.length);
    pdf+=`${i+1} 0 obj\n${body.replace(/PAGES/g,pagesNum+" 0 R")}\nendobj\n`;
  });
  const xrefAt=pdf.length;
  pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`;
  for(let i=1;i<=objects.length;i++)
    pdf+=String(offsets[i]).padStart(10,"0")+" 00000 n \n";
  pdf+=`trailer\n<< /Size ${objects.length+1} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  const bytes=new Uint8Array(pdf.length);
  for(let i=0;i<pdf.length;i++)bytes[i]=pdf.charCodeAt(i)&0xff;
  return bytes;
}
async function summaryPdfResponse(book,style){
  let saved=await jobLoad(summarySavedKey(book.id));
  if(!saved)saved=await bookSummary(book); /* quick notes still export */
  const bytes=buildSummaryPdf(saved,style==="handwritten"?"handwritten":"professional");
  const name=(String(book.title||"book").replace(/[\\/:*?"<>|]+/g," ").trim()||"book")+
    "-summary-"+(style==="handwritten"?"handwritten":"professional")+".pdf";
  return new Response(bytes,{headers:{"Content-Type":"application/pdf",
    "Content-Disposition":'attachment; filename="'+name.replace(/"/g,"")+'"'}});
}



/* ---------- Offline AI on this phone (Qwen3-0.6B via llama.cpp) ----------
   Native Capacitor plugin "OfflineAI" (Java + JNI). The model is not in the
   APK: it downloads only on tap, to internal storage, resumable + SHA-256
   verified natively. In a plain browser / web harness there is no plugin,
   and every route below says so honestly instead of pretending. */
const OFFLINE_AI_MODEL={name:"Qwen3-0.6B (Q4_K_M)",
  file_name:"Qwen_Qwen3-0.6B-Q4_K_M.gguf",size_bytes:484220320,
  sha256:"9acfc1e001311f34b4252001b626f2e466d592a42065f66571bff3790d4e1b14",
  license:"Apache-2.0",engine:"llama.cpp b13815"};
function offlineAiPlugin(){
  const cap=(typeof window!=="undefined"&&window.Capacitor)||null;
  const plug=cap&&cap.Plugins&&cap.Plugins.OfflineAI;
  return (plug&&typeof plug.status==="function"&&typeof plug.generate==="function")
    ?plug:null}
async function offlineAiStatus(){
  const plug=offlineAiPlugin();
  if(!plug)return {ok:true,available:false,native_available:false,
    state:"unavailable",status:"unavailable",ready:false,downloaded:false,
    installed:false,downloading:false,paused:false,bytes_downloaded:0,
    downloaded_bytes:0,total_bytes:OFFLINE_AI_MODEL.size_bytes,
    size_bytes:OFFLINE_AI_MODEL.size_bytes,percent:0,progress:0,
    progress_percent:0,model:OFFLINE_AI_MODEL,
    model_name:OFFLINE_AI_MODEL.name,file_name:OFFLINE_AI_MODEL.file_name,
    error:"Offline AI is not available in this build or browser. "+
      "Install the Afghan Reader Android app (arm64) to download and use the on-phone model."};
  try{
    const st=await plug.status();
    return {ok:true,available:true,native_available:true,
      model:OFFLINE_AI_MODEL,model_name:OFFLINE_AI_MODEL.name,
      file_name:OFFLINE_AI_MODEL.file_name,...st};
  }catch(e){
    return {ok:true,available:false,native_available:false,state:"error",
      status:"error",ready:false,downloaded:false,installed:false,
      downloading:false,paused:false,bytes_downloaded:0,downloaded_bytes:0,
      total_bytes:OFFLINE_AI_MODEL.size_bytes,size_bytes:OFFLINE_AI_MODEL.size_bytes,
      percent:0,progress:0,progress_percent:0,model:OFFLINE_AI_MODEL,
      model_name:OFFLINE_AI_MODEL.name,file_name:OFFLINE_AI_MODEL.file_name,
      error:"Offline AI could not start: "+(e.message||e)}}}
async function offlineAiAction(action){
  const plug=offlineAiPlugin();
  if(!plug)throw new ApiError(400,(await offlineAiStatus()).error);
  const fn={download:"download",pause:"pause",resume:"resume",
    delete:"deleteModel",deleteModel:"deleteModel"}[action];
  if(!fn||typeof plug[fn]!=="function")
    throw new ApiError(400,"Unknown offline AI action: "+action);
  try{await plug[fn]()}
  catch(e){throw new ApiError(400,e.message||String(e))}
  const st=await offlineAiStatus();
  return {...st,offline_ai:st}}
async function offlineGenerate(prompt,maxTokens,temperature){
  const plug=offlineAiPlugin();
  if(!plug)throw new ApiError(400,(await offlineAiStatus()).error);
  const st=await offlineAiStatus();
  if(!st.ready)throw new ApiError(400,
    "Offline AI model is not downloaded yet. Download it in Settings first "+
    "(one time, about 462 MB), then try again.");
  let out;
  try{out=await plug.generate({prompt:String(prompt||""),
    maxTokens:maxTokens||384,temperature:temperature??0.3})}
  catch(e){throw new ApiError(400,e.message||String(e))}
  const text=String((out&&out.text)||"")
    .replace(/<think>[\s\S]*?<\/think>/gi,"").trim();
  if(!text)throw new ApiError(400,"Offline AI gave an empty answer. Try again.");
  return text}
/* Which engine for ask/ai: explicit mode wins; otherwise offline if the
   model is ready, else the saved online provider, else a clear error. */
async function aiEngineFor(modeIn){
  const m=String(modeIn||"").toLowerCase().replace(/[\s-]+/g,"_");
  if(["offline_ai","offline","on_device","ondevice","qwen","llama"].includes(m))
    return "offline-ai";
  if(["online","ai","ai_online","gemini","openai","local","local_ai"].includes(m))
    return "online";
  const st=await offlineAiStatus();
  if(st.ready)return "offline-ai";
  const cfg=await aiConfig();
  if(cfg.model&&(cfg.api_key||cfg.provider==="local"))return "online";
  throw new ApiError(400,
    "No AI is ready yet. Either download Offline AI in Settings (one time, "+
    "about 462 MB, then it works with no internet), or add an AI provider "+
    "and API key in Settings for online AI.");
}
/* ----- RAG over the book's own text (JS ranking, no embeddings) ----- */
function ragChunks(book,segments){
  const chunks=[];let offset=0;
  const totalChars=Math.max(1,segments.reduce((a,s)=>a+s.text.length,0));
  segments.forEach((seg,segIdx)=>{
    const text=String(seg.text||"");
    const SIZE=1200,STEP=1050;
    for(let start=0;start<text.length;start+=STEP){
      const piece=text.slice(start,start+SIZE).trim();
      if(piece.length<40&&chunks.length)continue;
      const charPos=offset+start;
      chunks.push({text:piece,chapter:seg.title||"",
        chapter_index:segIdx,char_pos:charPos,
        page_approx:book.pages>0
          ?Math.max(1,Math.min(book.pages,
              1+Math.floor(charPos/totalChars*book.pages))):null,
        percent:Math.round(charPos/totalChars*100)});
      if(start+SIZE>=text.length)break;
    }
    offset+=text.length+2;
  });
  return chunks;
}
function ragRank(question,chunks){
  const qTokens=[...new Set(summaryTokens(question)
    .filter(w=>w.length>=3&&!SUMMARY_STOP.has(w)))];
  const phrase=String(question||"").toLowerCase().replace(/[^a-z0-9 ]/g," ")
    .replace(/\s+/g," ").trim();
  const df=new Map();
  const chunkTokens=chunks.map(c=>{
    const counts=new Map();
    for(const w of summaryTokens(c.text))counts.set(w,(counts.get(w)||0)+1);
    for(const w of qTokens)if(counts.has(w))df.set(w,(df.get(w)||0)+1);
    return counts});
  const N=Math.max(1,chunks.length);
  return chunks.map((c,i)=>{
    let score=0;
    for(const w of qTokens){
      const tf=chunkTokens[i].get(w)||0;
      if(tf)score+=(1+Math.log(tf))*Math.log(1+N/(1+(df.get(w)||0)));
    }
    if(phrase.length>12&&c.text.toLowerCase().includes(phrase))score+=3;
    return {...c,score:Math.round(score*1000)/1000};
  }).sort((a,b)=>b.score-a.score);
}
async function bookAsk(book,body){
  const question=String(body.question||body.q||"").trim();
  if(!question)throw new ApiError(400,"Write a question about this book first.");
  if(AUDIO_EXTS.includes(String(book.format||"").toLowerCase()))
    throw new ApiError(400,"This is an audiobook with no written transcript stored, so questions cannot be answered from its text. Import a text copy (EPUB, TXT or text PDF).");
  const {segments,wordCount}=await summaryBookText(book);
  if(wordCount<25)throw new ApiError(400,
    "No readable text was found in this book (it may be a scanned/picture PDF), so questions cannot be answered from it.");
  const ranked=ragRank(question,ragChunks(book,segments));
  const engine=await aiEngineFor(body.mode);
  const topN=engine==="offline-ai"?4:6;
  const cap=engine==="offline-ai"?4500:12000;
  let used=[],usedChars=0;
  for(const c of ranked){
    if(used.length>=topN)break;
    if(c.score<=0&&used.length)break;
    if(usedChars+c.text.length>cap&&used.length)break;
    used.push(c);usedChars+=c.text.length;
  }
  if(!used.length&&ranked.length)used=[ranked[0]];
  const citations=used.filter(c=>c.score>0).map((c,i)=>({
    n:i+1,chapter:c.chapter||null,chapter_index:c.chapter_index,
    page_approx:c.page_approx,percent:c.percent,
    location:(c.chapter?c.chapter:"About "+c.percent+"% through the book")+
      (c.page_approx?" (approx. page "+c.page_approx+")":""),
    excerpt:c.text.replace(/\s+/g," ").slice(0,240),score:c.score}));
  const context=used.map((c,i)=>
    `[${i+1}] ${c.chapter?"("+c.chapter+") ":""}${c.text}`).join("\n\n");
  const system="You answer questions about one book for an Afghan English learner, "+
    "using ONLY the book passages given. If the passages do not contain the answer, "+
    "say so honestly. Write clear, simple English. Mention passage numbers like [1] "+
    "where they support your answer. Never invent events, names or quotes.";
  const user=`Book: "${book.title}"${book.author?" by "+book.author:""}\n\n`+
    `Passages from the book:\n${context}\n\nQuestion: ${question}`;
  const r=engine==="offline-ai"
    ?{text:await offlineGenerate(system+"\n\n"+user+" /no_think",512,0.3),
      mode:"offline-ai",model:OFFLINE_AI_MODEL.name}
    :await (async()=>{const cfg=await aiConfig();
        return {text:await aiChat(cfg,system,user),mode:"online",
          model:cfg.model,provider:cfg.provider}})();
  return {ok:true,answer:r.text,text:r.text,question,mode:r.mode,
    model:r.model,provider:r.provider||null,citations,sources:citations};
}
/* ----- Per-book AI actions: explain / translate / chapter-summary /
   flashcards / quiz / reading-plan. Same engine choice as Ask; no extra
   model download. ----- */
function parseFlashcards(text){
  const cards=[];let q=null;
  for(const raw of String(text||"").split(/\n/)){
    const line=raw.trim().replace(/^[-*•]\s+/,"");
    const qm=line.match(/^(?:Q|Question|Front)\s*\d*\s*[:.)-]\s*(.+)$/i);
    const am=line.match(/^(?:A|Answer|Back)\s*\d*\s*[:.)-]\s*(.+)$/i);
    if(qm){q=qm[1].trim();continue}
    if(am&&q){cards.push({question:q,answer:am[1].trim(),
      front:q,back:am[1].trim()});q=null}
  }
  return cards;
}
async function bookAiAction(book,body){
  const action=String(body.action||"").toLowerCase().replace(/[\s_]+/g,"-");
  const known=["explain","translate","chapter-summary","flashcards","quiz","reading-plan"];
  if(!known.includes(action))throw new ApiError(400,
    "Unknown AI action. Use one of: "+known.join(", ")+".");
  const engine=await aiEngineFor(body.mode);
  const cap=engine==="offline-ai"?3500:12000;
  const targetLang=String(body.target_lang||body.language||"Pashto").trim()||"Pashto";
  let text=String(body.text||"").trim();
  let chapterTitle="";
  if(!text&&(body.chapter!==undefined&&body.chapter!==null&&body.chapter!==""
      ||action==="chapter-summary"||action==="flashcards"||action==="quiz")){
    const {segments}=await summaryBookText(book);
    let seg=null;
    if(typeof body.chapter==="number"||/^\d+$/.test(String(body.chapter||"")))
      seg=segments[+body.chapter]||null;
    else if(body.chapter)
      seg=segments.find(s=>(s.title||"").toLowerCase()
        .includes(String(body.chapter).toLowerCase()))||null;
    if(!seg&&action!=="reading-plan")seg=segments[0]||null;
    if(seg){text=String(seg.text||"");chapterTitle=seg.title||""}
  }
  if(["explain","translate"].includes(action)&&!text)
    throw new ApiError(400,"Select some text first, then tap "+
      (action==="explain"?"Explain":"Translate")+".");
  if(action!=="reading-plan"&&!text.trim())
    throw new ApiError(400,"No readable text was found for this action.");
  text=text.slice(0,cap);
  const head=`Book: "${book.title}"${book.author?" by "+book.author:""}`+
    (chapterTitle?`\nChapter: ${chapterTitle}`:"");
  const simple="Write clear, simple English for an Afghan English learner. "+
    "Use only the text given; never invent events, names or quotes.";
  let system,user,maxTokens=512;
  if(action==="explain"){
    system="You explain book text simply. "+simple;
    user=`${head}\n\nExplain this text:\n"""\n${text}\n"""\n\n`+
      `Give: 1) the meaning in simple English, 2) difficult words with simple meanings`+
      (targetLang?`, 3) the main idea in ${targetLang} in 1-2 sentences.` :".");
  }else if(action==="translate"){
    system=`You translate book text into ${targetLang}, naturally and faithfully. `+
      "Keep names as they are. Give only the translation, then a short list of difficult words if any.";
    user=`${head}\n\nTranslate this text into ${targetLang}:\n"""\n${text}\n"""`;
  }else if(action==="chapter-summary"){
    system="You summarize one chapter. "+simple;maxTokens=640;
    user=`${head}\n\nSummarize this chapter text: what happens / what is taught, `+
      `main ideas with reasons or examples, and 3 questions to think about.\n\n---\n${text}`;
  }else if(action==="flashcards"){
    system="You make study flashcards from book text. "+simple;maxTokens=640;
    user=`${head}\n\nMake 8 flashcards from this text. Use exactly this format for each:\n`+
      `Q: question\nA: short answer\n\n---\n${text}`;
  }else if(action==="quiz"){
    system="You make a reading quiz from book text. "+simple;maxTokens=640;
    user=`${head}\n\nMake a quiz of 5 multiple-choice questions from this text. `+
      `Each question has options A, B, C, D. Put "Answers:" with the correct letters at the very end.\n\n---\n${text}`;
  }else{ /* reading-plan */
    const days=Math.max(1,Math.min(365,+body.days||30));
    const {wordCount}=await summaryBookText(book).catch(()=>({wordCount:0}));
    system="You make a kind, realistic reading plan. "+simple;maxTokens=640;
    user=`${head}\nPages: ${book.pages||"unknown"}. Words: ${wordCount||"unknown"}. `+
      `Reading progress: ${book.progress||0}%.\n\n`+
      `Make a ${days}-day reading plan for this book: minutes and pages per day, `+
      `what to do each week, how to learn new words while reading, and a small reward idea. `+
      `Keep it encouraging for a learner with little free time.`;
  }
  const r=engine==="offline-ai"
    ?{text:await offlineGenerate(system+"\n\n"+user+" /no_think",maxTokens,0.3),
      mode:"offline-ai",model:OFFLINE_AI_MODEL.name}
    :await (async()=>{const cfg=await aiConfig();
        return {text:await aiChat(cfg,system,user),mode:"online",
          model:cfg.model,provider:cfg.provider}})();
  const out={ok:true,action,mode:r.mode,model:r.model,
    provider:r.provider||null,chapter:chapterTitle||null,
    result:r.text,text:r.text};
  if(action==="flashcards")out.flashcards=parseFlashcards(r.text);
  return out;
}

/* ---------- router ---------- */
function jsonResponse(obj,code){return new Response(JSON.stringify(obj),
  {status:code||200,headers:{"Content-Type":"application/json"}})}
async function handleApi(path,method,body,headers,query){
  await seed();
  if(path==="/api/status"){const s=await getSettings(),u=await currentUser(headers);
    return {setup_done:s.setup_done==="1",app_name:s.app_name,app_version:VERSION,
      app_display_name:APP_NAME,developer:DEVELOPER,user:u?u.name:null}}
  if(path==="/api/setup"&&method==="POST"){
    const s=await getSettings();
    if(s.setup_done==="1")throw new ApiError(400,"Setup is already done. Sign in.");
    const name=(body.name||"Reader").trim(),username=(body.username||"admin").trim(),pw=body.password||"";
    if(pw.length<4)throw new ApiError(400,"Password must be at least 4 characters.");
    const {hash,salt}=await hashPassword(pw);
    const id=await put("users",{username,name,password_hash:hash,salt,role:"admin",created_at:nowIso()});
    await setSetting("setup_done","1");
    if(body.app_name)await setSetting("app_name",String(body.app_name).trim());
    try{await loadFreeBooks()}catch(e){} const keep=body.keep_signed_in!==false,sess=await createSession(id,keep);
    return {token:sess.token,name,keep_signed_in:keep,expires_at:sess.expires_at}}
  if(path==="/api/login"&&method==="POST"){
    const u=(await all("users")).find(x=>x.username===(body.username||"").trim());
    if(!u)throw new ApiError(401,"Wrong username or password.");
    const {hash}=await hashPassword(body.password||"",u.salt);
    if(hash!==u.password_hash)throw new ApiError(401,"Wrong username or password.");
    const keep=body.keep_signed_in!==false,sess=await createSession(u.id,keep);
    return {token:sess.token,name:u.name,keep_signed_in:keep,expires_at:sess.expires_at}}
  const user=await requireUser(headers);
  if(path==="/api/logout"){const tok=(headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
    await del("sessions",await sha256Hex(new TextEncoder().encode(tok)));return {ok:true}}
  if(path==="/api/logout-all"){for(const s of await all("sessions"))
      if(s.user_id===user.id)await del("sessions",s.id);return {ok:true}}
  if(path==="/api/ai/settings"&&method==="GET")return await aiSettingsReply();
  if(path==="/api/ai/settings"&&method==="POST")return await aiSaveSettings(body);
  if(path==="/api/ai/settings/remove"&&method==="POST")return await aiRemoveKey();
  if((path==="/api/ai/test"||path==="/api/ai/settings/test")&&method==="POST")
    return await aiTest(body);
  if(path==="/api/offline-ai/status"&&method==="GET"){
    const st=await offlineAiStatus();return {...st,offline_ai:st}}
  if(path==="/api/offline-ai/download"&&method==="POST")
    return await offlineAiAction("download");
  if(path==="/api/offline-ai/pause"&&method==="POST")
    return await offlineAiAction("pause");
  if(path==="/api/offline-ai/resume"&&method==="POST")
    return await offlineAiAction("resume");
  if((path==="/api/offline-ai/delete"||path==="/api/offline-ai/delete-model")
      &&method==="POST")
    return await offlineAiAction("delete");
  if(path==="/api/organize/job"&&method==="GET"){
    const job=await jobLoad(ORGANIZE_JOB_KEY);return {job:jobPublic(job)}}
  if(path==="/api/organize/job/start"&&method==="POST")
    return await organizeJobStart(!!body.restart);
  if(path==="/api/organize/job/step"&&method==="POST")
    return await organizeJobStep(body.limit);
  if(path==="/api/organize/job/pause"&&method==="POST")return await organizeJobAction("pause");
  if(path==="/api/organize/job/resume"&&method==="POST")return await organizeJobAction("resume");
  if(path==="/api/organize/job/cancel"&&method==="POST")return await organizeJobAction("cancel");
  if(path==="/api/dashboard")return {dashboard:await dashboard(),settings:await publicSettings()};
  if(path==="/api/books"&&method==="GET"){
    const books=(await all("books")).sort((a,b)=>String(b.added_at).localeCompare(String(a.added_at))||b.id-a.id);
    const out=[];for(const b of books)out.push(await bookDict(b));
    return {books:out,shelves:(await all("shelves")).sort((a,b)=>a.name.localeCompare(b.name))}}
  if(path==="/api/books/import"&&method==="POST"){
    const ids=[],dups=[],errors=[];
    for(const item of body.files||[]){
      try{const r=await importBookResult(item,!!body.fast);
        (r.duplicate?dups:ids).push(r.id)}
      catch(e){errors.push(e.message)}}
    return {imported:ids,duplicates:dups,errors}}
  if(path==="/api/search"){
    const needle=(query.get("q")||"").trim(),q=needle.toLowerCase(),notes=await all("notes");
    const books=(await all("books")).filter(b=>
      [b.title,b.author,b.file_name,b.genre,b.isbn,b.publisher,b.content_text].some(v=>String(v||"").toLowerCase().includes(q))||
      notes.some(n=>n.book_id===b.id&&((n.text||"").toLowerCase().includes(q)||(n.quote||"").toLowerCase().includes(q))));
    const out=[];
    for(const b of books){
      const d=await bookDict(b),text=String(b.content_text||""),idx=needle?text.toLowerCase().indexOf(q):-1;
      if(idx>=0){
        const start=Math.max(0,idx-90);
        d.snippet=(start?"…":"")+text.slice(start,idx+needle.length+110).replace(/\s+/g," ").trim()+"…";
        d.match_count=Math.min(999,text.toLowerCase().split(q).length-1);
      }else{d.snippet="";d.match_count=0}
      out.push(d)}
    return {books:out}}
  let sm=path.match(/^\/api\/books\/(\d+)\/summary(?:\/(job(?:\/(start|step|pause|resume|cancel))?|saved))?$/);
  if(sm&&(sm[2]||path.endsWith("/summary.pdf"))){
    const book=await getOne("books",+sm[1]);
    if(!book)throw new ApiError(404,"Book not found.");
    if(sm[3]==="start"&&method==="POST")
      return await summaryJobStart(book,body.mode,!!body.restart);
    if(sm[3]==="step"&&method==="POST")return await summaryJobStep(book,body.limit);
    if(["pause","resume","cancel"].includes(sm[3])&&method==="POST")
      return await summaryJobAction(book,sm[3]);
    if(sm[2]==="job"&&method==="GET"){
      const job=await jobLoad(summaryJobKey(book.id));
      return {job:job?await summaryJobPublic(book,job):null}}
    if(sm[2]==="saved"&&method==="GET"){
      const saved=await jobLoad(summarySavedKey(book.id));
      const withText=saved?{...saved,text:saved.long_summary||""}:null;
      return {summary:withText,saved:withText,
        summaries:withText?[withText]:[],exists:!!saved}}
  }
  let pm=path.match(/^\/api\/books\/(\d+)\/summary\.pdf$/);
  if(pm&&method==="GET"){
    const book=await getOne("books",+pm[1]);
    if(!book)throw new ApiError(404,"Book not found.");
    return await summaryPdfResponse(book,query.get("style")||"professional");
  }
  let m=path.match(/^\/api\/books\/(\d+)(?:\/(\w+))?$/);
  if(m){
    const bid=+m[1],action=m[2],book=await getOne("books",bid);
    if(!book)throw new ApiError(404,"Book not found.");
    if(!action&&method==="GET")return {book:await bookDict(book)};
    if(action==="file"||action==="download"){
      const f=await getOne("files",bid);if(!f)throw new ApiError(404,"Book file is missing.");
      const _sn=sniffAudio((f.bytes instanceof Uint8Array?f.bytes:new Uint8Array(f.bytes)).slice(0,262144));
      if(_sn&&AUDIO_EXTS.includes(book.format)&&_sn.ext!==book.format){book.format=_sn.ext;await put("books",book)}
      return new Response(f.bytes,{headers:{"Content-Type":(_sn&&_sn.mime)||mimeFor(book.format,f.mime),
        "Accept-Ranges":"bytes"}})}
    if(action==="cover"){
      const c=await getOne("covers",bid);if(!c)throw new ApiError(404,"No cover image.");
      return new Response(c.bytes,{headers:{"Content-Type":c.mime||"image/jpeg"}})}
    if(action==="content"){
      book.last_opened=nowIso();if(book.status==="want")book.status="reading";
      await put("books",book);return readContent(book)}
    if(action==="summary"&&method==="POST")return {summary:await bookSummary(book)};
    if(action==="ask"&&method==="POST")return await bookAsk(book,body);
    if(action==="ai"&&method==="POST")return await bookAiAction(book,body);
    if(action==="update"&&method==="POST"){
      for(const f of ["title","author","publisher","year","isbn","language","genre","description",
                      "status","favorite","rating","progress"])
        if(f in body)book[f]=body[f];
      if("position" in body)book.position=body.position;
      if("shelves" in body){const shelves=await all("shelves");
        book.shelf_ids=body.shelves.map(n=>(shelves.find(s=>s.name===n)||{}).id).filter(Boolean)}
      if(body.cover_from_book_id){
        const cv=await getOne("covers",+body.cover_from_book_id);
        if(cv){await put("covers",{id:bid,bytes:cv.bytes,mime:cv.mime});
          book.cover_name="cover";book.cover_source="library"}}
      else if(body.cover_data||body.cover_url){
        let raw,mime;
        if(body.cover_data){
          raw=b64ToBytes(String(body.cover_data).split(",").pop());
          mime=raw[0]===0x89?"image/png":raw[0]===0x52?"image/webp":"image/jpeg";
        }else{
          const got=await downloadCoverUrl(body.cover_url);raw=got.raw;mime=got.mime;
        }
        await put("covers",{id:bid,bytes:raw,mime});
        book.cover_name="cover";
        book.cover_source=["pdf-page","upload","online"].includes(body.cover_source)?body.cover_source:"upload"}
      else if(["failed","pdf-image-final"].includes(body.cover_source)){
        if(!book.cover_name||body.cover_source==="pdf-image-final")book.cover_source=body.cover_source}
      await put("books",book);return {book:await bookDict(book)}}
    if(action==="delete"&&method==="POST"){
      await del("books",bid);await del("files",bid);await del("covers",bid);
      for(const n of (await all("notes")).filter(n=>n.book_id===bid)){
        if(body&&body.keep_notes){n.book_id=null;await put("notes",n)}else await del("notes",n.id)}
      await logActivity(`Deleted “${book.title}” from library`);return {ok:true}}
    if(action==="notes"&&method==="GET"){
      const notes=(await all("notes")).filter(n=>n.book_id===bid)
        .sort((a,b)=>(a.page-b.page)||(a.chapter-b.chapter)||(a.id-b.id));
      return {notes}}
    if(action==="notes"&&method==="POST"){
      if(body.kind==="vocabulary"&&(body.quote||"").trim()){
        const old=(await all("notes")).find(n=>n.kind==="vocabulary"&&(n.quote||"").toLowerCase()===body.quote.trim().toLowerCase());
        if(old)return {id:old.id,already:true}}
      const id=await put("notes",{book_id:bid,kind:body.kind||"note",page:+body.page||0,
        chapter:+body.chapter||0,quote:body.quote||"",text:body.text||"",
        color:body.color||"yellow",created_at:nowIso()});
      return {id}}
    if(action==="export_notes"){
      const notes=(await all("notes")).filter(n=>n.book_id===bid).sort((a,b)=>a.id-b.id);
      const lines=[`# Notes — ${book.title}`,`Author: ${book.author}`,""];
      for(const n of notes){
        const loc=n.page?`page ${n.page}`:(n.chapter?`chapter ${n.chapter+1}`:"");
        lines.push(`## ${n.kind[0].toUpperCase()+n.kind.slice(1)} ${loc}`.trim());
        if(n.quote)lines.push(`> ${n.quote}`);
        if(n.text)lines.push(n.text);lines.push("")}
      return new Response(lines.join("\n"),{headers:{"Content-Type":"text/markdown; charset=utf-8"}})}}
  m=path.match(/^\/api\/notes\/(\d+)\/delete$/);
  if(m&&method==="POST"){await del("notes",+m[1]);return {ok:true}}
  if(path==="/api/metadata/search")return await metadataSearch(query.get("title")||"",query.get("author")||"",query.get("isbn")||"");
  if(path==="/api/organize/preview"&&method==="POST")
    return await organizePreview(body.id);
  if(path==="/api/organize/apply"&&method==="POST")
    return await organizeApply(body.id,body.plan);
  if(path==="/api/dictionary")return {entry:await dictionaryLookup(query.get("word")||"")};
  if(path==="/api/notes/vocabulary"&&method==="POST"){
    const quote=(body.quote||"").trim();
    if(!quote)throw new ApiError(400,"No word to save.");
    const old=(await all("notes")).find(n=>n.kind==="vocabulary"&&(n.quote||"").toLowerCase()===quote.toLowerCase());
    if(old)return {id:old.id,already:true};
    const id=await put("notes",{book_id:null,kind:"vocabulary",page:0,chapter:0,quote,
      text:body.text||"",color:"yellow",created_at:nowIso()});
    return {id}}
  if(path==="/api/notes/all"){
    const books=await all("books");
    const notes=(await all("notes")).sort((a,b)=>b.id-a.id)
      .map(n=>({...n,book_title:(books.find(b=>b.id===n.book_id)||{}).title||"Saved words"}));
    return {notes}}
  if(path==="/api/shelves"&&method==="POST"){
    const name=(body.name||"").trim();if(!name)throw new ApiError(400,"Shelf name is empty.");
    if(!(await all("shelves")).some(s=>s.name===name))
      await put("shelves",{name,color:body.color||"#7c5cff",created_at:nowIso()});
    return {shelves:(await all("shelves")).sort((a,b)=>a.name.localeCompare(b.name))}}
  m=path.match(/^\/api\/shelves\/(\d+)\/delete$/);
  if(m&&method==="POST"){await del("shelves",+m[1]);return {ok:true}}
  if(path==="/api/session"&&method==="POST"){
    await put("reading_sessions",{book_id:body.book_id,minutes:+body.minutes||0,
      pages:+body.pages||0,day:kabulToday(),created_at:nowIso()});
    return {dashboard:await dashboard()}}
  if(path==="/api/settings"&&method==="POST"){
    for(const k of ["app_name","auto_backup_enabled","daily_goal_minutes","daily_goal_pages",
                    "accent","update_auto_check","ai_provider","ai_model","ai_base_url"])
      if(k in body)await setSetting(k,body[k]);
    if(body.ai_remove_api_key||body.remove_ai_api_key)await setSetting("ai_api_key","");
    else if(String(body.ai_api_key||body.api_key||"").trim())
      await setSetting("ai_api_key",String(body.ai_api_key||body.api_key).trim());
    return {settings:await publicSettings()}}
  if(path==="/api/free-books/load"&&method==="POST")return await loadFreeBooks();
  if(path==="/api/demo/load"&&method==="POST")return {ids:await loadDemo()};
  if(path==="/api/demo/clear"&&method==="POST")return {removed:await clearDemo()};
  if(path==="/api/update/check"){
    /* Android updates come as a new APK from the same GitHub release page;
       never confuse the desktop .exe checker. Report honestly, no banner. */
    return {update_available:false,current_version:VERSION,latest_version:VERSION,
      last_checked:nowIso(),message:"Android version "+VERSION}}
  if(path==="/api/update/action")return {ok:true};
  if(path==="/api/transfer/export"){
    const raw=new TextEncoder().encode(JSON.stringify(await transferExport()));
    return new Response(raw,{headers:{"Content-Type":"application/json",
      "Content-Disposition":'attachment; filename="afghan-reader-transfer.json"'}})}
  if(path==="/api/transfer/import"&&method==="POST")
    return await transferImport(body.transfer||body);
  if(path==="/api/backup/list"){
    const s=await getSettings(),t=await backupTotals();
    const backups=t.backups.sort((a,b)=>b.id-a.id)
      .map(b=>({name:b.name,size:b.size,created_at:b.created_at,modified:b.created_at}));
    return {backups,total_size:t.total_size,warning:t.warning,
      auto_enabled:s.auto_backup_enabled==="1",auto_last:s.auto_backup_last_file||""}}
  if(path==="/api/backup/create"&&method==="POST"){
    const label=BACKUP_LABELS.includes(body.label)?body.label:"manual";
    const made=await makeBackupDetailed(label);
    const backups=(await all("backups")).sort((a,b)=>b.id-a.id)
      .map(b=>({name:b.name,size:b.size,created_at:b.created_at,modified:b.created_at}));
    return {name:made.name,reused:made.reused,warning:made.warning,
      total_size:made.total_size,backups}}
  if(path==="/api/backup/restore"&&method==="POST")
    return {ok:true,safety:await restoreBackup(body.name)};
  m=path.match(/^\/api\/backup\/download\/(.+)$/);
  if(m){const name=decodeURIComponent(m[1]);
    const b=(await all("backups")).find(x=>x.name===name);
    if(!b)throw new ApiError(404,"Backup not found.");
    return new Response(b.bytes,{headers:{"Content-Type":"application/json"}})}
  if(path==="/api/tools/pdf")
    throw new ApiError(400,"PDF Tools are on the computer version for now. On Android you can read, search, bookmark and take notes in every PDF.");
  throw new ApiError(404,"Not found.")}
const realFetch=window.fetch.bind(window);
window.fetch=async function(input,init){
  const url=typeof input==="string"?input:(input&&input.url)||"";
  const parsed=new URL(url,location.href);
  if(!parsed.pathname.startsWith("/api/"))return realFetch(input,init);
  const method=((init&&init.method)||(input&&input.method)||"GET").toUpperCase();
  const headers=new Headers((init&&init.headers)||(input&&input.headers)||{});
  let body={};
  if(init&&init.body){try{body=JSON.parse(init.body)}catch(e){body={}}}
  try{
    const out=await handleApi(parsed.pathname,method,body,headers,parsed.searchParams);
    return out instanceof Response?out:jsonResponse(out);
  }catch(e){
    return jsonResponse({error:e.message||"Something went wrong"},e.code||500)}};
/* Real covers: <img src="/api/books/ID/cover"> cannot use fetch, so swap in
   a blob URL from IndexedDB whenever such an image appears. */
const coverUrls=new Map();
async function fixCoverImg(img){
  const m=(img.getAttribute("src")||"").match(/^\/api\/books\/(\d+)\/cover/);
  const id=img.dataset.coverId?+img.dataset.coverId:(m?+m[1]:0);
  if(!id)return;
  if(!coverUrls.has(id)){
    const c=await getOne("covers",id).catch(()=>null);
    coverUrls.set(id,c?URL.createObjectURL(new Blob([c.bytes],{type:c.mime||"image/jpeg"})):"")}
  const u=coverUrls.get(id);if(u)img.src=u;else img.remove()}
new MutationObserver(muts=>{
  for(const mu of muts)for(const node of mu.addedNodes){
    if(node.nodeType!==1)continue;
    if(node.tagName==="IMG")fixCoverImg(node);
    if(node.querySelectorAll)node.querySelectorAll("img").forEach(fixCoverImg)}
}).observe(document.documentElement,{childList:true,subtree:true});
window.__afghanAndroid={version:VERSION,glossarySize:async()=>Object.keys(await glossary()).length};
})();
