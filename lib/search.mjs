import {entities} from './subtitles.mjs';
import {extractSubtitle,filenameEpisode,isSpecial,isArchive,withoutMixedSpecials} from './zip.mjs';
import {naverPostUrl,loadNaverPost,findNaverPosts} from './naver.mjs';
import {koreanTitles,publicSearchUrl,parsePublicResults} from './discovery.mjs';
import {findArcaSubtitles,extractArcaSubtitle,blockedPage,isArcaPost,sameTitle} from './arca.mjs';
export function allowedUrl(value) {
  try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&(!u.port||u.port==='443')&&(['reanime.cz','arca.live','api.anissia.net','graphql.anilist.co','drive.google.com','drive.usercontent.google.com','blog.kakaocdn.net','blog.naver.com','m.blog.naver.com','download.blog.naver.com','blogfiles.pstatic.net','www.wikidata.org','www.google.com'].includes(u.hostname)||/^[a-z0-9-]+\.(?:blogspot|tistory)\.com$/.test(u.hostname));}catch{return false;}
}
async function request(url,fetcher=fetch,options={}) {
  if(!allowedUrl(url))throw Error('지원하지 않는 다운로드 출처입니다. 원문에서 파일을 받아 직접 열어주세요.');
  const r=await fetcher(url,{...options,signal:AbortSignal.timeout(15000),credentials:'omit',referrerPolicy:'no-referrer'});
  if(!r.ok)throw Error(`출처 연결 실패 (HTTP ${r.status}).`);
  return r;
}
async function json(url,fetcher,options){const r=await request(url,fetcher,options);const j=await r.json();if(j.code&&j.code!=='ok')throw Error('자막 목록 조회에 실패했습니다.');return j;}
function romanSeason(title) {
  const match=title.match(/(?:^|\s|(?<=[가-힣ぁ-んァ-ヶ一-龯]))(VIII|VII|III|VI|IV|IX|II|V|X)(?=\s*(?:$|[:~～〜]|[-–—]\s|Part\b|Cour\b))/);
  return match&&!/(?:\bPart|\bCour|쿨)\s*$/i.test(title.slice(0,match.index))?match:null;
}
function ordinalSeason(title) {
  const match=title.match(/(?:^|\s)(\d+)(?:st|nd|rd|th)\s*$/i);
  return match&&!/(?:\bPart|\bCour|쿨)\s*$/i.test(title.slice(0,match.index))?match:null;
}
function explicitSeason(title) {
  const t=String(title).normalize('NFKC');
  const m=t.match(/(?:season\s*|시즌\s*|제?\s*)(\d+)\s*(?:기|期)|(?:season|시즌)\s*(\d+)|(\d+)(?:st|nd|rd|th)\s+season/i);
  const roman=romanSeason(t)?.[1],ordinal=ordinalSeason(t)?.[1];
  return m?Number(m[1]||m[2]||m[3]):roman?({II:2,III:3,IV:4,V:5,VI:6,VII:7,VIII:8,IX:9,X:10}[roman]):ordinal?Number(ordinal):/\b(?:Part|Cour)\s*\d+\s*$/i.test(t)?null:Number(t.match(/[^\d]([2-9])\s*$/)?.[1])||null;
}
export function seasonOf(title) {return explicitSeason(title)||1;}
function seasonlessTitle(title) {
  let t=String(title).normalize('NFKC');const roman=romanSeason(t);if(roman)t=t.slice(0,roman.index).replace(/(?:season|시즌)\s*$/i,'')+t.slice(roman.index+roman[0].length);
  const ordinal=ordinalSeason(t);if(ordinal)t=t.slice(0,ordinal.index);
  t=t.replace(/(?:season|시즌)\s*\d+(?:\s*(?:기|期))?|(?:[제第]\s*)?\d+\s*(?:기|期)|\d+(?:st|nd|rd|th)\s+season/gi,'');
  if(!/\b(?:Part|Cour)\s*\d+\s*$/i.test(t))t=t.replace(/([^\d])[2-9]\s*$/,'$1');
  return t.replace(/\s+/g,' ').trim();
}
export function baseTitle(title) {
  return seasonlessTitle(title).replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
}
export function matchAnime(episode,item) {
  const wanted=episode.season||seasonOf(episode.title),got=seasonOf(item.subject);
  const declared=new Set([episode.title,...episode.aliases||[]].map(explicitSeason).filter(Boolean));
  const conflict=declared.size>1||(declared.size===1&&!declared.has(wanted))||episode.seasonConflict;
  const normalized=t=>String(t).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  if([episode.title,...episode.aliases||[]].some(t=>[item.subject,item.originalSubject].filter(Boolean).some(s=>normalized(t)===normalized(s)&&(wanted<=1||explicitSeason(s)===wanted||/(?:\s|[ぁ-んァ-ヶ一-龯])[A-Z]$/.test(s)))))return conflict?'review':'exact';
  if(wanted!==got&&!conflict)return 'none';
  const a=[episode.title,...episode.aliases||[]].map(baseTitle).filter(Boolean),b=[item.subject,item.originalSubject].filter(Boolean).map(baseTitle);
  if(a.some(x=>b.includes(x)))return conflict?'review':'exact';
  return a.some(x=>x.length>=3&&b.some(y=>y.length>=3&&(y.includes(x)||x.includes(y))))?'review':'none';
}
export function titleQueries(subject,aliases=[]) {
  const titles=[subject,...aliases.filter(t=>typeof t==='string'&&/[가-힣]/.test(t))];
  const short=t=>{
    const m=t.match(/^(.*?)\s+[~～〜][^~～〜]+[~～〜]\s*$/)||t.match(/^(.*?)\s+(?:[-–—]|:)\s+.+$/);
    if(!m||baseTitle(m[1]).length<3)return [];
    const removed=t.slice(m[1].length).normalize('NFKC').replace(/[~～〜]/g,' ').trim();
    if(explicitSeason(removed)||/\b(?:[A-Z]|[IVX]{2,4})\b/.test(removed)||/\b(?:OVA|OAD|SP|Part|Cour)\b|극장판|특별편/i.test(removed))return [];
    return [m[1].trim()];
  };
  return [...new Set([subject,...short(subject),...titles.slice(1),...titles.slice(1).flatMap(short)])].slice(0,3);
}
function withoutKnownTitleNotes(title,subject,aliases) {
  const normalize=s=>String(s).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  const known=[...new Set([subject,...aliases].map(normalize))].filter(t=>t.length>=3).sort((a,b)=>b.length-a.length);
  // 확인된 작품명들(+연도)로만 구성된 괄호를 부가 표기로 처리한다.
  // 시즌, Part, OVA, 알 수 없는 부제는 남겨서 다른 작품을 합치지 않는다.
  return title.normalize('NFKC').replace(/\(([^()]*)\)/g,(whole,note)=>{
    if(explicitSeason(note)||isSpecial(note))return whole;
    let rest=normalize(note),matched=false;
    for(const name of known)if(rest.includes(name)){rest=rest.split(name).join('');matched=true;}
    return matched&&(!rest||/^(?:19|20)\d{2}$/.test(rest))?' ':whole;
  }).replace(/\s+/g,' ').trim();
}
function matchTitle(title,subject,aliases=[]) {
  title=withoutKnownTitleNotes(title,subject,aliases);
  title=title.replace(/\s+(\d+\s*기(?:\s*\/\s*\d+\s*기)+)\s*$/, (suffix,group)=>group.match(/\d+/g).map(Number).includes(seasonOf(subject))?` ${seasonOf(subject)}기`:suffix);
  if(!isSpecial(subject)&&isSpecial(title))return 'none';
  if(baseTitle(title)===baseTitle(subject)&&seasonOf(title)===seasonOf(subject))return 'exact';
  return titleQueries(subject,aliases).slice(1).some(t=>baseTitle(title)===baseTitle(t)&&seasonOf(title)===seasonOf(t))?'review':'none';
}
export function matchPost(post,subject,episode,aliases=[]) {
  const ep=post.match(/(\d+(?:\.\d+)?)\s*(?:화|話|회)(?:\D|$)/);
  const range=post.match(/(\d+)\s*[~～〜\-–]\s*(\d+)\s*(?:화|話|회|(?:완결\s*|전체\s*)?자막)/);
  // "9, 10화"처럼 여러 화를 나열한 제목은 그 안에 있으면 확인 후보로 본다.
  const list=post.match(/(\d+(?:\s*[,，&]\s*\d+)+)\s*(?:화|話|회)/);
  if(list&&!range){const listed=matchTitle(post.slice(0,list.index).replace(/^\s*\[자막\]\s*/,'').replace(/\s*(?:자막|제)\s*$/,''),subject,aliases);return listed!=='none'&&list[1].split(/[,，&]/).map(Number).includes(episode)?'review':'none';}
  if(!ep&&!range)return 'none';
  const title=post.slice(0,range?range.index:ep.index).replace(/^\s*\[자막\]\s*/,'').replace(/\s*(?:자막|제)\s*$/,'');
  const match=matchTitle(title,subject,aliases);if(match==='none')return 'none';
  if(range)return episode>=+range[1]&&episode<=+range[2]?'review':'none';
  return +ep[1]===episode?match:'none';
}
// 초기 1회 목록을 캐시하면 일본어 검색 색인 차이에도 원제 전체를 직접 대조할 수 있다.
export async function loadCatalog(fetcher=fetch,onProgress=()=>{}) {
  const first=await json('https://api.anissia.net/anime/list/0',fetcher),pages=first.data?.totalPages;
  if(!Number.isInteger(pages)||pages<1||pages>200)throw Error('작품 목록 범위가 변경되었습니다. 목록을 확인할 수 없습니다.');
  const items=[...first.data.content];let done=1;onProgress(done,pages);
  for(let start=1;start<pages;start+=3){const batch=await Promise.all(Array.from({length:Math.min(3,pages-start)},(_,i)=>json(`https://api.anissia.net/anime/list/${start+i}`,fetcher)));for(const b of batch)items.push(...b.data.content);done+=batch.length;onProgress(done,pages);}
  return [...new Map(items.map(i=>[i.animeNo,{animeNo:i.animeNo,subject:i.subject,originalSubject:i.originalSubject}])).values()];
}
export async function identifyEpisode(slug,number,fetcher=fetch) {
  if(!/^[a-z0-9-]+$/.test(slug)||!(number>0))throw Error('작품/화 정보를 확인할 수 없습니다.');
  const data=await json(`https://reanime.cz/api/v1/anime/${slug}`,fetcher);
  const aliases=Object.values(data.title||{}).filter(v=>typeof v==='string');
  if(!aliases.length)throw Error('작품 제목을 읽지 못했습니다. 제목을 직접 입력해 주세요.');
  const title=data.title.english||data.title.romaji||aliases[0];
  const seasons=[...new Set(aliases.map(explicitSeason).filter(Boolean))];
  return {key:`${slug}:${number}`,slug,title,aliases,season:seasons.length===1?seasons[0]:null,seasonConfirmed:seasons.length===1,seasonConflict:seasons.length>1,episode:number};
}
async function englishAliases(title,fetcher) {
  const query='query ($search: String!) { Page(perPage: 10) { media(search: $search, type: ANIME) { id title { english romaji native } synonyms } } }';
  const result=await json('https://graphql.anilist.co',fetcher,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables:{search:title}})});
  if(result.errors?.length||!Array.isArray(result.data?.Page?.media))throw Error('영문 작품 정보를 조회하지 못했습니다. 잠시 후 다시 검색해 주세요.');
  const normalize=s=>String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const matches=result.data.Page.media.filter(m=>[...Object.values(m.title||{}),...m.synonyms||[]].some(t=>typeof t==='string'&&normalize(t)===normalize(title)));
  return matches.length===1?[...Object.values(matches[0].title),...matches[0].synonyms||[]].filter(t=>typeof t==='string'&&t):[];
}
async function resolveIdentity(episode,fetcher,catalog=[]) {
  if(catalog.some(a=>matchAnime(episode,a)==='exact'))return episode;
  let aliases=[...episode.aliases||[]];const identityIssues=[];
  if(/[a-z]/i.test(episode.title)&&!/[가-힣ぁ-んァ-ヶ一-龯]/.test(episode.title)){
    try{aliases.push(...await englishAliases(episode.title,fetcher));}catch(e){identityIssues.push(e.message);}
  }
  let resolved={...episode,aliases:[...new Set(aliases)],identityIssues};
  const seasons=[...new Set([resolved.title,...resolved.aliases].map(explicitSeason).filter(Boolean))];
  if(!episode.seasonManual)resolved={...resolved,season:seasons.length===1?seasons[0]:null,seasonConfirmed:seasons.length===1,seasonConflict:seasons.length>1};
  else if(seasons.length>1||seasons.length===1&&seasons[0]!==episode.season)resolved={...resolved,seasonConflict:true,identityIssues:[...identityIssues,'입력한 시즌과 작품 제목의 시즌이 다릅니다. 작품 정보를 확인해 주세요.']};
  if(!catalog.some(a=>matchAnime(resolved,a)==='exact')){
    try{resolved.aliases=[...new Set([...resolved.aliases,...await koreanTitles(resolved,url=>json(url,fetcher),catalog)])];}
    catch(e){resolved.identityIssues=[...resolved.identityIssues||[],e.message];}
  }
  return resolved;
}
const attributes=tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(m=>[m[1].toLowerCase(),entities(m[2])]));
const plain=html=>entities(html.replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
const anchors=html=>[...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map(m=>({attrs:attributes(m[1]),text:plain(m[2])}));
function articleTitle(html) {return [...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>attributes(m[0])).find(a=>a.property==='og:title')?.content||'';}
function attachments(html) {
  return anchors(html).flatMap(link=>{try{const u=new URL(link.attrs.href);if(u.protocol!=='https:'||u.hostname!=='blog.kakaocdn.net'||u.username||u.password)return [];
    const name=decodeURIComponent(u.pathname.split('/').at(-1));if(!/\.(zip|7z|rar|srt|smi|vtt|ass)$/i.test(name))return [];return [{url:u.href,name}];}catch{return [];}});
}
// 아카라이브는 먼저 직접 읽고, 보안 확인에 막히면 탭 읽기(options.readTab)로 다시 시도한다.
async function arcaHtml(url,fetcher,options={}) {
  let html,error;
  try{html=await htmlAt(url,fetcher);if(blockedPage(html)){error=Error('아카라이브 보안 확인 페이지');html=null;}}catch(e){error=e;}
  if(html)return html;
  // 없는 채널·글(404)은 보안 확인 문제가 아니므로 탭으로 다시 열지 않는다.
  if(options.readTab&&!/HTTP 404/.test(error?.message||''))return options.readTab(url);
  throw Error(`아카라이브에 접속하지 못했습니다 (${error.message}).`);
}
async function searchArca(episode,fetcher,options) {
  try{
    const r=await findArcaSubtitles(episode,url=>arcaHtml(url,fetcher,options));
    return {...r,sources:[r.source]};
  }catch(e){return {candidates:[],issues:[`아카라이브: ${e.message}`],sources:[{creator:'아카라이브',title:episode.title,url:'https://arca.live/b/gamedata?category=subtitle',kind:'arca',requestedEpisode:episode.episode,reason:e.message}]};}
}
async function htmlAt(url,fetcher) {return new TextDecoder().decode(await bytesLimited(await request(url,fetcher)));}
async function bloggerHtmlFeed(source,query,subject,episode,aliases,fetcher) {
  const search=new URL('/search',source.origin);search.searchParams.set('q',query);
  const queue=[search.href],visited=new Set(),posts=new Map();
  while(queue.length&&visited.size<3&&!posts.size){
    const url=queue.shift();if(visited.has(url))continue;visited.add(url);
    const html=await htmlAt(url,fetcher);
    for(const link of anchors(html)){
      let target;try{target=new URL(link.attrs.href,url);}catch{continue;}
      if(target.origin!==source.origin)continue;
      if(/^\/\d{4}\/\d{2}\/[^/]+\.html$/.test(target.pathname)&&matchPublicTitle(link.text,subject,episode,aliases)!=='none'){
        target.hash='';target.search='';posts.set(target.href,link.text);
      }
      if(target.pathname==='/search'&&/blog-pager-older-link/.test(link.attrs.class||'')&&target.searchParams.get('q')===query&&!visited.has(target.href))queue.push(target.href);
    }
  }
  const entries=[];
  for(const [page]of [...posts].slice(0,3)){
    const html=await htmlAt(page,fetcher);
    const heading=[...html.matchAll(/<h[1-6]\b([^>]*)>([\s\S]*?)<\/h[1-6]>/gi)].find(m=>/(?:^|\s)post-title(?:\s|$)/.test(attributes(m[1]).class||''));
    const title=heading?plain(heading[2]):articleTitle(html);
    if(matchPublicTitle(title,subject,episode,aliases)==='none')continue;
    entries.push({title:{$t:title},content:{$t:html},link:[{rel:'alternate',href:page}]});
  }
  return {feed:{entry:entries},partial:!!queue.length||posts.size>3,searchUrl:search.href};
}
async function tistoryCandidates(source,a,creator,episode,fetcher,query=a.subject,aliases=[]) {
  const searchUrl=new URL(`/search/${encodeURIComponent(query)}`,source.origin);
  const queue=[searchUrl.href],visited=new Set(),posts=new Map(),issues=[];
  while(queue.length&&visited.size<5){
    const url=queue.shift();if(visited.has(url))continue;visited.add(url);
    const html=await htmlAt(url,fetcher);
    for(const link of anchors(html)){let target;try{target=new URL(link.attrs.href,url);}catch{continue;}
      if(target.origin!==source.origin)continue;
      if(target.pathname===searchUrl.pathname&&/^\d+$/.test(target.searchParams.get('page')||'')){target.hash='';if(target.searchParams.get('page')==='1')target.searchParams.delete('page');if(!visited.has(target.href)&&!queue.includes(target.href))queue.push(target.href);continue;}
      if(!/^\/(?:\d+|entry\/[^/]+)\/?$/.test(target.pathname))continue;
      const title=link.attrs['data-tiara-copy']||link.attrs['data-tiara-name']||link.text;
      if(matchPost(title,a.subject,episode,aliases)!=='none'){target.search='';target.hash='';posts.set(target.href,title);}
    }
    if(posts.size)break;
  }
  let partial=queue.length>0&&!posts.size||posts.size>6;const candidates=[],winpng=[];
  for(const [page]of [...posts].slice(0,6)){
    const html=await htmlAt(page,fetcher),title=articleTitle(html),match=matchPost(title,a.subject,episode,aliases);if(match==='none'){partial=true;issues.push(`${creator.name}: 검색 결과와 본문 제목이 달라 제외했습니다.`);continue;}
    const files=[...new Map(attachments(html).filter(f=>!fontFile(f.name)&&(filenameEpisode(f.name)===null||filenameEpisode(f.name)===episode)).map(f=>[f.name,f])).values()];
    // 첨부 대신 Google Drive 단일 파일 링크로 올리는 글(felia 등)
    if(!files.length){const drives=[...new Set(anchors(html).filter(l=>driveFileUrl(l.attrs.href||'')&&!fontFile(l.text)).map(l=>l.attrs.href))];
      for(const url of drives)candidates.push({id:url,subject:a.subject,animeNo:a.animeNo,title:drives.length>1?`${title} · Google Drive 파일 ${drives.indexOf(url)+1}`:title,pageTitle:title,season:seasonOf(a.subject),episode,creator:creator.name,sourceUrl:page,downloadUrl:url,requireEpisode:match!=='exact',match:match==='exact'&&drives.length===1?'exact':'review'});
      if(drives.length)continue;}
    if(!files.length){partial=true;if(hasWinPng(html))winpng.push(page);else issues.push(`${creator.name}: ${episode}화 글에서 지원 자막 첨부를 찾지 못했습니다.`);}
    for(const f of files)candidates.push({id:`${page}#file=${encodeURIComponent(f.name)}`,provider:'tistory',subject:a.subject,animeNo:a.animeNo,title:files.length>1?`${title} · ${f.name}`:title,pageTitle:title,season:seasonOf(a.subject),episode,creator:creator.name,sourceUrl:page,attachmentName:f.name,downloadUrl:f.url,requireEpisode:match!=='exact',match:match==='exact'&&files.length===1?'exact':'review'});
  }
  if(!posts.size)issues.push(`${creator.name}: 확인한 검색 ${visited.size}페이지에서 「${a.subject}」 ${episode}화와 표기가 일치하는 글을 찾지 못했습니다. 시즌·통산 화수 표기가 다를 수 있어 원문 확인이 필요합니다.`);
  return {candidates,issues,partial,searchUrl:searchUrl.href,winpng};
}
function matchNaverTitle(title,subject,episode,aliases=[]) {
  if(/\d+\s*(?:화|話|회)/.test(title))return matchPost(title,subject,episode,aliases);
  const name=title.replace(/^\s*\[자막\]\s*/,'').split('자막')[0].trim();
  return matchTitle(name,subject,aliases)!=='none'?'review':'none';
}
function matchPublicTitle(title,subject,episode,aliases=[]) {
  title=withoutMixedSpecials(title);
  if(!isSpecial(subject)&&isSpecial(title))return 'none';
  const trimmed=title.replace(/^\s*\[(?:자막|Erai-raws|Ohys-Raws|SubsPlease|Moozzi2|Snow-Raws)\]\s*/i,'').replace(/[\[(](?:BD(?:Rip)?|WEB(?:Rip)?|DVD)?\s*(?:\d{3,4}p|\d{3,4}x\d{3,4})(?:\s+(?:x\.?26[45]|h\.?26[45]|FLAC|AAC|10bit|8bit))*[\])]/gi,'').replace(/_/g,' ').trim();
  const explicit=matchPost(trimmed,subject,episode,aliases);if(explicit!=='none')return explicit;
  if(/\d+\s*(?:화|話|회)/.test(trimmed))return 'none';
  const name=trimmed.split('자막')[0].replace(/(?:[\s-]*(?:BD|TV|블루레이|전체|통합|완결|한글|한국어)\s*)+$/gi,'').trim();
  return matchTitle(name,subject,aliases);
}
function naverCandidates(post,episode,subject,creator,match='review') {
  return post.files.filter(f=>(isSpecial(subject)||!isSpecial(/\.(zip|7z|rar)$/i.test(f.name)?withoutMixedSpecials(f.name):f.name))&&(/\.(zip|7z|rar)$/i.test(f.name)||filenameEpisode(f.name)===null||filenameEpisode(f.name)===episode.episode)).map(f=>({id:`${post.url}#file=${encodeURIComponent(f.name)}`,provider:'naver',subject,title:`${post.title} · ${f.name}`,pageTitle:post.title,season:episode.season,episode:episode.episode,creator,sourceUrl:post.url,attachmentName:f.name,downloadUrl:f.url,requireEpisode:matchPost(post.title,subject,episode.episode)!=='exact',match:post.files.length===1?attachmentMatch(f.name,post.title,subject,episode.episode,match):'review'}));
}
function attachmentMatch(name,title,subject,episode,match){return match==='exact'&&!/\.(zip|7z|rar)$/i.test(name)&&filenameEpisode(name)!==episode&&matchPost(title,subject,episode)!=='exact'?'review':match;}
// Jamaker WinPNG: 파일을 PNG 픽셀에 담는 형식. 글에 뷰어 버튼이 있으면 WinPNG 글로 본다.
const hasWinPng=html=>/Jamaker\/WinPNG\//.test(html);
const winPngViewer=page=>`https://harnenim.github.io/Jamaker/WinPNG/Viewer.html?url=${encodeURIComponent(page)}`;
const fontFile=name=>/폰트|서체|글꼴|\bfonts?\b|\.(?:ttf|otf|woff2?)$/i.test(String(name).normalize('NFKC'));
// anissia 등록 글을 연다: 제목, 지원 첨부(네이버·티스토리).
async function creatorPost(source,fetcher){
  if(naverPostUrl(source.href)){const post=await loadNaverPost(naverPostUrl(source.href),url=>htmlAt(url,fetcher));return {provider:'naver',url:post.url,title:post.title,files:post.files,drives:[],posts:[]};}
  const html=await htmlAt(source.href,fetcher),tistory=source.hostname.endsWith('.tistory.com'),links=anchors(html),posts=new Map();
  // 같은 블로그의 다른 글 링크(같은 카테고리 글·이전 글 목록)
  for(const l of links){try{const u=new URL(l.attrs.href||'',source.href);u.search='';u.hash='';if(u.origin===source.origin&&u.href!==source.href&&latestPostUrl(u)&&l.text&&!posts.has(u.href))posts.set(u.href,l.text);}catch{}}
  return {provider:tistory?'tistory':'blogger',url:source.href,title:articleTitle(html)||plain(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||''),files:tistory?attachments(html):[],
    drives:links.filter(l=>driveFileUrl(l.attrs.href||'')).map(l=>({name:l.text,url:l.attrs.href})),posts:[...posts].map(([url,text])=>({url,text}))};
}
// 후보 파일 이름(또는 Drive 링크 글자)이 가리키는 화. 여러 화 묶음(01-08, 1 ~ 52화)이면 null.
function candidateEpisode(c){const text=String(c.attachmentName||c.title||'').normalize('NFKC');
  if(/(\d+)\s*[~～〜\-–]\s*(\d+)(?:\s*(?:화|話|회)|[^\d]*$)/.test(text))return null;
  const one=text.match(/(\d+(?:\.\d+)?)\s*(?:화|話|회)/);return one?+one[1]:/\d/.test(text)?filenameEpisode(/\.(?:smi|srt|ass|vtt|zip|7z|rar)$/i.test(text)?text:`${text}.srt`):null;}
// 같은 화 파일이 여럿이면 최신 버전: v2·ver.3 같은 버전 번호, 수정본·fix·final 표시, 그다음 글에서 나중에 나온 파일.
function versionScore(c){const text=String(c.attachmentName||c.title||'').normalize('NFKC'),v=text.match(/\bv(?:er)?\.?\s*(\d+(?:\.\d+)?)\b/i);return (v?+v[1]:0)+(/수정|재업|최종|\bfix(?:ed)?\b|\bfinal\b/i.test(text)?0.5:0);}
// 제작자·작품별로 확인 후보를 정리한다.
// - 다른 화가 적힌 압축 파일, 같은 화 파일이 있을 때의 "[이전 화 포함]" 압축 파일은 뺀다.
// - 해당 화가 파일 이름에 적힌 파일만 남으면(묶음 제외) 최신 버전 하나를 자동 적용한다. 통산 번호 후보는 건드리지 않는다.
// 글 제목의 작품명이 이름과 정확히 맞는지(제목의 화 표기가 범위·나열이어도 됨).
function postTitleFits(title,name,episode){const r=matchPost(String(title||''),name,episode);if(r==='exact')return true;if(r==='none')return false;
  const m=String(title).match(/(\d+)\s*[~～〜\-–,，&]\s*\d+|\d+(?:\.\d+)?\s*(?:화|話|회)/);if(!m)return false;
  return matchTitle(String(title).slice(0,m.index).replace(/\[[^\]]*\]/g,' ').replace(/[\s(（\[]+$/,'').trim(),name)==='exact';}
function pickEpisodeFiles(candidates,subject,episode,{registered=new Map(),trusted=[]}={}){
  const groups=new Map();for(const c of candidates)if(c.subject===subject){const k=c.creator;groups.set(k,[...(groups.get(k)||[]),c]);}
  for(const group of groups.values()){
    if(group.some(c=>c.match==='exact'||c.sourceEpisode!==undefined||c.numbering==='total'))continue;
    const drop=new Set(group.filter(c=>{const n=candidateEpisode(c);return /\.(?:zip|7z|rar)$/i.test(c.attachmentName||c.title||'')&&n!==null&&n!==episode;}));
    const explicit=group.filter(c=>!drop.has(c)&&candidateEpisode(c)===episode);
    for(const c of explicit)if(explicit.length>1&&/이전\s*화\s*포함/.test(c.attachmentName||c.title||''))drop.add(c);
    for(const c of drop)candidates.splice(candidates.indexOf(c),1);
    // 글 제목이 작품(또는 믿을 수 있는 제작자 표기)과 맞거나, anissia 등록 글·등록 폴더 자체일 때만 올린다. 시즌이 다른 글은 남긴다.
    const names=[subject,...trusted.filter(t=>t.creator===group[0].creator).map(t=>t.name)];
    const fits=c=>c.sourceUrl===registered.get(c.creator)||names.some(n=>postTitleFits(c.pageTitle,n,episode));
    const files=explicit.filter(c=>!drop.has(c)&&fits(c));
    if(files.length){const best=files.reduce((x,y)=>versionScore(y)>=versionScore(x)?y:x);best.match='exact';continue;}
    // 묶음 파일만 있으면 그중 하나를 자동 적용한다. 받을 때 압축 안에서 해당 화 번호가 적힌 파일 하나만 고르고(requireEpisode),
    // 없거나 여럿이면 실패로 다음 후보에 넘어간다. 범위가 적혀 있으면 요청 화를 포함해야 하고, 좁은 범위·최신 버전을 먼저 고른다.
    const span=c=>{const m=String(c.attachmentName||c.title||'').normalize('NFKC').match(/(\d+)\s*[~～〜\-–]\s*(\d+)/);return m?[+m[1],+m[2]]:null;};
    const bundles=group.filter(c=>!drop.has(c)&&candidateEpisode(c)===null&&fits(c)&&(!span(c)||episode>=span(c)[0]&&episode<=span(c)[1]));
    if(!bundles.length)continue;
    const width=c=>span(c)?span(c)[1]-span(c)[0]:Infinity;
    const best=bundles.reduce((x,y)=>width(y)<width(x)||width(y)===width(x)&&versionScore(y)>=versionScore(x)?y:x);
    Object.assign(best,{match:'exact',requireEpisode:true,bundle:true});
  }
}
// 글 속 Google Drive 링크 글자에서 화 번호(예: "4화") 또는 범위(예: "1 ~ 52화")를 읽는다.
function driveLabel(d){const text=String(d.name).normalize('NFKC'),range=text.match(/(\d+)\s*[~～〜\-–]\s*(\d+)\s*(?:화|話|회)/),one=text.match(/(\d+(?:\.\d+)?)\s*(?:화|話|회)/);
  return {name:d.name||'Google Drive 파일',url:d.url,drive:true,range:range?[+range[1],+range[2]]:null,number:range?null:one?+one[1]:/\d/.test(text)?filenameEpisode(/\.(?:smi|srt|ass|vtt|zip)$/i.test(text)?text:`${text}.srt`):null};}
// 글 제목에서 화 번호와 꾸밈말을 떼어 제작자가 쓰는 작품 표기만 남긴다.
function creatorTitle(title){return String(title).normalize('NFKC').replace(/\[[^\]]*\]|【[^】]*】/g,' ').replace(/(?:제\s*)?\d+(?:\.\d+)?\s*(?:화|話|회)[\s\S]*$/,'').replace(/\b(?:ep|episode)\s*\.?\s*\d+[\s\S]*$/i,'').replace(/자막/g,' ').replace(/\s+/g,' ').trim().replace(/[\s\-–:|·,]+$/,'');}
function anchorCandidate(anchor,f,a,creator,episode,match,extra={}){return {id:f.drive?f.url:`${anchor.url}#file=${encodeURIComponent(f.name)}`,provider:f.drive?undefined:anchor.provider,animeNo:a.animeNo,subject:a.subject,title:`${anchor.title} · ${f.name}`,pageTitle:anchor.title,season:seasonOf(a.subject),episode:episode.episode,creator:creator.name,sourceUrl:anchor.url,attachmentName:f.name,downloadUrl:f.url,requireEpisode:match!=='exact',match,...extra};}
// anissia에 등록된 제작자 주소가 블로그 메인이 아니라 개별 글인지 확인한다.
function latestPostUrl(u){return !!naverPostUrl(u.href)||/^[a-z0-9-]+\.tistory\.com$/.test(u.hostname)&&/^\/(?:\d+|entry\/[^/]+)\/?$/.test(u.pathname)||/^[a-z0-9-]+\.blogspot\.com$/.test(u.hostname)&&/^\/\d{4}\/\d{2}\/[^/]+\.html$/.test(u.pathname);}
const directFileHost=host=>['blog.kakaocdn.net','download.blog.naver.com','blogfiles.pstatic.net'].includes(host);
function driveFileUrl(value){try{const u=new URL(value),id=u.pathname.match(/^\/file\/d\/([\w-]+)(?:\/|$)/)?.[1]||(/^\/(?:open|uc)$/.test(u.pathname)?u.searchParams.get('id'):null);return u.protocol==='https:'&&u.hostname==='drive.google.com'&&!u.username&&!u.password&&!u.port&&/^[\w-]+$/.test(id||'');}catch{return false;}}
// 공개 Google Drive 폴더 주소에서 폴더 ID를 읽는다.
function driveFolderId(value){try{const u=new URL(value);if(u.protocol!=='https:'||u.hostname!=='drive.google.com'||u.username||u.password||u.port)return null;const id=u.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?$/)?.[1]||(u.pathname==='/embeddedfolderview'?u.searchParams.get('id'):null);return /^[\w-]+$/.test(id||'')?id:null;}catch{return null;}}
// 공개 폴더 목록(embeddedfolderview, 로그인 없이 HTML로 보임)에서 자막 파일을 모은다. 하위 폴더는 한 단계, 폴더 6개까지 본다.
async function driveFolderFiles(id,fetcher,depth=0,seen=new Set(),folder=''){
  if(seen.has(id)||seen.size>=6)return [];seen.add(id);
  const html=await htmlAt(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`,fetcher),files=[];
  for(const link of anchors(html)){const name=link.text,sub=driveFolderId(link.attrs.href||'');
    if(sub){if(depth<1)files.push(...await driveFolderFiles(sub,fetcher,depth+1,seen,name));continue;}
    if(!driveFileUrl(link.attrs.href||'')||!/\.(?:srt|smi|ass|vtt|zip|7z|rar)$/i.test(name))continue;
    const ep=name.match(/\bep(?:isode)?\.?\s*(\d+(?:\.\d+)?)\b/i);
    files.push({name,folder,url:link.attrs.href,number:filenameEpisode(name)??(ep?+ep[1]:null),explicit:!!ep||/S\d+E\d+/i.test(name)});
  }
  return files;
}
// 폴더 파일 중 요청 화 파일을 고른다. 번호가 등록 최신 화보다 큰 파일이 있으면 통산 번호일 수 있어 직접 확인을 받는다.
function driveFolderCandidates(files,{subject,episode,season,creator,sourceUrl,latest=0,trusted=false,extra={}}){
  const usable=files.filter(f=>!fontFile(f.name)&&(isSpecial(subject)||(!isSpecial(f.name)||f.explicit)&&!isSpecial(f.folder)&&!/극장판|劇場版|\bmovie\b|\bfilm\b/i.test(f.folder))),total=latest>0&&usable.some(f=>f.number>latest);
  const same=usable.filter(f=>f.number===episode);
  return same.map(f=>({id:f.url,subject,title:f.name,season,episode,creator,sourceUrl,downloadUrl:f.url,requireEpisode:true,match:trusted&&!total&&same.length===1?'exact':'review',...(total?{numbering:'total'}:{}),...extra}));
}
export async function searchDirectSource(url,episode,fetcher=fetch) {
  let u;try{u=new URL(String(url).trim());if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port)throw Error();}catch{throw Error('올바른 HTTP(S) 자막 링크 주소를 입력해 주세요.');}
  const naver=naverPostUrl(u.href),blog=/^[a-z0-9-]+\.(?:tistory|blogspot)\.com$/.test(u.hostname);
  if(naver)u=new URL(naver);else if(blog||u.hostname==='drive.google.com'||directFileHost(u.hostname))u.protocol='https:';
  const source={creator:`직접 지정한 링크 · ${u.hostname}`,title:episode.title,url:u.href,kind:'direct',requestedEpisode:episode.episode};
  try{let candidates=[];
    const candidate=(downloadUrl,title,extra={})=>({id:downloadUrl,subject:episode.title,title,season:episode.season,episode:episode.episode,creator:source.creator,sourceUrl:u.href,downloadUrl,match:'review',requireEpisode:true,...extra});
    if(naver){const post=await loadNaverPost(u.href,url=>htmlAt(url,fetcher));candidates=naverCandidates(post,episode,episode.title,source.creator);}
    else if(blog){
      const html=await htmlAt(u.href,fetcher),title=articleTitle(html)||plain(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||'직접 지정한 자막 글');
      if(u.hostname.endsWith('.tistory.com')){
        if(!articleTitle(html))throw Error('티스토리 글 제목을 읽지 못했습니다. 개별 게시글 주소인지 확인해 주세요.');
        const files=attachments(html).filter(f=>(isSpecial(episode.title)||!isSpecial(/\.(zip|7z|rar)$/i.test(f.name)?withoutMixedSpecials(f.name):f.name))&&(/\.(zip|7z|rar)$/i.test(f.name)||filenameEpisode(f.name)===null||filenameEpisode(f.name)===episode.episode));
        candidates=files.map(f=>candidate(f.url,`${title} · ${f.name}`,{id:`${u.href}#file=${encodeURIComponent(f.name)}`,provider:'tistory',pageTitle:title,attachmentName:f.name,requireEpisode:matchPost(title,episode.title,episode.episode)!=='exact'}));
      }
      const drives=[...new Set(anchors(html).map(a=>a.attrs.href).filter(driveFileUrl))];
      candidates.push(...drives.map(link=>candidate(link,title)));
    }else if(driveFileUrl(u.href)){candidates=[candidate(u.href,'Google Drive 자막 파일')];}
    else if(driveFolderId(u.href)){candidates=driveFolderCandidates(await driveFolderFiles(driveFolderId(u.href),fetcher),{subject:episode.title,episode:episode.episode,season:episode.season,creator:source.creator,sourceUrl:u.href});}
    else if(directFileHost(u.hostname)){
      const name=decodeURIComponent(u.pathname.split('/').at(-1));
      if(/\.(zip|7z|rar|srt|smi|vtt|ass)$/i.test(name))candidates=[candidate(u.href,name,{provider:'direct-file',attachmentName:name})];
    }else{
      source.reason='이 출처의 직접 가져오기는 미지원입니다. 네이버·티스토리·Blogger 글, 공개 Google Drive 파일 또는 지원 첨부 서버의 파일 링크를 사용하거나 원문에서 파일을 받아 직접 열어주세요.';
      return {status:'unsupported',candidates:[],issues:[],sources:[source]};
    }
    source.reason=candidates.length?`첨부 후보 ${candidates.length}개 · 작품·시즌을 확인한 뒤 선택해 주세요.`:'지원하는 공개 자막 첨부를 찾지 못했습니다. 원문을 확인해 주세요.';
    return {status:candidates.length?'review':'unsupported',candidates,issues:[],sources:[source]};
  }catch(e){source.reason=e.message;return {status:'error',error:e.message,candidates:[],issues:[],sources:[source]};}
}
async function searchRegistered(episode,fetcher=fetch,options={}) {
  let items=options.catalog;
  if(!items) {
    const q=String(episode.title).replace(/(?:season|시즌)\s*\d+/gi,'').trim();
    const res=await json(`https://api.anissia.net/anime/list/0?q=${encodeURIComponent(q)}`,fetcher);
    items=res.data?.content||[];
    if(!items.some(i=>matchAnime(episode,i)==='exact'))items=await loadCatalog(fetcher,options.onProgress);
  }
  const issues=[],sources=[];
  if(!options.identityAttempted&&!items.some(i=>matchAnime(episode,i)==='exact')&&/[a-z]/i.test(episode.title)&&!/[가-힣ぁ-んァ-ヶ一-龯]/.test(episode.title)) {
    const aliases=await englishAliases(episode.title,fetcher);
    if(aliases.length)episode={...episode,aliases:[...episode.aliases||[],...aliases]};
    else issues.push('영문명에 대응하는 작품을 확정하지 못했습니다. 한국어 제목 또는 원제로 다시 검색해 주세요.');
  }
  let anime=items.map(i=>({...i,match:matchAnime(episode,i)})).filter(i=>i.match!=='none');
  const exact=anime.filter(i=>i.match==='exact');if(exact.length)anime=exact;
  const ambiguous=anime.length!==1||!exact.length;
  if(!anime.length)return {status:issues.length?'unsupported':'anime-not-found',candidates:[],issues,sources};
  let partial=anime.length>4||issues.length>0;anime=anime.slice(0,4);const candidates=[],failures=[];
  for(const a of anime) {
    const baseAliases=ambiguous?[]:episode.aliases||[],baseQueries=titleQueries(a.subject,baseAliases);
    // 등록된 제작자 안에서만 시리즈명으로 넓혀 찾는다. 결과의 시즌·화 비교는 유지한다.
    if(explicitSeason(a.subject)>1){const short=titleQueries(a.subject).at(-1),family=seasonlessTitle(short);for(const query of [family,family.replace(/\s+/g,'')])if(query&&!baseQueries.includes(query))baseQueries.push(query);}
    let cap;try{cap=await json(`https://api.anissia.net/anime/caption/animeNo/${a.animeNo}`,fetcher);}catch(e){failures.push(`${a.subject}: ${e.message}`);continue;}
    // 묶음 파일 후보는 그 제작자에게서 다른 후보를 못 찾았을 때만 쓴다.
    const fallbacks=[],trusted=[];
    for(const creator of cap.data||[]) {
      const aliases=[...baseAliases],queries=[...baseQueries];let latinName='';
      const info={creator:creator.name,title:a.subject,url:'',latestEpisode:String(creator.episode||''),requestedEpisode:episode.episode,reason:''};sources.push(info);
      let source;try{source=new URL(creator.website);if(!['http:','https:'].includes(source.protocol)||source.username||source.password)throw Error();info.url=source.href;}catch{info.reason='제작자 원문 주소가 없거나 올바르지 않습니다.';partial=true;continue;}
      // anissia 최근 자막(caption/recent)과 같은 기록: 등록된 최신 화가 요청 화와 같으면 website가 바로 그 화의 글이다. 블로그 검색 전에 글을 직접 연다.
      if(Number(creator.episode)===episode.episode&&latestPostUrl(source)){
        try{const files=(await searchDirectSource(source.href,{...episode,title:a.subject},fetcher)).candidates.filter(c=>!fontFile(c.attachmentName||c.title));
          const found=files.map(c=>{const exact=!ambiguous&&files.length===1&&matchPost(c.pageTitle||c.title,a.subject,episode.episode,aliases)==='exact';return {...c,animeNo:a.animeNo,subject:a.subject,season:seasonOf(a.subject),creator:creator.name,requireEpisode:c.requireEpisode&&!exact,match:exact?'exact':'review'};});
          // 한 파일로 확정될 때만 쓴다. 여러 화를 묶은 글은 링크별 화 구분이 정확한 기존 검색으로 넘긴다.
          if(found.some(c=>c.match==='exact')){candidates.push(...found);info.reason='anissia 최신 화 글에서 자막을 찾았습니다.';continue;}
        }catch{}
      }
      // 지난 화도 anissia 등록 글(제작자의 최신 화 글)에서 출발한다.
      // 한 글에 여러 화를 모아 올린 제작자는 그 글 첨부에서 해당 화 파일을 고르고,
      // 화마다 글을 쓰는 제작자는 그 글 제목의 작품 표기를 블로그 검색어와 비교 이름에 더한다.
      else if(latestPostUrl(source)){
        try{const anchor=await creatorPost(source,fetcher),latest=Number(creator.episode);
          const files=anchor.files.filter(f=>!fontFile(f.name)&&!/\.(?:zip|7z|rar)$/i.test(f.name)&&(isSpecial(a.subject)||!isSpecial(f.name))),numbered=[...files.map(f=>({...f,number:filenameEpisode(f.name)})),...anchor.drives.map(driveLabel).filter(d=>!d.range&&(isSpecial(a.subject)||!isSpecial(d.name)))].filter(f=>f.number!==null);
          // 파일 번호가 등록 최신 화보다 크면 통산 번호다. 시즌 번호와 섞일 수 있어 직접 확인을 받는다.
          const offset=latest>0?Math.max(0,...numbered.map(f=>f.number))-latest:0,total=offset>0;
          const same=numbered.filter(f=>f.number===episode.episode);
          if(same.length){candidates.push(...same.map(f=>anchorCandidate(anchor,f,a,creator,episode,!ambiguous&&!total&&same.length===1?'exact':'review',total?{numbering:'total'}:{})));info.reason=`anissia 등록 글에서 ${episode.episode}화 파일을 찾았습니다.`;continue;}
          const shifted=total&&anchor.provider==='tistory'?numbered.filter(f=>!f.drive&&f.number===episode.episode+offset):[];
          if(shifted.length){candidates.push(...shifted.map(f=>anchorCandidate(anchor,f,a,creator,episode,'review',{sourceEpisode:f.number,title:`${anchor.title} · ${f.name} · 시청 ${episode.episode}화 / 통산 ${f.number}화 · 시즌 확인 필요`})));info.reason=`anissia 등록 글에서 통산 ${episode.episode+offset}화 파일을 찾았습니다. 시즌을 확인한 뒤 직접 적용하세요.`;continue;}
          // 여러 화를 묶은 파일: Drive 링크 글자의 화 범위(예: "1 ~ 52화+폰트")가 요청 화를 포함하거나,
          // 화 번호가 없는 시리즈 글에 화 번호 없는 압축 파일이 있으면 압축 안에서 해당 화를 고르도록 확인 후보로 낸다.
          const seriesPost=!/\d+(?:\.\d+)?\s*(?:화|話|회)/.test(anchor.title);
          const bundles=[...anchor.drives.map(driveLabel).filter(d=>d.range&&episode.episode>=d.range[0]&&episode.episode<=d.range[1]),...(seriesPost?anchor.files.filter(f=>/\.(?:zip|7z|rar)$/i.test(f.name)&&!fontFile(f.name)&&filenameEpisode(f.name)===null&&(isSpecial(a.subject)||!isSpecial(withoutMixedSpecials(f.name)))):[])];
          if(bundles.length)fallbacks.push({creator:creator.name,info,items:bundles.map(f=>anchorCandidate(anchor,f,a,creator,episode,'review'))});
          const name=creatorTitle(anchor.title);
          if(name!==anchor.title.normalize('NFKC').trim()&&baseTitle(name).length>=2){
            // 한글 표기는 비교 이름에 더한다. 라틴 문자만인 표기(예: NANA)는 일반 별칭 비교에서 빠지므로, 이 제작자 블로그에서만 따로 찾는다.
            if(/[가-힣]/.test(name)){if(!queries.includes(name))queries.unshift(name);aliases.push(name);}else latinName=name;
            // 등록 글 제목의 화수가 anissia 최신 화와 같으면 제작자도 같은 번호를 쓴다. 이 표기는 작품명 비교에 믿고 쓴다.
            if(matchPost(anchor.title,name,latest)==='exact')trusted.push({creator:creator.name,name});}
          // 등록 글에 걸린 같은 블로그의 다른 글(같은 카테고리 목록 등) 중 요청 화 글을 먼저 연다.
          const sibling=anchor.posts.filter(p=>(latinName?matchPost(p.text,latinName,episode.episode):matchPost(p.text,a.subject,episode.episode,aliases))==='exact').slice(0,2);
          for(const post of sibling){
            const files=(await searchDirectSource(post.url,{...episode,title:a.subject},fetcher)).candidates.filter(c=>!fontFile(c.attachmentName||c.title));
            if(files.length===1&&!ambiguous){candidates.push({...files[0],animeNo:a.animeNo,subject:a.subject,season:seasonOf(a.subject),creator:creator.name,requireEpisode:false,match:'exact'});info.reason=`anissia 등록 글에 연결된 ${episode.episode}화 글에서 자막을 찾았습니다.`;break;}
          }
          if(candidates.some(c=>c.creator===creator.name&&c.match==='exact'&&c.animeNo===a.animeNo))continue;
        }catch{}
      }
      // 공개 Google Drive 폴더: 폴더 목록에서 화 번호가 맞는 파일을 고른다.
      if(driveFolderId(source.href)){
        try{const found=driveFolderCandidates(await driveFolderFiles(driveFolderId(source.href),fetcher),{subject:a.subject,episode:episode.episode,season:seasonOf(a.subject),creator:creator.name,sourceUrl:source.href,latest:Number(creator.episode),trusted:!ambiguous,extra:{animeNo:a.animeNo}});
          candidates.push(...found);if(!found.length)partial=true;
          info.reason=found.length?`Google Drive 폴더에서 ${episode.episode}화 파일을 찾았습니다.`:`Google Drive 폴더에서 ${episode.episode}화 파일을 찾지 못했습니다. 원문을 확인해 주세요.`;
        }catch(e){info.reason=e.message;failures.push(`${creator.name}: ${e.message}`);}
        continue;
      }
      if(naverPostUrl(source.href)){
        try{let r;
          for(const query of queries){r=await findNaverPosts(source.href,query,title=>matchNaverTitle(title,a.subject,episode.episode,aliases),url=>htmlAt(url,fetcher));if(r.posts.some(p=>p.files.length))break;}
          // anissia 등록 글의 라틴 문자 표기로 한 번 더 찾는다. 후보의 작품명은 anissia 이름으로 돌린다.
          let subject=a.subject;
          if(latinName&&!r.posts.some(p=>p.files.length)){const alt=await findNaverPosts(source.href,latinName,title=>matchNaverTitle(title,latinName,episode.episode,[]),url=>htmlAt(url,fetcher));if(alt.posts.some(p=>p.files.length)){r=alt;subject=latinName;}}
          const found=r.posts.flatMap(p=>naverCandidates(p,episode,subject,creator.name,ambiguous?'review':matchPost(p.title,subject,episode.episode)==='exact'?'exact':'review').map(c=>({...c,subject:a.subject,season:seasonOf(a.subject)})));
          candidates.push(...found);issues.push(...r.issues.map(x=>`${creator.name}: ${x}`));partial||=r.partial||!found.length;
          info.reason=found.length?`첨부 후보 ${found.length}개`:r.issues.join(' / ')||`${episode.episode}화에 맞는 공개 첨부를 찾지 못했습니다.`;
        }catch(e){info.reason=e.message;failures.push(`${creator.name}: ${e.message}`);}continue;
      }
      if(/^[a-z0-9-]+\.tistory\.com$/.test(source.hostname)){
        try{let r;
          for(const query of queries){r=await tistoryCandidates(source,a,creator,episode.episode,fetcher,query,aliases);if(r.candidates.length)break;}
          // anissia 등록 글의 라틴 문자 표기로 한 번 더 찾는다. 후보의 작품명·시즌은 anissia 기준으로 돌린다.
          if(!r.candidates.length&&latinName){const alt=await tistoryCandidates(source,{...a,subject:latinName},creator,episode.episode,fetcher,latinName);if(alt.candidates.length)r={...alt,candidates:alt.candidates.map(c=>({...c,subject:a.subject,season:seasonOf(a.subject)}))};}
          // 등록된 후속 시즌의 최신 화와 그 원문이 서로 다른 번호일 때만
          // 통산 번호 후보를 찾는다. 번호 환산은 반드시 사용자 확인을 거친다.
          if(!r.candidates.length&&seasonOf(a.subject)>1&&Number(creator.episode)>0){
            const latest=articleTitle(await htmlAt(source.href,fetcher)),number=Number(latest.match(/(\d+)\s*(?:화|話|회)/)?.[1]),family=seasonlessTitle(a.subject),offset=number-Number(creator.episode);
            if(Number.isInteger(offset)&&offset>0&&matchPost(latest,family,number)==='exact'){
              const sourceEpisode=episode.episode+offset,alternate=await tistoryCandidates(source,{...a,subject:family},creator,sourceEpisode,fetcher,family);
              if(alternate.candidates.length)r={...alternate,candidates:alternate.candidates.map(c=>({...c,subject:a.subject,season:seasonOf(a.subject),episode:episode.episode,sourceEpisode,requireEpisode:true,match:'review',title:`${c.title} · 시청 ${episode.episode}화 / 통산 ${sourceEpisode}화 · 시즌 확인 필요`}))};
            }
          }
          candidates.push(...r.candidates.map(c=>({...c,match:ambiguous?'review':c.match})));issues.push(...r.issues);partial||=r.partial;
          info.reason=r.candidates.some(c=>c.sourceEpisode)?`시즌별 ${episode.episode}화 → 통산 ${r.candidates[0].sourceEpisode}화 후보. 등록 최신 화와 원문의 번호 차이로 찾았습니다. 시즌을 확인한 뒤 직접 적용하세요.`:r.candidates.length?`첨부 후보 ${r.candidates.length}개`:r.issues.join(' / ')||'해당 화의 자막을 자동 확인하지 못했습니다.';
          if(!r.candidates.length)info.searchUrl=r.searchUrl;
          // 자막을 WinPNG 이미지에 담아 올린 글: 자동으로 받지 않고 제작자 쪽 뷰어 링크를 안내한다.
          if(!r.candidates.length){
            const page=r.winpng?.[0]||(latestPostUrl(source)&&hasWinPng(await htmlAt(source.href,fetcher).catch(()=>''))?source.href:'');
            if(page){info.viewerUrl=winPngViewer(page);info.reason=`자막이 WinPNG 이미지로 올라와 있어 자동으로 받을 수 없습니다. WinPNG Viewer에서 받아 파일 열기로 불러오세요.${page===source.href&&Number(creator.episode)!==episode.episode?` 이 글은 최신 ${creator.episode}화 글입니다.`:''}`;}
          }
        }catch(e){info.reason=e.message;failures.push(`${creator.name}: ${e.message}`);}
        continue;
      }
      if(!/^[a-z0-9-]+\.blogspot\.com$/.test(source.hostname)){
        partial=true;const type=source.hostname.endsWith('.tistory.com')?'티스토리':source.hostname;
        // erulabo.com은 파일을 사람 확인(Cloudflare Turnstile) 뒤에서만 내려준다. 자동으로 받지 않는다.
        if(source.hostname==='erulabo.com'){
          const latest=Number(creator.episode)!==episode.episode&&creator.episode?` 이 링크는 최신 ${creator.episode}화 글입니다.`:'';
          issues.push(`${a.subject} · ${creator.name}: erulabo.com은 보안 확인이 있어 자동으로 받을 수 없습니다. 원문에서 받아 파일 열기로 불러오세요.${latest}`);
          info.reason=`보안 확인이 있어 자동으로 받을 수 없습니다. 원문에서 받아 파일 열기로 불러오세요.${latest}`;
          continue;
        }
        issues.push(`${a.subject} · ${creator.name}: ${type} 자동 가져오기 미지원. 원문에서 해당 화의 자막을 받아 직접 열어주세요.`);
        info.reason='자동 가져오기 미지원 · 원문에서 자막을 받아 직접 열어주세요.';
        continue;
      }
      try {
        const before=candidates.length;
        for(const query of queries){
        let feed;
        try{feed=await json(`${source.origin}/feeds/posts/default?alt=json&max-results=100&q=${encodeURIComponent(query)}`,fetcher);}
        catch(feedError){
          try{feed=await bloggerHtmlFeed(source,query,a.subject,episode.episode,aliases,fetcher);partial||=feed.partial;info.searchUrl=feed.searchUrl;}
          catch(htmlError){throw Error(`피드 검색: ${feedError.message} / 블로그 검색: ${htmlError.message}`);}
        }
        if(Number(feed.feed?.['openSearch$totalResults']?.$t)>100)partial=true;
        for(const post of feed.feed?.entry||[]) {
          const title=post.title?.$t||'',match=matchPublicTitle(title,a.subject,episode.episode,aliases);if(match==='none')continue;
          const page=post.link?.find(l=>l.rel==='alternate')?.href||creator.website;
          const exactPost=matchPost(title,a.subject,episode.episode,aliases)==='exact';
          const links=anchors(String(post.content?.$t||'')).filter(link=>driveFileUrl(link.attrs.href)).flatMap(link=>{
            const text=link.text.normalize('NFKC');
            if(/폰트|서체|글꼴|\bfonts?\b|\.(?:ttf|otf|woff2?)\b/i.test(text)||!isSpecial(a.subject)&&isSpecial(text))return [];
            const linkSeason=explicitSeason(text);if(linkSeason&&linkSeason!==(episode.season||seasonOf(a.subject)))return [];
            const range=text.match(/(?:^|[\s(\[])(\d+(?:\.\d+)?)\s*[~～〜\-–]\s*(\d+(?:\.\d+)?)(?:\s*(?:화|話|회)|(?=\s|[)\]]|$))/),single=text.match(/(\d+(?:\.\d+)?)\s*(?:화|話|회)/);
            const number=single?+single[1]:filenameEpisode(/\.(?:smi|srt|ass|vtt|zip)$/i.test(text)?text:`${text}.srt`);
            if(range?episode.episode<+range[1]||episode.episode>+range[2]:number!==null&&number!==episode.episode)return [];
            return [{url:link.attrs.href,label:link.text,numbered:!!range||number!==null}];
          });
          const drives=[...new Map(links.map(link=>[link.url,link])).values()];
          if(!drives.length){partial=true;issues.push(`${title}: 단일 공개 파일 링크 없음`);}
          for(const link of drives)candidates.push({id:link.url,animeNo:a.animeNo,subject:a.subject,title:link.label||title,pageTitle:title,season:seasonOf(a.subject),episode:episode.episode,creator:creator.name,sourceUrl:page,downloadUrl:link.url,requireEpisode:!exactPost,match:ambiguous||match==='review'||drives.length>1||!exactPost&&!link.numbered?'review':'exact'});
        }
        if(candidates.length>before)break;
        }
        info.reason=candidates.length>before?`첨부 후보 ${candidates.length-before}개`:'해당 화의 공개 파일 링크를 찾지 못했습니다.';
      }catch(e){info.reason=e.message;failures.push(`${creator.name}: ${e.message}`);}
    }
    // 제작자 표기가 anissia 이름과 달라 확인 후보로 남은 것: 그 제작자의 유일한 후보이고 글 제목이 제작자 표기·요청 화와 정확히 맞으면 자동 적용한다.
    if(!ambiguous)for(const t of trusted){const own=candidates.filter(c=>c.creator===t.creator&&c.subject===a.subject);
      if(own.length===1&&own[0].match==='review'&&own[0].sourceEpisode===undefined&&matchPost(own[0].pageTitle||own[0].title,t.name,episode.episode)==='exact')own[0].match='exact';}
    for(const f of fallbacks)if(!candidates.some(c=>c.creator===f.creator&&c.subject===a.subject)){candidates.push(...f.items);f.info.reason=`anissia 등록 글의 묶음 파일에서 ${episode.episode}화를 찾습니다.`;}
    if(!ambiguous)pickEpisodeFiles(candidates,a.subject,episode.episode,{registered:new Map((cap.data||[]).map(c=>[c.name,c.website])),trusted});
  }
  // 묶음 파일은 받기가 무겁고 실패할 수 있어 다른 자동 적용 후보 뒤에 시도한다.
  const unique=[...new Map(candidates.map(c=>[c.id,c])).values()].sort((x,y)=>!!x.bundle-!!y.bundle);
  if(failures.length){issues.push(...failures);partial=true;}
  return {status:unique.length?(unique.some(c=>c.match==='exact')?'found':'review'):failures.length?'error':!sources.length?'source-not-found':partial?'unsupported':'not-found',error:failures.length&&!unique.length?failures.join('\n'):'',candidates:unique,issues,sources,partial};
}
export async function searchSubtitles(episode,fetcher=fetch,options={}) {
  if(options.registeredOnly)return searchRegistered(episode,fetcher,options);
  const identityIssues=[];
  try{episode=await resolveIdentity(episode,fetcher,options.catalog);}catch(e){identityIssues.push(`작품명 확인: ${e.message}`);}
  const identified=(options.catalog||[]).filter(a=>matchAnime(episode,a)==='exact');
  episode={...episode,resolvedTitle:identified.length===1?identified[0].subject:[episode.title,...episode.aliases||[]].find(t=>/[가-힣]/.test(t))||''};
  let registered;
  identityIssues.push(...episode.identityIssues||[]);
  let arca={candidates:[],issues:[],sources:[]};
  if(!options.webOnly){options.onStatus?.('아카라이브 자막 글 확인 중…');arca=await searchArca(episode,fetcher,options);}
  if(arca.candidates.length)return {status:'found',episode,candidates:arca.candidates,sources:arca.sources,issues:[...identityIssues,...arca.issues]};
  identityIssues.push(...arca.issues);
  try{registered=options.webOnly?{candidates:[],sources:[],issues:[]}:await searchRegistered(episode,fetcher,{...options,identityAttempted:true});}catch(e){registered={status:'error',candidates:[],sources:[],issues:[e.message],error:e.message};}
  if(registered.candidates.some(c=>c.match==='exact'))return {...registered,episode,issues:[...identityIssues,...registered.issues]};
  options.onStatus?.('구글에서 공개 자막 글 검색 중…');
  const sources=[...arca.sources,...registered.sources],issues=[...identityIssues,...registered.issues],candidates=[...registered.candidates],visited=new Set([...(options.excludeSources||[]),...registered.sources.filter(s=>/HTTP 403/.test(s.reason)).map(s=>s.url)]);let failures=registered.status==='error'?1:0;
  let titles=[];
  const catalogTitles=(options.catalog||[]).filter(a=>matchAnime(episode,a)==='exact').map(a=>a.subject);
  if(new Set(catalogTitles.map(baseTitle)).size===1)titles=[catalogTitles[0]];
  if(!titles.length)titles=[episode.title,...episode.aliases||[]].filter(t=>/[가-힣]/.test(t));
  if(!titles.length)return {status:candidates.length?'review':'identity-unresolved',episode,candidates,sources,issues:[...issues,'한국어 작품명을 확정하지 못했습니다. 작품명을 수정해 다시 검색해 주세요.'],searchedWeb:true};
  const trustedTitle=/[가-힣]/.test(titles[0]);
  const title=titles[0],subject=episode.seasonManual&&episode.season>1&&!explicitSeason(title)&&!/[A-Z]$/.test(title)?`${title} ${episode.season}기`:title;
  const aliases=episode.seasonConflict?[]:[...new Set([...titles.slice(1),...episode.aliases||[]])];
  publicQueries:for(const query of titleQueries(subject,aliases)){
    for(const broad of options.broadOnly?[true]:[false,true]){
      const url=publicSearchUrl(query,episode,broad),info={creator:'구글 검색',title:subject,url,kind:'search',requestedEpisode:episode.episode,reason:''};sources.push(info);
      let results;try{results=options.webSearch?await options.webSearch(url):parsePublicResults(await htmlAt(url,fetcher));info.reason=`구글 검색 결과 ${results.length}개 확인`;}catch(e){info.reason=e.message;issues.push(e.message);failures++;break publicQueries;}
      const relevant=results.filter(r=>/자막/.test(r.title+' '+(r.snippet||''))&&matchPublicTitle(r.title.replace(/\s*[-|:]\s*(?:네이버 블로그|티스토리)\s*$/,''),subject,episode.episode,aliases)!=='none');
      if(relevant.length>6)issues.push('공개 검색의 관련 글 중 최대 6개만 확인했습니다.');
      for(const result of relevant.slice(0,6)){
        if(visited.has(result.url))continue;visited.add(result.url);
        const u=new URL(result.url),source={creator:u.hostname,title:result.title,url:result.url,kind:'discovered',requestedEpisode:episode.episode,reason:''};sources.push(source);
        try{
          if(naverPostUrl(result.url)){
            const post=await loadNaverPost(result.url,url=>htmlAt(url,fetcher)),match=matchPublicTitle(post.title,subject,episode.episode,aliases);
            if(match==='none'){source.reason='본문의 작품·시즌·화가 요청과 달라 제외했습니다.';continue;}
            const found=naverCandidates(post,episode,subject,u.pathname.split('/')[1],trustedTitle&&!episode.seasonConflict?match:'review');candidates.push(...found);source.reason=found.length?`첨부 후보 ${found.length}개`:'지원하는 공개 첨부 없음 · 원문을 확인해 주세요.';
          }else if(/^[a-z0-9-]+\.(?:tistory|blogspot)\.com$/.test(u.hostname)){
            const html=await htmlAt(result.url,fetcher),pageTitle=articleTitle(html)||(u.hostname.endsWith('.blogspot.com')?plain(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1]||''):''),match=matchPublicTitle(pageTitle,subject,episode.episode,aliases);
            if(match==='none'){source.reason='본문의 작품·시즌·화가 요청과 달라 제외했습니다.';continue;}
            if(u.hostname.endsWith('.blogspot.com')){
              const drives=[...new Set(anchors(html).map(a=>a.attrs.href).filter(driveFileUrl))];
              const exactPost=matchPost(pageTitle,subject,episode.episode)==='exact';
              for(const downloadUrl of drives)candidates.push({id:downloadUrl,subject,title:pageTitle,season:episode.season,episode:episode.episode,creator:u.hostname,sourceUrl:result.url,downloadUrl,requireEpisode:!exactPost,match:trustedTitle&&!episode.seasonConflict&&drives.length===1&&exactPost?match:'review'});
              source.reason=drives.length?`첨부 후보 ${drives.length}개`:'지원하는 공개 첨부 없음 · 원문을 확인해 주세요.';continue;
            }
            const files=attachments(html).filter(f=>(isSpecial(subject)||!isSpecial(/\.(zip|7z|rar)$/i.test(f.name)?withoutMixedSpecials(f.name):f.name))&&(/\.(zip|7z|rar)$/i.test(f.name)||filenameEpisode(f.name)===null||filenameEpisode(f.name)===episode.episode));
            for(const f of files)candidates.push({id:`${result.url}#file=${encodeURIComponent(f.name)}`,provider:'tistory',subject,title:pageTitle,pageTitle,season:episode.season,episode:episode.episode,creator:u.hostname,sourceUrl:result.url,attachmentName:f.name,downloadUrl:f.url,requireEpisode:matchPost(pageTitle,subject,episode.episode)!=='exact',match:trustedTitle&&!episode.seasonConflict&&files.length===1?attachmentMatch(f.name,pageTitle,subject,episode.episode,match):'review'});
            source.reason=files.length?`첨부 후보 ${files.length}개`:'지원하는 공개 첨부 없음 · 원문을 확인해 주세요.';
          }else{source.reason='자동 가져오기 미지원 · 원문에서 파일을 받아 직접 열어주세요.';}
        }catch(e){source.reason=e.message;issues.push(`${u.hostname}: ${e.message}`);failures++;options.onStatus?.(`${u.hostname} 연결 실패 · 다음 출처 확인 중…`);}
      }
      if(candidates.some(c=>c.match==='exact'))break publicQueries;
    }
  }
  const unique=[...new Map(candidates.map(c=>[c.id,c])).values()];
  return {status:unique.length?(unique.some(c=>c.match==='exact')?'found':'review'):failures?'error':sources.some(s=>s.kind==='discovered')?'unsupported':'not-found',episode,candidates:unique,sources,issues,error:failures&&!unique.length?issues.join('\n'):'',partial:!!failures,searchedWeb:true};
}
// 자막 파일 4MB. 압축 묶음(폰트가 함께 든 여러 화 묶음 등)은 32MB까지 받고, 풀어낸 자막에는 4MB 제한을 그대로 둔다.
const SUBTITLE_LIMIT=4*1024*1024,ARCHIVE_LIMIT=32*1024*1024;
const plainSize=bytes=>{if(bytes.length>SUBTITLE_LIMIT)throw Error('자막 파일은 4MB 이하만 지원합니다.');return bytes;};
async function bytesLimited(response,limit=SUBTITLE_LIMIT) {
  const message=limit>SUBTITLE_LIMIT?'압축 파일은 32MB 이하만 지원합니다.':'자막 파일은 4MB 이하만 지원합니다.';
  if(Number(response.headers.get('content-length'))>limit)throw Error(message);
  if(!response.body)return new Uint8Array();const reader=response.body.getReader(),chunks=[];let length=0;
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>limit){await reader.cancel();throw Error(message);}chunks.push(value);}
  const out=new Uint8Array(length);let at=0;for(const c of chunks){out.set(c,at);at+=c.length;}return out;
}
export async function downloadSubtitle(candidate,fetcher=fetch,options={}) {
  if(candidate.provider==='arca'){
    if(!isArcaPost(candidate.sourceUrl))throw Error('아카라이브 글 주소를 확인해 주세요.');
    const found=extractArcaSubtitle(await arcaHtml(candidate.sourceUrl,fetcher,options));
    if(!found)throw Error('아카라이브 글에서 자막연동기 머리 줄(#ReAnime-자막연동기 …)을 찾지 못했습니다.');
    if(found.error)throw Error(found.error);
    if(found.header.episode!==Number(candidate.episode)||!sameTitle(found.header.title,candidate.subject))throw Error('아카라이브 글의 작품·화 정보가 바뀌었습니다. 다시 검색해 주세요.');
    return {bytes:new TextEncoder().encode(found.text),format:found.format,filename:`${found.header.title} Episode ${found.header.episode}.${found.format}`};
  }
  const zipOptions={allowSpecial:isSpecial(candidate.subject||''),requireEpisode:!!candidate.requireEpisode};
  if(candidate.provider==='direct-file'){
    const url=new URL(candidate.downloadUrl);if(!directFileHost(url.hostname))throw Error('지원하지 않는 첨부 서버입니다.');
    const name=decodeURIComponent(url.pathname.split('/').at(-1));if(!/\.(zip|7z|rar|srt|smi|vtt|ass)$/i.test(name))throw Error('지원하는 자막 파일 링크를 입력해 주세요.');
    if(!zipOptions.allowSpecial&&isSpecial(/\.(zip|7z|rar)$/i.test(name)?withoutMixedSpecials(name):name))throw Error('TV판 요청에는 OVA·특별편 자막을 적용하지 않습니다.');
    const ep=filenameEpisode(name);if(!/\.(zip|7z|rar)$/i.test(name)&&ep!==null&&ep!==candidate.episode)throw Error('첨부 파일의 화 정보가 요청과 다릅니다.');
    const response=await request(url.href,fetcher),bytes=await bytesLimited(response,ARCHIVE_LIMIT);if(/text\/html/i.test(response.headers.get('content-type')||''))throw Error('자막 대신 HTML 응답을 받았습니다.');
    if(isArchive(name,bytes))return extractSubtitle(bytes,candidate.episode,zipOptions);
    return {bytes:plainSize(bytes),format:name.split('.').at(-1).toLowerCase(),filename:name};
  }
  if(candidate.provider==='naver'){
    const post=await loadNaverPost(candidate.sourceUrl,url=>htmlAt(url,fetcher));
    if(post.title!==candidate.pageTitle)throw Error('첨부 글의 제목이 변경되었습니다. 다시 검색해 주세요.');
    const files=post.files.filter(f=>f.name===candidate.attachmentName);if(files.length!==1)throw Error('첨부 파일이 변경되었습니다. 다시 검색해 주세요.');
    if(!zipOptions.allowSpecial&&isSpecial(/\.(zip|7z|rar)$/i.test(files[0].name)?withoutMixedSpecials(files[0].name):files[0].name))throw Error('TV판 요청에는 OVA·특별편 자막을 적용하지 않습니다.');
    const response=await request(files[0].url,fetcher),bytes=await bytesLimited(response,ARCHIVE_LIMIT);
    if(/text\/html/i.test(response.headers.get('content-type')||''))throw Error('자막 대신 HTML 응답을 받았습니다.');
    if(isArchive(files[0].name,bytes))return extractSubtitle(bytes,candidate.episode,zipOptions);
    const ep=filenameEpisode(files[0].name);if(ep!==null&&ep!==candidate.episode)throw Error('첨부 파일의 화 정보가 요청과 다릅니다.');
    return {bytes:plainSize(bytes),format:files[0].name.split('.').at(-1).toLowerCase(),filename:files[0].name};
  }
  if(candidate.provider==='tistory'){
    const source=new URL(candidate.sourceUrl);if(!/^[a-z0-9-]+\.tistory\.com$/.test(source.hostname))throw Error('티스토리 원문 주소를 확인해 주세요.');
    const html=await htmlAt(source.href,fetcher);
    if(candidate.pageTitle?articleTitle(html)!==candidate.pageTitle:matchPost(articleTitle(html),candidate.subject,candidate.episode)==='none')throw Error('첨부 글의 작품/화 정보가 요청과 다릅니다.');
    const files=attachments(html).filter(f=>f.name===candidate.attachmentName);if(files.length!==1)throw Error('첨부 파일이 변경되었습니다. 다시 검색해 주세요.');
    const response=await request(files[0].url,fetcher),bytes=await bytesLimited(response,ARCHIVE_LIMIT);
    if(/text\/html/i.test(response.headers.get('content-type')||''))throw Error('자막 대신 HTML 응답을 받았습니다.');
    const wanted=candidate.sourceEpisode??candidate.episode;
    if(isArchive(files[0].name,bytes))return extractSubtitle(bytes,wanted,zipOptions);
    const ep=filenameEpisode(files[0].name);if(ep!==null&&ep!==wanted)throw Error('첨부 파일의 화 정보가 요청과 다릅니다.');
    return {bytes:plainSize(bytes),format:files[0].name.split('.').at(-1).toLowerCase(),filename:files[0].name};
  }
  const u=new URL(candidate.downloadUrl);if(u.hostname!=='drive.google.com')throw Error('공개 Google Drive 단일 파일만 자동 다운로드합니다.');
  const id=u.pathname.match(/\/file\/d\/([\w-]+)/)?.[1]||u.searchParams.get('id');if(!id||!/^[\w-]+$/.test(id))throw Error('파일 주소가 올바르지 않습니다.');
  let response=await request(`https://drive.google.com/uc?export=download&id=${id}`,fetcher),bytes=await bytesLimited(response,ARCHIVE_LIMIT);
  if(/text\/html/i.test(response.headers.get('content-type')||'')) {
    const html=new TextDecoder().decode(bytes),form=html.match(/<form\b[^>]*action=["']([^"']+)["'][^>]*>([\s\S]*?)<\/form>/i);
    if(!form||!form[1].startsWith('https://drive.usercontent.google.com/download'))throw Error('공개 자막 파일을 받지 못했습니다. 로그인 필요 여부를 원문에서 확인하세요.');
    const target=new URL(entities(form[1]));
    for(const input of form[2].match(/<input\b[^>]*>/gi)||[]) {const name=input.match(/name=["']([^"']*)["']/i)?.[1],value=input.match(/value=["']([^"']*)["']/i)?.[1];if(name&&['id','export','confirm','uuid'].includes(name))target.searchParams.set(name,entities(value||''));}
    if(target.searchParams.get('id')!==id)throw Error('다운로드 파일 정보가 일치하지 않습니다.');
    response=await request(target.href,fetcher);bytes=await bytesLimited(response,ARCHIVE_LIMIT);
    if(/text\/html/i.test(response.headers.get('content-type')||''))throw Error('공개 자막 파일을 받지 못했습니다. 원문에서 파일을 확인하세요.');
  }
  const disposition=response.headers.get('content-disposition')||'';
  if(/\.(zip|7z|rar)\b/i.test(disposition)||isArchive("",bytes))return extractSubtitle(bytes,candidate.episode,zipOptions);
  if(/\.(rar)\b/i.test(disposition))throw Error('미지원 압축 형식입니다. 압축을 풀고 자막 파일을 열어주세요.');
  const format=disposition.match(/\.(smi|srt|ass|vtt)\b/i)?.[1]||'';
  return {bytes:plainSize(bytes),format};
}
