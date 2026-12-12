import {isArcaPost,isArcaBoardPage,ARCA_BOARD,readArcaDocument,blockedPage} from './arca.mjs';
// 백그라운드 요청이 보안 확인에 막히면 보이지 않는 탭으로 같은 주소를 연다(아카라이브 주소만).
let queue=Promise.resolve();
export function readArcaViaTab(url,{api=chrome,delay=ms=>new Promise(r=>setTimeout(r,ms))}={}) {
  const job=queue.catch(()=>{}).then(async()=>{
    const u=new URL(url),board=new URL(ARCA_BOARD);
    if(u.origin!==board.origin||!(isArcaBoardPage(u.href)||isArcaPost(u.href)))throw Error('허용되지 않은 아카라이브 주소입니다.');
    const tab=await api.tabs.create({url:u.href,active:false});
    try{
      for(let n=0;n<40;n++){
        await delay(500);
        let doc;try{doc=(await api.scripting.executeScript({target:{tabId:tab.id},func:readArcaDocument}))[0]?.result;}catch{continue;}
        if(!doc?.ready)continue;
        if(new URL(doc.url).origin!==board.origin)throw Error('아카라이브 탭이 다른 사이트로 이동했습니다.');
        if(blockedPage(doc.html))continue;
        return doc.html;
      }
      throw Error('아카라이브 보안 확인이 필요합니다. 브라우저에서 arca.live를 한 번 열어 확인한 뒤 다시 검색해 주세요.');
    }finally{await api.tabs.remove(tab.id).catch(()=>{});}
  });queue=job;return job;
}
