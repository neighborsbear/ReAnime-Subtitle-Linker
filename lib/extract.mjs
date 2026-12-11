// 지금 보고 있는 탭(모든 사이트)의 영상 자막을 찾아 파일로 받는다.
// 언어 우선순위: 한국어 → 일본어 → 영어 → 그 밖.
import {decodeSubtitle,parseSubtitle} from './subtitles.mjs';

const SUBTITLE_FORMATS=['vtt','srt','ass','ssa','smi','sami'];

// ── 아래 세 함수는 탭 프레임 안에서 그대로 실행되므로 바깥 변수나 import를 쓰지 않는다. ──

// MAIN world: 플레이어 객체(Artplayer, JW Player)와 <track>, 영상의 텍스트 트랙, 네트워크 기록에서 자막을 모은다.
export async function probeSubtitleTracks() {
  const formats=['vtt','srt','ass','ssa','smi','sami'];
  const fmt=u=>(String(u).match(/\.(vtt|srt|ass|ssa|smi|sami)(?:$|[?#])/i)?.[1]||'').toLowerCase();
  const out=[],seen=new Set();
  const add=t=>{
    let url;try{url=new URL(t.url,location.href).href;}catch{return;}
    if(!/^https?:/.test(url)||seen.has(url))return;
    const format=String(t.format||'').toLowerCase()||fmt(url);
    if(!formats.includes(format)&&!fmt(url)&&!t.guess)return;
    seen.add(url);out.push({source:t.source,url,label:String(t.label||''),lang:String(t.lang||''),format:formats.includes(format)?format:fmt(url),default:!!t.default,...(t.guess?{guess:true}:{})});
  };
  try{
    for(const art of globalThis.Artplayer?.instances||[]){
      const sub=art.option?.subtitle;if(sub?.url)add({source:'플레이어',url:sub.url,label:sub.name,format:sub.type});
      for(const s of art.option?.settings||[])if(Array.isArray(s.selector))for(const t of s.selector)if(typeof t?.url==='string')add({source:'플레이어',url:t.url,label:t.name||t.html,format:t.format||t.type,default:t.default});
    }
  }catch{}
  try{
    const jw=globalThis.jwplayer;
    if(typeof jw==='function')for(let i=0;i<5;i++){const p=jw(i);if(!p?.getPlaylistItem)break;
      for(const t of p.getPlaylistItem()?.tracks||[])if(t?.file&&/captions|subtitles/i.test(t.kind||'captions'))add({source:'플레이어',url:t.file,label:t.label,lang:t.language});}
  }catch{}
  for(const el of document.querySelectorAll('track[src]'))if(!el.kind||/subtitles|captions/i.test(el.kind))add({source:'영상 트랙',url:el.src,label:el.label,lang:el.srclang,format:fmt(el.src)||'vtt'});
  // 주소 없이 내용만 들어 있는 텍스트 트랙(HLS 자막 등)은 큐를 직접 읽는다.
  document.querySelectorAll('video').forEach((video,vi)=>{
    [...video.textTracks].forEach((track,ti)=>{
      if(!/subtitles|captions/i.test(track.kind))return;
      if([...video.querySelectorAll('track[src]')].some(el=>el.track===track))return;
      out.push({source:'영상 트랙',cueTrack:`${vi}:${ti}`,label:track.label,lang:track.language,format:'vtt',default:track.mode==='showing'});
    });
  });
  // 플레이어가 이미 내려받은 자막 파일. 잘게 나뉜 HLS 자막 조각(…/123.vtt, seg-1.vtt)은 뺀다.
  try{
    for(const e of performance.getEntriesByType('resource')){
      const f=fmt(e.name);
      if(!f){
        // 확장자 없는 자막 API(…/sub, …/subtitles 등). 받은 뒤 내용으로 자막인지 확인한다.
        let last='';try{last=new URL(e.name).pathname.split('/').filter(Boolean).at(-1)||'';}catch{}
        if(/^(?:subs?|subtitles?|captions?|cc)$|subtitle|caption/i.test(last)&&!/\.(?:js|css|json|png|jpe?g|gif|svg|woff2?|m3u8|ts|mp4)$/i.test(last))add({source:'내려받은 파일',url:e.name,guess:true});
        continue;
      }
      if(f==='vtt'&&/(?:\/|seg[^/]*?|[-_])\d+\.vtt(?:$|[?#])/i.test(e.name))continue;
      add({source:'내려받은 파일',url:e.name,format:f});
    }
  }catch{}
  // 페이지 HTML·스크립트에 적힌 자막 주소(플레이어 설정 등). JSON의 "\/"도 풀어서 찾는다.
  try{
    const text=[document.documentElement.outerHTML,...[...document.scripts].map(s=>s.textContent)].join('\n').replace(/\\\//g,'/');
    for(const m of text.matchAll(/(?:https?:)?\/\/[^\s"'`<>()\\]+?\.(?:vtt|srt|ass|ssa|smi|sami)(?:\?[^\s"'`<>()\\]*)?(?=[\s"'`<>()\\]|$)/gi))add({source:'페이지 코드',url:m[0].startsWith('//')?location.protocol+m[0]:m[0]});
  }catch{}
  // HLS 스트림(m3u8) 안에 들어 있는 자막(#EXT-X-MEDIA TYPE=SUBTITLES).
  const hls=new Set();
  try{for(const e of performance.getEntriesByType('resource'))if(/\.m3u8(?:$|[?#])/i.test(e.name))hls.add(e.name);}catch{}
  for(const v of document.querySelectorAll('video'))if(/\.m3u8(?:$|[?#])/i.test(v.currentSrc||''))hls.add(v.currentSrc);
  const attr=(line,name)=>line.match(new RegExp(`(?:^|[,:])${name}=(?:"([^"]*)"|([^,]*))`))?.slice(1).find(x=>x!==undefined)||'';
  for(const master of [...hls].slice(0,6)){
    try{
      const r=await fetch(master,{signal:AbortSignal.timeout(10000)});if(!r.ok)continue;
      for(const line of (await r.text()).split(/\r?\n/)){
        if(!/^#EXT-X-MEDIA:/.test(line)||attr(line,'TYPE')!=='SUBTITLES')continue;
        const uri=attr(line,'URI');if(!uri)continue;
        const url=new URL(uri,master).href;if(seen.has(url))continue;seen.add(url);
        out.push({source:'HLS 스트림',url,hls:true,label:attr(line,'NAME'),lang:attr(line,'LANGUAGE'),format:'vtt',default:attr(line,'DEFAULT')==='YES'});
      }
    }catch{}
  }
  return {page:location.href,title:document.title,videos:document.querySelectorAll('video').length,tracks:out};
}

// ISOLATED world: HLS 자막 재생목록의 조각(WebVTT)을 모두 받아 한 파일로 합친다.
export async function fetchHlsSubtitle(playlist) {
  const r=await fetch(playlist,{signal:AbortSignal.timeout(15000)});
  if(!r.ok)return {error:`HLS 자막 목록을 받지 못했습니다 (HTTP ${r.status}).`};
  const segments=(await r.text()).split(/\r?\n/).map(l=>l.trim()).filter(l=>l&&!l.startsWith('#')).map(u=>new URL(u,playlist).href);
  if(!segments.length)return {error:'HLS 자막 목록이 비어 있습니다.'};
  if(segments.length>3000)return {error:'HLS 자막 조각이 너무 많습니다.'};
  const blocks=[],seen=new Set();
  for(let i=0;i<segments.length;i+=6){
    const texts=await Promise.all(segments.slice(i,i+6).map(async u=>{const s=await fetch(u,{signal:AbortSignal.timeout(15000)});if(!s.ok)throw Error(`HLS 자막 조각을 받지 못했습니다 (HTTP ${s.status}).`);return s.text();})).catch(e=>e);
    if(texts instanceof Error)return {error:texts.message};
    for(const text of texts)for(const block of text.replace(/\r/g,'').split(/\n\s*\n/)){
      const b=block.trim();if(!b.includes('-->')||seen.has(b))continue;seen.add(b);
      blocks.push(b.split('\n').filter(l=>!/^(?:WEBVTT|X-TIMESTAMP-MAP)/.test(l)).join('\n'));
    }
  }
  if(!blocks.length)return {error:'HLS 자막에 대사가 없습니다.'};
  return {text:`WEBVTT\n\n${blocks.join('\n\n')}\n`};
}

// MAIN world: 자막을 못 찾을 때 원인을 보기 위한 프레임 정보. 주소의 검색어 부분은 뺀다.
export function diagnoseFrame() {
  const short=u=>{if(/^blob:/.test(u))return 'blob: (스트리밍 재생)';try{const x=new URL(u,location.href);return x.origin+x.pathname;}catch{return String(u).slice(0,120);}};
  const players=['Artplayer','jwplayer','videojs','Plyr','Hls','DPlayer','Clappr','shaka','flowplayer','MediaElementPlayer','YT','dashjs'].filter(n=>globalThis[n]!==undefined);
  let resources=[];try{resources=performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/\.(m3u8|mpd|vtt|srt|ass|ssa|smi|json|xml|ttml)(?:$|[?#])|sub|caption/i.test(n)).map(short);}catch{}
  return {
    frame:short(location.href),players,
    videos:[...document.querySelectorAll('video')].map(v=>({src:short(v.currentSrc||v.src||''),tracks:[...v.textTracks].map(t=>`${t.kind}/${t.language||'-'}/${t.label||'-'}/${t.mode}/${t.cues?.length??'?'}`),trackTags:v.querySelectorAll('track').length})),
    iframes:[...document.querySelectorAll('iframe')].map(f=>short(f.src||'about:blank')),
    resources:[...new Set(resources)].slice(0,40)
  };
}

// ISOLATED world: 그 프레임의 출처로 자막 파일을 받는다(자막 서버가 플레이어 사이트에서 온 요청만 받는 경우가 있다).
export async function fetchSubtitleBytes(url) {
  let r;
  try{r=await fetch(url,{signal:AbortSignal.timeout(20000)});}
  catch(e){return {error:`자막 서버에 연결하지 못했습니다 (${e.name==='TimeoutError'?'시간 초과':e.message}). 다른 사이트 요청이 막혔을 수 있습니다.`,meta:{failed:e.message}};}
  const meta={status:r.status,type:r.headers.get('content-type')||''};
  if(!r.ok)return {error:`자막 파일을 받지 못했습니다 (HTTP ${r.status}).`,meta};
  const bytes=new Uint8Array(await r.arrayBuffer());meta.size=bytes.length;
  if(bytes.length>10*1024*1024)return {error:'자막 파일이 10MB를 넘습니다.',meta};
  let binary='';for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
  return {base64:btoa(binary),meta};
}

// MAIN world: 텍스트 트랙의 큐를 WebVTT로 만든다. 꺼진 트랙은 잠시 숨김으로 켜서 큐를 불러온다.
export async function readCueTrack(key) {
  const [vi,ti]=String(key).split(':').map(Number);
  const track=document.querySelectorAll('video')[vi]?.textTracks?.[ti];
  if(!track)return {error:'영상의 자막 트랙이 사라졌습니다. 다시 찾아 주세요.'};
  const mode=track.mode;if(mode==='disabled')track.mode='hidden';
  for(let i=0;i<20&&!track.cues?.length;i++)await new Promise(r=>setTimeout(r,100));
  const time=s=>{const ms=Math.round(s*1000);return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;};
  const cues=[...track.cues||[]].map(c=>`${time(c.startTime)} --> ${time(c.endTime)}\n${String(c.text??'').trim()}`);
  if(mode==='disabled')track.mode=mode;
  if(!cues.length)return {error:'이 트랙에는 아직 불러온 대사가 없습니다. 영상을 조금 재생한 뒤 다시 시도해 주세요.'};
  return {text:`WEBVTT\n\n${cues.join('\n\n')}\n`,partial:true};
}

// ── 팝업 쪽 도우미 ──

const patterns={
  ko:/korean|한국어|한글|\bko(?:r|-kr)?\b/i,
  ja:/japanese|日本語|\bja(?:p|pn|-jp)?\b|\bjpn\b/i,
  en:/english|\beng?(?:-us|-gb)?\b/i
};
export const LANGUAGE_NAMES={ko:'한국어',ja:'일본어',en:'영어','':'기타'};
// 언어 코드 → 표시 이름 → 파일 이름(eng_3.ass 등) 순서로 판단한다. 여러 언어명이 섞이면 앞쪽에 나온 것을 쓴다.
export function languageOf(track) {
  const code=String(track.lang||'').toLowerCase();
  if(/^(ko|kor)\b/.test(code))return 'ko';if(/^(ja|jpn)\b/.test(code))return 'ja';if(/^(en|eng)\b/.test(code))return 'en';
  let file=String(track.url||'').split(/[?#]/)[0].split('/').at(-1)||'';try{file=decodeURIComponent(file);}catch{}
  for(const text of [track.label,file.replace(/[_.]/g,' ')]){
    let found='',at=Infinity;
    for(const [lang,re]of Object.entries(patterns)){const m=String(text||'').match(re);if(m&&m.index<at){found=lang;at=m.index;}}
    if(found)return found;
  }
  return '';
}
const rank={ko:0,ja:1,en:2,'':3};
export function trackScore(track) {
  const text=`${track.label} ${track.url||''}`;
  return (/full|dialog/i.test(text)?100:0)+(/signs|songs|forced/i.test(text)?-100:0)+(/\bcc\b|sdh/i.test(text)?-10:0)+(track.cueTrack?-5:0)+(track.default?1:0);
}
// 한국어 → 일본어 → 영어 → 기타, 같은 언어 안에서는 대사 전체 자막을 앞에 둔다.
export function sortTracks(tracks) {
  return tracks.map(t=>({...t,language:languageOf(t)})).sort((a,b)=>rank[a.language]-rank[b.language]||trackScore(b)-trackScore(a));
}
export function formatOfText(text,fallback='') {
  if(/<sync\b/i.test(text))return 'smi';
  if(/^\s*\[(?:Script Info|Events|V4\+? Styles)\]/im.test(text))return 'ass';
  if(/^﻿?WEBVTT/.test(text))return 'vtt';
  if(/-->/.test(text))return 'srt';
  return SUBTITLE_FORMATS.includes(fallback)?fallback.replace(/^ssa$/,'ass').replace(/^sami$/,'smi'):'srt';
}
// 받은 글이 자막인지 확인한다(확장자 없는 주소는 내용으로 판단).
export const looksLikeSubtitle=text=>/-->|^\s*\[(?:Script Info|Events)\]|^Dialogue:|<sync\b/im.test(text);
// 언어를 모르는 자막은 대사 글자로 짐작한다.
export function guessLanguage(text) {
  const body=String(text).replace(/^(?:Style|Format):.*$/gim,'').replace(/\{[^}]*\}|<[^>]+>/g,'');
  const count=re=>(body.match(re)||[]).length;
  const ko=count(/[가-힣]/g),ja=count(/[ぁ-んァ-ヶ]/g),en=count(/[A-Za-z]/g);
  if(ko>=20&&ko>=ja)return 'ko';if(ja>=20)return 'ja';if(en>=200&&ko+ja<20)return 'en';return '';
}
export function bytesFromBase64(base64){const s=atob(base64),bytes=new Uint8Array(s.length);for(let i=0;i<s.length;i++)bytes[i]=s.charCodeAt(i);return bytes;}
export function textFromBytes(bytes){return decodeSubtitle(bytes);}
const stamp=s=>{const ms=Math.round(s*1000);return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;};
// AI 번역기에 넣기 쉬운 SRT로 바꾼다. 스타일·위치 정보는 빠진다.
export function toSrt(text,format) {
  const cues=parseSubtitle(text,format).filter(c=>c.text.trim());
  if(!cues.length)throw Error('변환할 대사가 없습니다.');
  return cues.map((c,i)=>`${i+1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text.replace(/\r/g,'').replace(/\n\s*\n/g,'\n').trim()}`).join('\n\n')+'\n';
}
export function fileName(title,track,ext) {
  const base=String(title||'자막').replace(/\s*[|·-]\s*Re:ANIME\s*$/i,'').replace(/^Watch\s+/i,'').replace(/\s+Online Free\s*$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,120)||'자막';
  return `${base}.${track.language||'xx'}.${ext}`;
}
