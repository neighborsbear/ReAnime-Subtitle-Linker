// 확장이 생성한 검색 탭에만 주입한다. 계정 메뉴나 검색 기록은 읽지 않는다.
export function readGoogleResults(query) {
  const url=new URL(location.href);
  if(url.href==='about:blank')return {status:'waiting'};
  if(url.hostname==='consent.google.com'||url.pathname.startsWith('/sorry/'))return {status:'blocked',message:'구글 검색 확인이 필요합니다. 직접 검색 링크에서 확인해 주세요.'};
  if(url.origin!=='https://www.google.com'||url.pathname!=='/search'||url.searchParams.get('q')!==query)return {status:'moved'};
  if(document.querySelector('#captcha-form,form[action*="/sorry/"],iframe[src*="recaptcha"]'))return {status:'blocked',message:'구글이 자동 검색을 제한했습니다. 직접 검색 링크에서 확인해 주세요.'};
  const results=[];
  for(const heading of document.querySelectorAll('#rso a h3')){
    const anchor=heading.closest('a');let target;try{target=new URL(anchor.href);if(target.origin===url.origin&&target.pathname==='/url')target=new URL(target.searchParams.get('q')||target.searchParams.get('url'));}catch{continue;}
    if(!['http:','https:'].includes(target.protocol)||target.username||target.password||/(?:^|\.)google\.com$/.test(target.hostname))continue;
    const title=heading.textContent.trim(),snippet=heading.closest('.MjjYud')?.querySelector('.VwiC3b')?.textContent?.trim()||'';
    if(title)results.push({url:target.href,title:title.slice(0,500),snippet:snippet.slice(0,1000)});
  }
  if(results.length)return {status:'ready',results:results.filter((r,i)=>results.findIndex(x=>x.url===r.url)===i).slice(0,20)};
  const main=document.querySelector('#search')?.textContent||'';
  if(/did not match any documents|검색어와 일치하는 문서가 없습니다|검색결과가 없습니다/i.test(main))return {status:'ready',results:[]};
  return {status:'waiting'};
}

let queue=Promise.resolve();
export function searchGoogle(url,{api=chrome,isCurrent=()=>true,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}) {
  const job=queue.catch(()=>{}).then(async()=>{
    const expected=new URL(url);
    if(expected.origin!=='https://www.google.com'||expected.pathname!=='/search')throw Error('허용되지 않은 구글 검색 주소입니다.');
    if(!isCurrent())throw Error('작품이 바뀌어 구글 검색을 취소했습니다.');
    const tab=await api.tabs.create({url,active:false});let owned=true,previous='';
    try{
      for(let n=0;n<40;n++){
        if(!isCurrent())throw Error('작품이 바뀌어 구글 검색을 취소했습니다.');
        const current=await api.tabs.get(tab.id),actual=current.url||current.pendingUrl;
        if(actual==='about:blank'){await delay(500);continue;}
        if(actual&&actual!==url){
          const u=new URL(actual);
          if(u.hostname==='consent.google.com'||u.hostname==='www.google.com'&&u.pathname.startsWith('/sorry/'))throw Error('구글 검색 확인이 필요합니다. 직접 검색 링크에서 확인해 주세요.');
          if(u.origin!==expected.origin||u.pathname!==expected.pathname||u.searchParams.get('q')!==expected.searchParams.get('q')){owned=false;throw Error('검색 탭이 다른 페이지로 이동해 자동 검색을 중단했습니다.');}
        }
        let result;
        try{result=(await api.scripting.executeScript({target:{tabId:tab.id},func:readGoogleResults,args:[expected.searchParams.get('q')]}))[0]?.result;}
        catch{if(n===39)throw Error('구글 검색 페이지 접근 권한을 확인해 주세요. 확장 새로고침 후 다시 검색하세요.');}
        if(result?.status==='ready'){
          const signature=JSON.stringify(result.results);
          if(signature===previous||!result.results.length)return result.results;
          previous=signature;
        }
        if(result?.status==='blocked')throw Error(result.message);
        if(result?.status==='moved'){owned=false;throw Error('검색 탭이 다른 페이지로 이동해 자동 검색을 중단했습니다.');}
        await delay(500);
      }
      throw Error('구글 검색 결과를 읽지 못했습니다. 직접 검색 링크에서 확인해 주세요.');
    }finally{
      if(owned){const current=await api.tabs.get(tab.id).catch(()=>null);let u;try{u=new URL(current?.url||current?.pendingUrl);}catch{}
        const same=u&&(u.origin===expected.origin&&u.pathname===expected.pathname&&u.searchParams.get('q')===expected.searchParams.get('q')||u.hostname==='consent.google.com'||u.hostname==='www.google.com'&&u.pathname.startsWith('/sorry/'));
        if(current&&!current.active&&same)await api.tabs.remove(tab.id).catch(()=>{});
      }
    }
  });queue=job;return job;
}
