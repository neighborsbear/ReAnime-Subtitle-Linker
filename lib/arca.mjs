import {entities} from './subtitles.mjs';
// 아카라이브 자막 글 형식
//   제목: 80자 안에서 작품명을 줄이고 끝에 " Episode N" (검색 후보를 줄이는 용도)
//   본문 첫 줄: "#ReAnime-자막연동기 <작품명 전체> | Episode N" (실제 판정 기준)
//   본문 끝 줄: "#ReAnime-자막연동기 끝"
//   이름 변경 전에 올라간 "#씨몽키" 글도 읽는다(머리 줄과 같은 표시의 끝 줄을 찾는다).
// 자막 채널. gamedata가 datark로 옮겨질 수 있어 둘 다 찾는다(앞쪽부터 검색).
export const ARCA_BOARDS=['https://arca.live/b/gamedata','https://arca.live/b/datark'];
export const ARCA_BOARD=ARCA_BOARDS[0];
export const boardName=board=>new URL(board).pathname.split('/').at(-1);
export const ARCA_CATEGORY='subtitle';
export const TITLE_LIMIT=80;
export const MARK='#ReAnime-자막연동기',END_MARK=`${MARK} 끝`;
export const LEGACY_MARKS=['#씨몽키'];
const READ_MARKS=[MARK,...LEGACY_MARKS];
const chars=s=>[...String(s)];
export function arcaTitle(anime,episode,limit=TITLE_LIMIT) {
  const name=String(anime).trim().replace(/\s+/g,' '),suffix=` Episode ${episode}`,full=name+suffix;
  if(chars(full).length<=limit)return full;
  const room=limit-chars(suffix).length-1;
  return chars(name).slice(0,Math.max(1,room)).join('').trimEnd()+'…'+suffix;
}
export const headerLine=(anime,episode)=>`${MARK} ${String(anime).trim().replace(/\s+/g,' ')} | Episode ${episode}`;
export function arcaBody(anime,episode,text){return `${headerLine(anime,episode)}\n\n${String(text).replace(/\s+$/,'')}\n\n${END_MARK}\n`;}
export function parseHeader(line) {
  const l=String(line).trim();
  for(const mark of READ_MARKS){
    if(!l.startsWith(mark))continue;
    const m=l.slice(mark.length).match(/^\s+(.+?)\s*\|\s*Episode\s*(\d+(?:\.\d+)?)\s*$/i);
    if(m)return {title:m[1],episode:Number(m[2]),mark};
  }
  return null;
}
export const sameTitle=(a,b)=>{const n=s=>String(s).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();return !!n(a)&&n(a)===n(b);};
// 검색어: 라틴 제목은 앞 3단어, 그 밖에는 앞 10글자. 잘린 제목과 본문 어디에나 들어 있다.
export function searchKeyword(title) {
  const t=String(title).normalize('NFKC').trim();
  if(/^[\x00-\x7f]+$/.test(t))return t.split(/\s+/).slice(0,3).join(' ').replace(/[,:;!?]+$/,'');
  return chars(t).slice(0,10).join('').trim();
}
// target: title_content(제목+본문, 기본) 또는 title(제목만). 제목 검색은 여러 단어를 모두 포함한 글만 찾는다.
export function arcaSearchUrl(keyword,page=1,board=ARCA_BOARD,category=ARCA_CATEGORY,target='title_content') {
  const u=new URL(board);u.searchParams.set('category',category);u.searchParams.set('target',target);u.searchParams.set('keyword',keyword);if(page>1)u.searchParams.set('p',String(page));return u.href;
}
// 자막 채널의 개별 글 주소(/b/채널/글번호)인지 확인한다. board를 주지 않으면 모든 자막 채널을 본다.
export function isArcaPost(url,board=ARCA_BOARDS) {
  try{const u=new URL(url);return [board].flat().some(x=>{const b=new URL(x);return u.origin===b.origin&&new RegExp(`^${b.pathname}/\\d+/?$`).test(u.pathname);});}catch{return false;}
}
export const isArcaBoardPage=url=>{try{const u=new URL(url);return ARCA_BOARDS.some(x=>{const b=new URL(x);return u.origin===b.origin&&u.pathname.replace(/\/$/,'')===b.pathname;});}catch{return false;}};
const plain=html=>entities(html.replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
// 검색 목록에서 글 주소와 제목 글자를 모은다. 공지 행도 섞일 수 있으나 본문 첫 줄 확인에서 걸러진다.
export function parseArcaList(html,base=ARCA_BOARD) {
  const posts=new Map();
  for(const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){
    const href=m[1].match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];if(!href)continue;
    let u;try{u=new URL(entities(href),base);}catch{continue;}
    // 채널이 옮겨져 다른 자막 채널로 넘어가도 글을 알아보도록 모든 자막 채널의 글 주소를 받는다.
    if(!isArcaPost(u.href))continue;u.search='';u.hash='';
    const text=plain(m[2]);if(!posts.has(u.href)||text.length>posts.get(u.href).length)posts.set(u.href,text);
  }
  return [...posts].map(([url,text])=>({url,text,episode:Number(text.match(/Episode\s*(\d+(?:\.\d+)?)/i)?.[1])||null}));
}
// HTML 본문을 줄 단위 글로 되돌린다. 빈 문단(<p><br></p>)은 빈 줄 하나로 본다.
export function htmlToLines(html) {
  return entities(String(html)
    .replace(/<(script|style|template|noscript)\b[\s\S]*?<\/\1>/gi,'').replace(/<!--[\s\S]*?-->/g,'')
    .replace(/<p\b[^>]*>\s*(?:<br\b[^>]*>\s*)?<\/p>/gi,'\n')
    .replace(/<br\b[^>]*>/gi,'\n').replace(/<\/(?:p|div|li|h[1-6]|pre|tr|blockquote)>/gi,'\n')
    .replace(/<[^>]+>/g,'')).replace(/ /g,' ').split(/\r?\n/).map(l=>l.replace(/\s+$/,''));
}
// 빈 줄이 사라진 SRT/VTT라도 "번호 + 시간" 앞에 빈 줄을 다시 넣어 블록을 나눈다.
export function repairBlocks(text) {
  const time=/^\s*(?:\d+:)?\d{1,2}:\d{2}[.,]\d+\s*-->/;
  const lines=text.split('\n'),out=[];
  for(let i=0;i<lines.length;i++){
    const l=lines[i],startsCue=time.test(l)||/^\s*\d+\s*$/.test(l)&&time.test(lines[i+1]||'');
    if(startsCue&&out.length&&out.at(-1).trim()!==''&&!/^\s*\d+\s*$/.test(out.at(-1)))out.push('');
    out.push(l);
  }
  return out.join('\n');
}
export function formatOfText(text) {
  if(/<sync\b/i.test(text))return 'smi';
  if(/^\[Events\]/im.test(text))return 'ass';
  if(/^WEBVTT/i.test(text))return 'vtt';
  return 'srt';
}
// 글 페이지에서 머리 줄과 끝 줄 사이의 자막을 꺼낸다.
export function extractArcaSubtitle(html) {
  const lines=htmlToLines(html);
  const start=lines.findIndex(l=>parseHeader(l));
  if(start<0)return null;
  const header=parseHeader(lines[start]),endMark=`${header.mark} 끝`;
  let end=lines.findIndex((l,i)=>i>start&&l.trim()===endMark);
  if(end<0)return {header,error:`글 끝 표시(${endMark})가 없습니다. 글이 잘렸을 수 있습니다.`};
  let text=lines.slice(start+1,end).join('\n').replace(/^\s*\n/,'').replace(/\s+$/,'')+'\n';
  const format=formatOfText(text);if(format==='srt'||format==='vtt')text=repairBlocks(text);
  return {header,text,format};
}
export function blockedPage(html) {return /cf-chl|challenge-platform|Just a moment\.\.\.|cf-turnstile/i.test(html);}
// 탭으로 읽을 때 아카라이브 페이지에서 실행한다(바깥 변수 없음).
export function readArcaDocument(){return {url:location.href,ready:document.readyState==='complete',html:document.documentElement.outerHTML};}

// 검색 → 화 번호로 후보 축소 → 글을 열어 머리 줄로 작품·화를 확정한다.
export async function findArcaSubtitles(episode,readHtml,{maxPages=5,maxPosts=8}={}) {
  const titles=[episode.title,...episode.aliases||[]].filter(t=>typeof t==='string'&&t.trim());
  const wanted=Number(episode.episode),issues=[],candidates=[],seen=new Set();
  const keywords=[...new Set(titles.map(searchKeyword).filter(k=>chars(k).length>=2))].slice(0,2);
  const source={creator:'아카라이브',title:episode.title,url:keywords[0]?arcaSearchUrl(keywords[0]):ARCA_BOARD,kind:'arca',requestedEpisode:wanted,reason:''};
  if(!keywords.length){source.reason='검색할 작품명이 없습니다.';return {candidates,issues,source};}
  const failed=[];
  for(const board of ARCA_BOARDS){
  let opened=0;
  try{
  // 글을 열어 본문 첫 줄로 작품·화를 확인한다. 같은 화 번호라도 다른 시즌·작품이면 건너뛴다.
  const check=async row=>{
    if(seen.has(row.url))return;seen.add(row.url);
    if(opened>=maxPosts){if(!issues.includes('아카라이브 후보 글이 많아 일부만 확인했습니다.'))issues.push('아카라이브 후보 글이 많아 일부만 확인했습니다.');return;}
    opened++;
    let found;try{found=extractArcaSubtitle(await readHtml(row.url));}catch(e){issues.push(`아카라이브 글 확인 실패: ${e.message}`);return;}
    if(!found||found.header.episode!==wanted||!titles.some(t=>sameTitle(t,found.header.title)))return;
    if(found.error){issues.push(`${row.url}: ${found.error}`);return;}
    candidates.push({id:row.url,provider:'arca',subject:found.header.title,title:`${found.header.title} Episode ${found.header.episode}`,pageTitle:row.text,season:episode.season,episode:wanted,creator:`아카라이브 · ${boardName(row.url.replace(/\/\d+\/?$/,''))}`,sourceUrl:row.url,downloadUrl:row.url,format:found.format,match:'exact',requireEpisode:false});
  };
  // 먼저 "작품명 앞 단어 + Episode N" 제목 검색으로 그 화 글만 좁혀 찾고, 없으면 작품명으로 넓게 찾는다.
  const searches=[...keywords.map(k=>({keyword:`${k} Episode ${wanted}`,target:'title'})),...keywords.map(k=>({keyword:k,target:'title_content'}))];
  for(const {keyword,target} of searches){
    // 잘린 제목은 시즌끼리 똑같아 보이므로, 같은 화 번호 글이 다른 작품이면 다음 페이지를 계속 본다.
    const listed=new Set(),unnumbered=[];
    for(let page=1;page<=maxPages&&!candidates.length;page++){
      const rows=parseArcaList(await readHtml(arcaSearchUrl(keyword,page,board,ARCA_CATEGORY,target)),board).filter(r=>!listed.has(r.url)&&!/^공지\s/.test(r.text));
      if(!rows.length)break;rows.forEach(r=>listed.add(r.url));
      for(const row of rows.filter(r=>r.episode===wanted)){await check(row);if(candidates.length)break;}
      unnumbered.push(...rows.filter(r=>r.episode===null));
    }
    // 제목에서 화 번호를 못 읽은 글은 마지막에 연다.
    for(const row of unnumbered){if(candidates.length)break;await check(row);}
    if(candidates.length)break;
  }
  }catch(e){failed.push(`${boardName(board)}: ${e.message}`);}
  if(candidates.length)break;
  }
  // 모든 채널 검색이 실패했을 때만 오류로 본다(아직 없는 채널은 건너뛴다).
  if(!candidates.length&&failed.length===ARCA_BOARDS.length)throw Error(failed.join(' / '));
  // 아직 만들어지지 않은 채널(404)은 안내하지 않는다.
  issues.push(...failed.filter(f=>!/HTTP 404/.test(f)).map(f=>`아카라이브 ${f}`));
  source.reason=candidates.length?`자막 글 ${candidates.length}개`:`「${episode.title}」 Episode ${wanted} 글을 찾지 못했습니다.`;
  return {candidates,issues,source};
}
