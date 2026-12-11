import {seasonOf} from './search.mjs';

export function isOhli(url) {
  try{return ['https://v2.ohli365.org','https://ohli365.org'].includes(new URL(url).origin);}catch{return false;}
}
export function identifyOhliEpisode(context,url) {
  const u=new URL(url),anime=context?.anime,episode=context?.episode;
  const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  if(!isOhli(url)||u.username||u.password||!uuid(anime?.id)||anime.id!==u.searchParams.get('title')||!uuid(episode?.id)||typeof anime.title!=='string'||!anime.title.trim()||!(Number(episode.number)>0)||!Number.isFinite(Number(episode.number)))throw Error('OHLI365의 작품·화 정보를 확인하지 못했습니다. 재생 화면에서 다시 연결해 주세요.');
  const title=anime.title.trim().slice(0,200),aliases=[...new Set([title,...(Array.isArray(anime.searchTitles)?anime.searchTitles:[]),anime.originalTitle].filter(t=>typeof t==='string'&&t.trim()).map(t=>t.trim().slice(0,200)))];
  const explicit=aliases.filter(t=>/(?:season|시즌)\s*\d+|\d+\s*(?:기|期)|\b(?:II|III|IV|V|VI|VII|VIII|IX|X)\s*$/i.test(t)),seasons=[...new Set(explicit.map(seasonOf))];
  return {site:'ohli',key:`ohli:${anime.id}:${episode.id}`,titleId:anime.id,episodeId:episode.id,title,aliases,season:seasons.length===1?seasons[0]:null,seasonConfirmed:seasons.length===1,seasonConflict:seasons.length>1,episode:Number(episode.number)};
}

// MAIN 세계에서 실행하므로 모듈 변수나 import를 참조하지 않는다.
export function readOhliContext() {
  const u=new URL(location.href),titleId=u.searchParams.get('title');
  if(!['https://v2.ohli365.org','https://ohli365.org'].includes(u.origin)||!titleId)return null;
  const videos=Array.from(document.querySelectorAll('video')).filter(v=>v.isConnected);
  const files=Array.from(document.querySelectorAll('input[type="file"]')).filter(f=>f.isConnected&&/\.(?:smi|srt|vtt|ass)\b/i.test(f.accept||''));
  const anchors=[...videos,...files];if(!anchors.length)return null;
  const props=[],seen=new Set();
  for(const anchor of anchors){
    const key=Object.keys(anchor).find(k=>k.startsWith('__reactFiber$'));
    let fiber=key&&anchor[key];
    for(let n=0;fiber&&n<80;n++,fiber=fiber.return){if(seen.has(fiber))break;seen.add(fiber);if(fiber.memoizedProps&&typeof fiber.memoizedProps==='object')props.push(fiber.memoizedProps);}
  }
  let detail=props.find(p=>p.anime?.id===titleId&&Array.isArray(p.episodes));
  if(!detail){
    const chunks=Array.isArray(globalThis.__next_f)?globalThis.__next_f.filter(c=>c?.[0]===1&&typeof c[1]==='string').map(c=>c[1]):[];
    if(!chunks.length)for(const script of document.querySelectorAll('script:not([src])'))for(const m of (script.textContent||'').matchAll(/self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g)){try{chunks.push(JSON.parse(m[1]));}catch{}}
    const find=(value,depth=0)=>{if(!value||typeof value!=='object'||depth>20)return;if(value.anime?.id===titleId&&Array.isArray(value.episodes)){detail=value;return;}for(const child of Object.values(value)){if(detail)return;find(child,depth+1);}};
    for(const line of chunks.join('').split('\n')){const text=line.slice(line.indexOf(':')+1);if(!/^[\[{]/.test(text))continue;try{find(JSON.parse(text));}catch{}if(detail)break;}
  }
  if(!detail){const p=props.find(p=>p.anime?.id===titleId&&p.episode?.id&&p.episode?.number);if(p)detail={anime:p.anime,episodes:[p.episode]};}
  if(!detail)return null;
  const episodes=new Map(detail.episodes.filter(e=>e?.id&&Number(e.number)>0).map(e=>[e.id,e])),selected=new Set();
  for(const p of props){
    if(p.anime?.id&&p.anime.id!==titleId||p.animeId&&p.animeId!==titleId)continue;
    for(const value of Object.values(p)){const id=typeof value==='string'?value:value&&typeof value==='object'&&!Array.isArray(value)?value.id:null;if(episodes.has(id))selected.add(id);}
  }
  if(selected.size!==1)return null;
  return {anime:detail.anime,episode:episodes.get([...selected][0]),hasVideo:videos.length>0};
}
