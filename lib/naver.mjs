import {entities} from './subtitles.mjs';
const attrs=tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(m=>[m[1].toLowerCase(),entities(m[2])]));
export function naverPostUrl(value) {
  try {const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||!['blog.naver.com','m.blog.naver.com'].includes(u.hostname)||u.username||u.password||u.port)return null;
    const path=u.pathname.split('/').filter(Boolean),id=u.searchParams.get('blogId')||path[0],log=u.searchParams.get('logNo')||path[1];
    return /^[a-z0-9_-]+$/i.test(id||'')&&/^\d+$/.test(log||'')?`https://blog.naver.com/${id}/${log}`:null;
  }catch{return null;}
}
export function naverFileUrl(value) {
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['download.blog.naver.com','blogfiles.pstatic.net'].includes(u.hostname)?u.href:null;}catch{return null;}
}
function jsString(value) {
  return value.replace(/\\(u[\da-f]{4}|x[\da-f]{2}|[\\'"/nrt])/gi,(_,v)=>v[0]==='u'||v[0]==='x'?String.fromCharCode(parseInt(v.slice(1),16)):({n:'\n',r:'\r',t:'\t'}[v]??v));
}
export async function loadNaverPost(value,readHtml) {
  const url=naverPostUrl(value);if(!url)throw Error('네이버 블로그 글 주소를 확인해 주세요.');
  let html=await readHtml(url);
  const frames=[...html.matchAll(/<iframe\b[^>]*>/gi)].map(m=>attrs(m[0]).src).filter(Boolean);
  if(frames.length){const frame=frames.map(s=>{try{return new URL(s,url).href;}catch{return '';}}).find(s=>naverPostUrl(s)===url);if(!frame)throw Error('같은 네이버 글의 본문을 확인하지 못했습니다.');html=await readHtml(frame);}
  const title=[...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>attrs(m[0])).find(a=>a.property==='og:title')?.content;
  if(!title)throw Error('네이버 본문을 읽지 못했습니다. 비공개·접근 제한 여부를 원문에서 확인해 주세요.');
  const files=[];
  const add=(name,url)=>{url=naverFileUrl(url);if(url&&typeof name==='string'&&/\.(zip|7z|rar|srt|smi|vtt|ass)$/i.test(name))files.push({name,url});};
  for(const match of html.matchAll(/aPostFiles\[\d+\]\s*=\s*JSON\.parse\(\s*'((?:\\.|[^'\\])*)'/g)){
    try{const rows=JSON.parse(jsString(match[1]));for(const row of Array.isArray(rows)?rows:[]){if(row.maliciousCodeYn==='true'||row.punishType&&row.punishType!=='0')continue;let name=row.encodedAttachFileName||'';try{name=decodeURIComponent(name);}catch{}add(name,row.encodedAttachFileUrl);}}catch{}
  }
  for(const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){
    const a=attrs(match[1]);if(!naverFileUrl(a.href))continue;let name=a.download||match[2].replace(/<[^>]+>/g,'').trim();if(!/\.(zip|7z|rar|srt|smi|vtt|ass)$/i.test(name)){try{name=decodeURIComponent(new URL(a.href).pathname.split('/').at(-1));}catch{}}add(name,a.href);
  }
  const unique=new Map();
  for(const f of files){const u=new URL(f.url);
    // 같은 첨부의 JSON과 본문 링크는 다운로드 서명만 다를 수 있다.
    if(u.hostname==='download.blog.naver.com')u.pathname=u.pathname.replace(/^\/open\/[^/]+\/(?=[^/]+\/[^/]+$)/,'/open/');
    const key=f.name+'|'+u.href;if(!unique.has(key))unique.set(key,f);
  }
  return {url,title,files:[...unique.values()]};
}
export async function findNaverPosts(value,subject,matchTitle,readHtml) {
  const canonical=naverPostUrl(value);if(!canonical)throw Error('네이버 글 주소를 확인해 주세요.');
  const id=new URL(canonical).pathname.split('/')[1],search=new URL('https://blog.naver.com/PostSearchList.naver');search.searchParams.set('blogId',id);search.searchParams.set('SearchText',subject);
  const issues=[];
  try{const post=await loadNaverPost(canonical,readHtml);if(matchTitle(post.title)!=='none')return {posts:[post],issues,partial:false,searchUrl:search.href};}catch(e){issues.push(e.message);}
  const queue=[search.href],visited=new Set(),found=new Set();
  while(queue.length&&visited.size<5){const url=queue.shift();if(visited.has(url))continue;visited.add(url);const html=await readHtml(url);
    for(const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){const a=attrs(m[1]);let link;try{link=new URL(a.href,url);}catch{continue;}
      const post=naverPostUrl(link.href),title=entities(m[2].replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
      if(post&&new URL(post).pathname.split('/')[1]===id&&matchTitle(title)!=='none')found.add(post);
      if(link.origin===search.origin&&link.pathname===search.pathname&&link.searchParams.get('blogId')===id&&link.searchParams.get('SearchText')===subject&&/^[1-9]\d*$/.test(link.searchParams.get('currentPage')||link.searchParams.get('page')||'')&&!visited.has(link.href)&&!queue.includes(link.href))queue.push(link.href);
    }
    if(found.size)break;
  }
  const posts=[];for(const url of [...found].slice(0,6)){try{const p=await loadNaverPost(url,readHtml);if(matchTitle(p.title)!=='none')posts.push(p);}catch(e){issues.push(e.message);}}
  return {posts,issues,partial:!!issues.length||found.size>6||!found.size&&queue.length>0,searchUrl:search.href};
}
