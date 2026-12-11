import {entities} from './subtitles.mjs';
import {naverPostUrl} from './naver.mjs';
const attrs=tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(m=>[m[1].toLowerCase(),entities(m[2])]));
const clean=s=>entities(s.replace(/<[^>]+>/g,' ')).replace(/\s+/g,' ').trim();
export async function koreanTitles(episode,readJson,catalog=[]) {
  const normalize=s=>String(s).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
  const known=[episode.title,...episode.aliases||[]].filter(t=>/[가-힣]/.test(t));if(known.length)return [...new Set(known)].slice(0,2);
  const aliases=[episode.title,...episode.aliases||[]];
  const native=aliases.find(t=>/[ぁ-んァ-ヶ]/.test(t))||aliases.find(t=>/[一-龯]/.test(t));
  // 원제 조회가 실패해도 대표 제목을 반드시 조회한다. 여러 한자권 별칭이 영문 원제를 밀어내지 않게 한다.
  const titles=[...new Set([native,episode.title].filter(Boolean))];
  const jobs=titles.map(term=>({term,suffix:''}));
  for(const title of titles){const t=title.normalize('NFKC');
    const numbered=t.match(/^(.*?)\s*(?:(?:season|시즌)\s*(\d+)|(\d+)(?:st|nd|rd|th)\s+season|第?\s*(\d+)\s*期)\s*$/i);
    const marked=t.match(/^(.*?)(?:\s+|(?<=[ぁ-んァ-ヶ一-龯]))([A-Z]|[IVX]{2,4}|[0-9]+)$/);
    if(numbered)jobs.push({term:numbered[1].trim(),suffix:`${numbered[2]||numbered[3]||numbered[4]}기`});
    else if(marked)jobs.push({term:marked[1].trim(),suffix:marked[2]});
  }
  for(const {term,suffix} of jobs){
    const url=new URL('https://www.wikidata.org/w/api.php');for(const [k,v]of Object.entries({action:'wbsearchentities',search:term,language:/[ぁ-んァ-ヶ一-龯]/.test(term)?'ja':'en',uselang:'ko',format:'json',limit:'5'}))url.searchParams.set(k,v);
    const data=await readJson(url.href);if(!Array.isArray(data.search))throw Error('다른 언어의 작품 제목을 조회하지 못했습니다.');
    const names=data.search.filter(r=>normalize(r.match?.text||'')===normalize(term)&&r.display?.label?.language==='ko'&&/[가-힣]/.test(r.display.label.value)).map(r=>r.display.label.value.replace(/\s*\((?:애니메이션|만화|소설)\)\s*$/,''));
    const matches=names.filter((name,index)=>names.findIndex(other=>normalize(other)===normalize(name))===index);
    // 다른 동명 작품의 한국어 이름이 섞이면 작품 일치를 확정하지 않는다.
    if(matches.length===1)return [matches[0]+(suffix?` ${suffix}`:'')];
    const confirmed=matches.map(t=>t+(suffix?` ${suffix}`:'')).filter(t=>catalog.some(a=>normalize(a.subject)===normalize(t)));
    if(confirmed.length===1)return confirmed;
  }
  return [];
}
export function publicSearchUrl(subject,episode,broad=false) {
  const query=`${subject.replace(/["\r\n]/g,' ').trim()} ${broad?'':`${episode.episode}화 `}자막`;
  return 'https://www.google.com/search?hl=ko&q='+encodeURIComponent(query);
}
export function parsePublicResults(html) {
  if(/captcha-form|recaptcha|\/sorry\/|unusual traffic/i.test(html))throw Error('구글이 자동 검색을 제한했습니다. 검색 페이지에서 직접 확인해 주세요.');
  const results=[];
  for(const m of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)){
    const a=attrs(m[1]),heading=m[2].match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i);if(!heading)continue;
    try{let u=new URL(a.href,'https://www.google.com');if(u.origin==='https://www.google.com'&&u.pathname==='/url')u=new URL(u.searchParams.get('q')||u.searchParams.get('url'));
      if(!['https:','http:'].includes(u.protocol)||u.username||u.password)continue;
      if(/(?:^|\.)google\.com$/.test(u.hostname))continue;
      results.push({url:naverPostUrl(u.href)||u.href,title:clean(heading[1])});
    }catch{}
  }
  if(!results.length&&!/did not match any documents|검색어와 일치하는 문서가 없습니다|검색결과가 없습니다/i.test(html))throw Error('구글 검색 결과를 읽지 못했습니다. 검색 페이지에서 직접 확인해 주세요.');
  return results.filter((r,i)=>results.findIndex(x=>x.url===r.url)===i);
}
