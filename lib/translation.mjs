// 플레이어에 공개된 자막 목록만 읽는다. 페이지 스크립트는 실행하지 않는다.
export function englishTrack(text) {
  const candidates=[];
  for(const list of String(text).matchAll(/(?:\bsubtitles|"subtitles")\s*:\s*\[((?:"(?:[^"\\]|\\.)*"|[^"\]])*)\]/g)) {
    for(const object of list[1].matchAll(/\{((?:"(?:[^"\\]|\\.)*"|[^"{}])*)\}/g)) {
      const value=name=>{const m=object[1].match(new RegExp('(?:\\b'+name+'|"'+name+'")\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")'));try{return m?JSON.parse(m[1]):'';}catch{return '';}};
      const language=value('language'),format=value('format').toLowerCase();
      if(!/\b(?:english|eng|en)\b/i.test(language)||!/^(ass|srt|vtt)$/.test(format))continue;
      try {const url=new URL(value('url'));
        if(allowedTrackUrl(url))candidates.push({url:url.href,format,language});
      }catch{}
    }
  }
  const score=t=>(/full|dialog/i.test(t.language)?100:0)+(/signs|songs|forced/i.test(t.language)?-100:0)+(/dubtitle/i.test(t.language)?-20:0);
  return candidates.sort((a,b)=>score(b)-score(a))[0]||null;
}
function allowedTrackUrl(url){return url.protocol==='https:'&&!url.username&&!url.password&&(!url.port||url.port==='443')&&/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname)&&!/(?:^|\.)(?:localhost|local|internal)$/.test(url.hostname)&&url.pathname.startsWith('/subtitles/');}
export async function loadTrackSubtitle(text,fetcher=fetch) {
  const track=typeof text==='string'?englishTrack(text):text;
  if(!track)throw Error('플레이어의 영어 자막 정보를 읽지 못했습니다. 영어 자막을 켜고 다시 시도해 주세요.');
  let allowed=false;try{allowed=allowedTrackUrl(new URL(track.url));}catch{}
  if(!allowed)throw Error('자막 트랙은 있지만 아직 지원하지 않는 자막 서버입니다.');
  if(!['ass','srt','vtt'].includes(track.format))throw Error('자막 트랙은 있지만 지원하지 않는 파일 형식입니다.');
  const response=await fetcher(track.url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error(`플레이어 자막을 가져오지 못했습니다 (HTTP ${response.status}).`);
  if(Number(response.headers.get('content-length'))>4*1024*1024)throw Error('플레이어 자막은 4MB 이하만 지원합니다.');
  const bytes=new Uint8Array(await response.arrayBuffer());
  if(bytes.length>4*1024*1024)throw Error('플레이어 자막은 4MB 이하만 지원합니다.');
  return {text:new TextDecoder('utf-8').decode(bytes),format:track.format,lang:track.lang||'en'};
}
export const loadEnglishSubtitle=loadTrackSubtitle;
function timestamp(seconds) {
  const ms=Math.round(seconds*1000);
  return `${String(Math.floor(ms/3600000)).padStart(2,'0')}:${String(Math.floor(ms/60000)%60).padStart(2,'0')}:${String(Math.floor(ms/1000)%60).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;
}
export async function translateCues(cues,translator,{signal,onProgress=()=>{},onFallback=()=>{}}={}) {
  if(!cues.length)throw Error('번역할 원본 자막이 비어 있습니다.');
  const cache=new Map(),fallbacks=new Set(),blocks=[];
  for(const [index,cue]of cues.entries()) {
    signal?.throwIfAborted();
    const source=cue.text.trim();let translated=cache.get(source);
    if(translated===undefined){translated=String(await translator.translate(source)).trim();signal?.throwIfAborted();if(!translated){translated=source;fallbacks.add(source);}cache.set(source,translated);}
    if(fallbacks.has(source))onFallback(index+1,source);
    const escaped=translated.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\r/g,'').replace(/\n\s*\n/g,'\n');
    blocks.push(`${index+1}\n${timestamp(cue.start)} --> ${timestamp(cue.end)}\n${escaped}`);onProgress(index+1,cues.length);
  }
  return blocks.join('\n\n');
}
