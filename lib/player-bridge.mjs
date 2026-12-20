// MAIN 문맥으로 전달하므로 외부 변수나 import를 참조하지 않는다.
// mode: 'probe'  → 플레이어 자막 목록에서 언어별 트랙(tracks)과 전체 목록(list, 메뉴 순서·위치 포함)을 돌려준다(플레이어 상태는 바꾸지 않음).
//       'source' → 번역 원본 트랙(preferred 순서: 기본 일본어 → 영어)을 켜고 정보를 돌려준다.
//       'english'→ 이전 버전 호환용. 'source'와 같지만 영어만 사용한다.
//       'off'    → 확장이 켠 원본 트랙(expectedUrl)을 끈다.
export async function controlNativeSubtitles(mode,expectedUrl='',preferred=['ja','en']) {
  const patterns={
    ko:/korean|한국어|한글|\bko(?:r|-kr)?\b/i,
    ja:/japanese|日本語|\bja(?:p|pn|-jp)?\b|\bjpn\b/i,
    en:/english|\beng?\b/i
  };
  const label=t=>String(t?.name||t?.html||'');
  // "English (Japanese signs)"처럼 여러 언어명이 섞이면 이름 앞쪽에 나온 언어를 트랙 언어로 본다.
  const languageOf=t=>{const name=label(t);let found='',at=Infinity;for(const [code,re]of Object.entries(patterns)){const m=name.match(re);if(m&&m.index<at){found=code;at=m.index;}}return found;};
  const readable=t=>/^(ass|ssa|srt|vtt)$/i.test(t.format||'ass');
  const score=t=>{const name=label(t);return (/full|dialog/i.test(name)?100:0)+(/signs|songs|forced/i.test(name)?-100:0)+(/dubtitle/i.test(name)?-20:0)+(t.default?1:0);};
  const info=(t,language)=>({url:t.url,language:label(t),lang:language,format:(t.format||'ass').toLowerCase().replace(/^ssa$/,'ass')});
  const plain=v=>String(v||'').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,100);
  const art=globalThis.Artplayer?.instances?.find(a=>a.video?.isConnected);
  const setting=art?.option?.settings?.find(s=>Array.isArray(s.selector)&&s.selector.some(t=>t.url&&languageOf(t)));
  if(mode==='probe') {
    // 언어 이름이 없는 자막만 있어도 위치는 보여줄 수 있게 메뉴 이름으로 한 번 더 찾는다(화질 메뉴는 제외).
    const menu=setting||art?.option?.settings?.find(s=>Array.isArray(s.selector)&&/sub|caption|자막/i.test(`${s.name||''} ${plain(s.html)}`)&&s.selector.some(t=>t.url));
    // position은 '끄기' 항목까지 포함해 메뉴에 보이는 순서(1부터)다.
    const list=(menu?.selector||[]).map((t,i)=>({t,i})).filter(({t})=>t.url).map(({t,i})=>{let file='',host='';try{const u=new URL(t.url,location.href);host=u.hostname;file=decodeURIComponent(u.pathname.split('/').at(-1)||'').slice(0,120);}catch{}
      return {position:i+1,total:menu.selector.length,menu:plain(menu.html||menu.name),label:plain(label(t)),lang:languageOf(t),format:String(t.format||'ass').toLowerCase(),host,file};});
    if(!setting)return {ready:!!art,tracks:{},list};
    const tracks={};
    for(const code of Object.keys(patterns)){
      const best=setting.selector.filter(t=>t.url&&readable(t)&&languageOf(t)===code).sort((a,b)=>score(b)-score(a))[0];
      if(best)tracks[code]={...info(best,code),position:setting.selector.indexOf(best)+1};
    }
    return {ready:true,tracks,list};
  }
  if(!setting||typeof setting.onSelect!=='function')throw Error('플레이어의 자막 선택 메뉴를 읽지 못했습니다. 재생 페이지를 새로고침해 주세요.');
  if(mode==='off') {
    if(!setting.selector.some(t=>t.url===expectedUrl&&t.default))return null;
    const off=setting.selector.find(t=>t.name==='off');if(!off)return null;
    const text=await setting.onSelect.call(art,off);setting.tooltip=text;
    return null;
  }
  if(mode==='english')preferred=['en'];
  else if(mode!=='source')throw Error('지원하지 않는 자막 제어입니다.');
  for(const code of preferred){
    const track=setting.selector.filter(t=>t.url&&readable(t)&&languageOf(t)===code).sort((a,b)=>score(b)-score(a))[0];
    if(!track)continue;
    const text=await setting.onSelect.call(art,track);setting.tooltip=text;
    return info(track,code);
  }
  throw Error('번역할 수 있는 일본어·영어 텍스트 자막 트랙이 없습니다.');
}
