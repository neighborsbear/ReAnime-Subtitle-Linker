import {parseSubtitle} from './lib/subtitles.mjs';
import {prepareSubtitleFiles} from './lib/batch.mjs';
import {translateCues} from './lib/translation.mjs';
import {isTranslation,needsSearchReview} from './lib/state.mjs';
import {ensureEngine} from './lib/update.mjs';
import {checkForUpdate,getUpdateInfo} from './lib/update-check.mjs';
import {probeSubtitleTracks,fetchSubtitleBytes,fetchHlsSubtitle,diagnoseFrame,readCueTrack,sortTracks,LANGUAGE_NAMES,looksLikeSubtitle,guessLanguage,formatOfText,bytesFromBase64,textFromBytes,toSrt,fileName} from './lib/extract.mjs';
const $=id=>document.getElementById(id);let pageUrl='',tabId=null,state=null,busy=false,editing=false,lastCandidateKey='',lastSourcesKey='';
const messages={'identity-unresolved':'한국어 작품명을 확정하지 못했습니다. 작품 정보를 수정해 주세요',idle:'자막 대기 중',searching:'한국어 자막 찾는 중…',ready:'한국어 자막 적용됨',review:'작품·화가 맞는 후보를 직접 선택해 주세요','anime-not-found':'작품이 자막 목록에 없어 제작자 출처를 조회하지 못했습니다','source-not-found':'작품은 찾았지만 등록된 자막 제작자가 없습니다','not-found':'확인한 출처에서 해당 화의 자막을 찾지 못했습니다',unsupported:'자동으로 가져오지 못한 출처가 있습니다. 아래 안내를 확인해 주세요.',error:'검색에 실패했습니다. 아래 출처와 실패 이유를 확인해 주세요.'};
// 플레이어 자막 메뉴에서의 위치를 글로 적는다.
const trackPlace=t=>`${t.menu?`'${t.menu}' `:'자막 '}메뉴 위에서 ${t.position}번째 (전체 ${t.total}개) · ${t.label||'이름 없음'}`;
function error(text){$('error').textContent=text||'';$('error').hidden=!text;}
function show(s){
  if(!s)return;const previous=state;state=s;
  if(s.engineVersion){document.querySelector('.version').textContent=`v${s.engineVersion}`;document.querySelector('.version').title='현재 실행 중인 검색 엔진 버전';}
  $('episodeTitle').textContent=s.episode?`${s.episode.resolvedTitle||s.episode.title} · ${s.episode.episode}화`:'ReAnime에서 회차를 선택해 주세요.';
  const searchTitle=(s.episode?.resolvedTitle||s.episode?.title||'').trim(),searchEpisode=Number(s.episode?.episode);
  const offerSearch=!!searchTitle&&Number.isFinite(searchEpisode)&&searchEpisode>0&&(isTranslation(s.selection)||!s.cueCount&&['identity-unresolved','anime-not-found','source-not-found','not-found','unsupported','error','review'].includes(s.status));
  $('webSearchSection').hidden=!offerSearch;
  if(offerSearch){const query=`${searchTitle} ${searchEpisode}화 자막`,url=new URL('https://www.google.com/search');url.searchParams.set('q',query);$('webSearch').href=url.href;$('webSearchQuery').textContent=query;}
  else{$('webSearch').removeAttribute('href');$('webSearchQuery').textContent='';}
  $('status').textContent=s.progress||messages[s.status]||s.status;$('status').dataset.status=s.status;$('playerWarning').hidden=!!s.playerReady||!s.episode;
  if(s.status==='ready')$('status').textContent=!s.playerReady?'한국어 자막 준비됨 · 플레이어 연결 필요':s.enabled?'한국어 자막 적용됨':'한국어 자막 표시 꺼짐';
  const review=needsSearchReview(s),wasReview=previous&&needsSearchReview(previous);
  $('selectionHeading').textContent=review?'직접 확인할 자막·출처':'다른 자막 불러오기';
  $('selectionCard').classList.toggle('needs-review',review);$('reviewHint').hidden=!review;$('reviewFile').hidden=!review;
  $('reviewHint').textContent=`${searchTitle} · ${searchEpisode}화 — 자동 적용하지 못했습니다. ${s.candidates?.length?'후보의 작품·시즌·화를 확인한 뒤 적용하세요.':'아래 원문과 검색 링크에서 직접 확인할 수 있습니다. 자막이 없다는 뜻은 아닙니다.'}`;
  $('candidateControls').hidden=review&&!s.candidates?.length;
  const sourceHost=$(review?'reviewSources':'diagnosticSources');if($('sourceInfo').parentElement!==sourceHost)sourceHost.append($('sourceInfo'));
  if(review){if($('panel-subtitles').firstElementChild!==$('selectionCard'))$('panel-subtitles').prepend($('selectionCard'));}
  else if($('selectionCard').previousElementSibling!==document.querySelector('.current-card'))document.querySelector('.current-card').after($('selectionCard'));
  if(review&&(!wasReview||previous?.requestId!==s.requestId||previous?.episode?.key!==s.episode?.key)){selectTab($('tab-subtitles'));}
  if(review&&s.status==='ready')$('status').textContent='기존 자막 유지 중 · 새 검색 결과를 직접 확인해 주세요';
  $('connectionHint').hidden=s.siteConnected!==false;
  if(s.error!==previous?.error||s.episode?.key!==previous?.episode?.key)error(s.error);
  $('current').textContent=s.selection?`${s.selection.title} · ${s.selection.creator}`:'불러온 자막 없음';
  const place=s.selection?.native&&s.selection.location;$('nativePlace').hidden=!place;$('nativePlace').textContent=place?`플레이어 위치: ${trackPlace(place)}`:'';
  $('removeLocal').hidden=!s.selection?.id?.startsWith('local:')||isTranslation(s.selection);
  const safeSource=/^https:\/\/[a-z0-9.-]+\//i.test(s.selection?.sourceUrl||'');$('source').hidden=!safeSource;if(safeSource)$('source').href=s.selection.sourceUrl;
  if(!editing){$('title').value=s.episode?.title||'';$('season').value=s.episode?.season??'';$('episode').value=s.episode?.episode||1;}
  const key=JSON.stringify(s.candidates||[]);if(key!==lastCandidateKey){lastCandidateKey=key;$('candidates').replaceChildren();for(const c of s.candidates||[]){const option=document.createElement('option');option.value=c.id;option.textContent=`${c.creator} · ${c.title}${c.match==='review'?' · 확인 필요':''}`;$('candidates').append(option);}if(!$('candidates').children.length)$('candidates').append(new Option('검색 결과 없음',''));}
  $('issues').textContent=(s.issues||[]).join('\n');
  showCandidate();
  $('sourceSummary').textContent=s.sources?.length?`확인한 출처 ${s.sources.length}곳`:['anime-not-found','source-not-found'].includes(s.status)?'인터넷 전체에 자막이 없다는 뜻은 아닙니다. 아래에 자막 링크 주소를 입력하거나 내 자막 파일을 열어주세요.':s.status==='searching'?'등록된 출처 확인 중…':'';
  const sourceKey=JSON.stringify(s.sources||[]);if(sourceKey!==lastSourcesKey){lastSourcesKey=sourceKey;$('sources').replaceChildren();
    for(const source of s.sources||[]){let url;try{url=new URL(source.url);}catch{}
      const row=document.createElement('p');
      if(url&&['http:','https:'].includes(url.protocol)&&!url.username&&!url.password){const link=document.createElement('a');link.href=url.href;link.target='_blank';link.rel='noreferrer';link.textContent=`${source.creator} · 원문 열기 ↗`;row.append(link);}else row.append(document.createTextNode(source.creator||'출처'));
      if(source.searchUrl&&source.searchUrl!==source.url){try{const search=new URL(source.searchUrl);if(['http:','https:'].includes(search.protocol)&&!search.username&&!search.password){const link=document.createElement('a');link.href=search.href;link.target='_blank';link.rel='noreferrer';link.textContent='블로그 검색 결과 ↗';link.className='source-search';row.append(link);}}catch{}}
      if(source.viewerUrl){try{const viewer=new URL(source.viewerUrl);if(viewer.protocol==='https:'&&viewer.hostname==='harnenim.github.io'){const link=document.createElement('a');link.href=viewer.href;link.target='_blank';link.rel='noreferrer';link.textContent='WinPNG Viewer로 열기 ↗';link.className='source-search';row.append(link);}}catch{}}
      if(source.title){const title=document.createElement('small');title.textContent=`검색 작품: ${source.title}`;row.append(title);}
      const note=document.createElement('small');note.textContent=source.reason||'원문에서 자막을 확인해 주세요.';row.append(note);
      if(source.latestEpisode){const latest=document.createElement('small');latest.textContent=`등록된 최신 글: ${source.latestEpisode}화 · 검색 대상: ${source.requestedEpisode||s.episode?.episode}화`;row.append(latest);}
      $('sources').append(row);}}
  $('enabled').checked=s.enabled;$('enabled').disabled=!s.cueCount;
  const active=document.activeElement?.id;if(active!=='offset')$('offset').value=s.offset||0;
  if(active!=='scale')$('scale').value=(s.appearance?.scale||1)*100;$('scaleText').value=`${$('scale').value}%`;
  for(const [id,value]of [['positionX',s.appearance?.position?.x??50],['positionY',s.appearance?.position?.y??10]]){if(active!==id)$(id).value=value;$(id+'Text').value=`${$(id).value}%`;$(id).disabled=!s.cueCount;}
  $('resetPosition').disabled=!s.cueCount;
  previewPosition();
  for(const k of ['background','outline','shadow'])$(k).checked=!!s.appearance?.[k];
  for(const k of ['earlier','later','resetOffset','offset','scale','resetScale','background','outline','shadow'])$(k).disabled=!s.cueCount;
  $('replace').disabled=busy||!s.candidates?.length;$('automatic').disabled=busy||!s.episode||s.status==='searching';
  $('automatic').textContent=s.status==='searching'?'자막 검색 중…':'자막 새로 검색';
  $('sourceSearch').disabled=busy||!s.episode;
  $('translationSection').hidden=!s.episode;$('translate').disabled=!s.episode||translationStopping||busy&&!translationController;
  $('translate').checked=!translationStopping&&!!(translationController||s.translationRequested||isTranslation(s.selection)&&s.enabled);
  for(const id of ['openFile','openFolder','removeLocal','nativeFind','reviewFile','search','connect','reloadPage'])$(id).disabled=busy;
  if(previous?.episode?.key!==s.episode?.key){editing=false;$('translationProgress').hidden=true;$('translationProgress').textContent='';$('importStatus').hidden=true;$('nativeList').hidden=true;$('nativeList').replaceChildren();$('nativeStatus').textContent='';}
  if(isTranslation(previous?.selection)&&!isTranslation(s.selection)){$('translationProgress').hidden=true;$('translationProgress').textContent='';}
  if(s.translationRequested&&!translationController&&$('translationProgress').hidden){$('translationProgress').hidden=false;$('translationProgress').textContent='번역이 완료되지 않았습니다. 토글을 껐다 켜면 다시 시작합니다.';}
}
async function send(type,data={}){const response=await chrome.runtime.sendMessage({type,tabId,...data});if(response?.error)throw Error(response.error);return response;}
async function action(type,data={}){if(busy)return;busy=true;error('');try{const r=await send(type,data);if(r?.state)show(r.state);else await refresh();}catch(e){error(e.message);}finally{busy=false;if(state)show(state);}}
async function refresh(){if(busy)return;try{const r=await send('GET_STATE');show(r.state);}catch(e){error(e.message);}}
function showCandidate(){
  const candidate=state?.candidates?.find(c=>c.id===$('candidates').value);
  $('candidateInfo').hidden=!candidate;$('candidateName').textContent=candidate?`${candidate.creator} · ${candidate.title}`:'';
  const safeSource=/^https:\/\/[a-z0-9.-]+\//i.test(candidate?.sourceUrl||'');$('candidateSource').hidden=!safeSource;
  if(safeSource)$('candidateSource').href=candidate.sourceUrl;else $('candidateSource').removeAttribute('href');
}
$('candidates').onchange=showCandidate;
$('connect').onclick=()=>action('CONNECT');
$('reloadPage').onclick=async()=>{await action('RELOAD_TAB');};
$('replace').onclick=()=>action('SELECT',{id:$('candidates').value});
$('sourceSearch').onclick=()=>action('SOURCE_SEARCH',{url:$('sourceUrl').value});
$('automatic').onclick=()=>{editing=false;$('translationProgress').hidden=true;void action('RESET_SELECTION');};
$('openFile').onclick=()=>$('file').click();
$('openFolder').onclick=()=>$('folder').click();
$('removeLocal').onclick=()=>action('REMOVE_LOCAL',{episodeKey:state?.episode?.key});
$('nativeFind').onclick=async()=>{
  if(busy)return;const key=state?.episode?.key,list=$('nativeList');list.hidden=true;list.replaceChildren();$('nativeStatus').textContent='플레이어 자막 메뉴 확인 중…';
  try{
    const {tracks,recommended}=await send('NATIVE_TRACKS');if(state?.episode?.key!==key)return;
    if(!tracks.length){$('nativeStatus').textContent='플레이어 메뉴에 내장 자막이 없습니다. 영상을 재생한 뒤 다시 찾아 보세요.';return;}
    const native=state.selection?.native,used=native?state.selection.location?.position||recommended:null;
    $('nativeStatus').textContent=`내장 자막 ${tracks.length}개 · 순서는 플레이어 자막 메뉴에 보이는 위에서부터의 위치입니다(끄기 항목 포함).`;
    for(const t of tracks){const li=document.createElement('li'),info=document.createElement('div'),name=document.createElement('span'),detail=document.createElement('small');
      if(t.position===used||!native&&t.position===recommended)li.className='best';info.className='info';name.className='lang';
      name.textContent=`${t.position}번째 · ${t.label||'이름 없음'}${t.position===used?' · 사용 중':''}`;
      detail.textContent=[t.lang&&LANGUAGE_NAMES[t.lang],t.format.toUpperCase(),[t.host,t.file].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
      info.append(name,detail);li.append(info);list.append(li);}
    list.hidden=false;
  }catch(e){$('nativeStatus').textContent=e.message;}
};
$('reviewFile').onclick=()=>$('file').click();
let translationController=null,translator=null,translationStopping=false;
async function stopTranslation(){
  if(translationStopping)return;
  const episodeKey=state?.episode?.key;translationStopping=true;translationController?.abort();translator?.destroy();show(state);
  try{const r=await send('TRANSLATION_OFF',{episodeKey});show(r.state);$('translationProgress').hidden=true;}
  catch(e){error(e.message);}finally{translationStopping=false;show(state);}
}
$('translate').onchange=async()=>{
  if(!$('translate').checked){await stopTranslation();return;}
  if(busy||!state?.episode)return;
  if(isTranslation(state.selection)&&state.cueCount){await action('ENABLED',{value:true});return;}
  if(!state.playerReady){$('translate').checked=false;error('HD-2 / Flixcloud 플레이어를 먼저 재생해 주세요.');return;}
  if(!('Translator' in globalThis)){$('translate').checked=false;error('Chrome 내장 번역을 사용할 수 없습니다. PC Chrome 138 이상으로 업데이트하고 일반 창에서 다시 시도해 주세요.');return;}
  const episode={...state.episode},controller=new AbortController();translationController=controller;busy=true;state={...state,error:''};error('');show(state);
  const progress=text=>{$('translationProgress').hidden=false;$('translationProgress').textContent=text;};
  progress('번역 언어팩 준비 중…');
  try {
    // 사용자 클릭 직후 생성해야 첫 언어팩 다운로드가 허용된다.
    // 플레이어에 일본어 자막이 있으면 일본어를, 없으면 영어를 원본으로 쓴다.
    const languageNames={ja:'일본어',en:'영어'};
    const probe=await send('TRANSLATION_PROBE').catch(()=>({languages:[]}));controller.signal.throwIfAborted();
    const found=Array.isArray(probe.languages)?probe.languages:[];
    const order=found.length?['ja','en'].filter(l=>found.includes(l)):['en'];
    if(!order.length)throw Error('플레이어에 번역할 일본어·영어 자막이 없습니다.');
    let sourceLanguage=null;
    for(const l of order){try{if(await Translator.availability({sourceLanguage:l,targetLanguage:'ko'})!=='unavailable'){sourceLanguage=l;break;}}catch{}}
    if(!sourceLanguage)throw new DOMException(`${order.map(l=>languageNames[l]).join('·')}→한국어 내장 번역을 사용할 수 없습니다.`,'NotSupportedError');
    translator=await Translator.create({sourceLanguage,targetLanguage:'ko',signal:controller.signal,monitor:m=>m.addEventListener('downloadprogress',event=>progress(`번역 언어팩 준비 ${Math.round(event.loaded*100)}%`))});
    controller.signal.throwIfAborted();progress(`${languageNames[sourceLanguage]} 자막 켜고 가져오는 중…`);
    const source=await Promise.race([send('TRANSLATION_SOURCE',{episodeKey:episode.key,episodeNumber:episode.episode,languages:[sourceLanguage]}),new Promise((_,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('번역 취소','AbortError')),{once:true}))]);controller.signal.throwIfAborted();
    const cues=parseSubtitle(source.text,source.format);
    let fallbackCount=0;
    const text=await translateCues(cues,translator,{signal:controller.signal,onProgress:(done,total)=>progress(`한국어로 번역 중 ${done}/${total} · ${Math.round(done/total*100)}%`),onFallback:()=>fallbackCount++});
    controller.signal.throwIfAborted();progress('번역 자막 저장 중…');
    const result=await send('IMPORT',{text,format:'srt',name:`${episode.resolvedTitle||episode.title} ${episode.episode}화 · ${languageNames[source.lang]||languageNames[sourceLanguage]} 자동 번역${fallbackCount?` · ${fallbackCount}줄 원문 유지`:''}`,translation:true,expectedRequestId:source.requestId,episodeKey:episode.key,episodeNumber:episode.episode});
    show(result.state);progress(fallbackCount?`번역 저장 완료 · 번역 결과가 없던 ${fallbackCount}줄은 원문을 유지했습니다.`:'번역 완료 · 이 작품·화에 저장되었습니다.');
  }catch(e){const cancelled=controller.signal.aborted,reason=e.name==='NotSupportedError'?`${e.message&&/→/.test(e.message)?e.message+' ':'이 브라우저에서 내장 번역을 사용할 수 없습니다. '}PC Chrome을 업데이트해 주세요.`:e.name==='NotAllowedError'?'번역 언어팩을 준비하지 못했습니다. 일반 창에서 팝업을 다시 열어 시도해 주세요.':e.message;progress(cancelled?'번역을 취소했습니다.':'번역하지 못했습니다.');error(cancelled?'':`번역 실패: ${reason}`);}
  finally{translator?.destroy();translator=null;translationController=null;busy=false;show(state);}
};
const tabs=[...document.querySelectorAll('[role=tab]')];
function selectTab(tab){for(const item of tabs){const selected=item===tab;item.setAttribute('aria-selected',String(selected));item.tabIndex=selected?0:-1;$(item.dataset.panel).hidden=!selected;}document.querySelector('main').scrollTop=0;}
for(const tab of tabs){tab.onclick=()=>selectTab(tab);tab.onkeydown=event=>{const index=tabs.indexOf(tab);const next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:null;if(next===null)return;event.preventDefault();selectTab(tabs[next]);tabs[next].focus();};}
for(const k of ['title','season','episode'])$(k).oninput=()=>{editing=true;};
$('search').onclick=()=>{editing=false;void action('SEARCH',{title:$('title').value,season:$('season').value===''?null:+$('season').value,episode:+$('episode').value});};
async function importFiles(input,folder){
  const files=Array.from(input.files),episode=state?.episode?{...state.episode}:null;if(!files.length||busy)return;
  busy=true;error('');show(state);$('importStatus').hidden=false;$('importStatus').textContent='회차별 자막 확인·저장 중…';
  try{
    if(!episode)throw Error('재생 페이지에서 작품과 화를 먼저 확인해 주세요.');
    const {files:prepared,notes}=await prepareSubtitleFiles(files,episode,{folder});
    const result=await send('IMPORT_BATCH',{files:prepared,episodeKey:episode.key,episodeNumber:episode.episode});show(result.state);
    $('importStatus').hidden=false;$('importStatus').textContent=[prepared.length===1&&prepared[0].episode===episode.episode?`${episode.episode}화에만 저장했습니다.`:`${prepared.map(file=>file.episode).join(', ')}화 저장 완료 · 각 화에서 자동으로 적용됩니다.`,prepared.some(file=>file.episode===episode.episode)?'':`현재 ${episode.episode}화 자막은 들어 있지 않습니다.`,...notes].filter(Boolean).join('\n');
  }catch(e){$('importStatus').hidden=true;error(e.message);}finally{input.value='';busy=false;show(state);}
}
$('file').onchange=()=>importFiles($('file'),false);
$('folder').onchange=()=>importFiles($('folder'),true);
$('enabled').onchange=()=>action('ENABLED',{value:$('enabled').checked});
const offset=value=>action('OFFSET',{value});$('offset').onchange=()=>offset(+$('offset').value);$('earlier').onclick=()=>offset((state?.offset||0)-.1);$('later').onclick=()=>offset((state?.offset||0)+.1);$('resetOffset').onclick=()=>offset(0);
const appearance=()=>action('APPEARANCE',{value:{scale:+$('scale').value/100,background:$('background').checked,outline:$('outline').checked,shadow:$('shadow').checked}});
$('scale').oninput=()=>{$('scaleText').value=`${$('scale').value}%`;};$('scale').onchange=appearance;
$('resetScale').onclick=()=>{$('scale').value=100;void appearance();};for(const k of ['background','outline','shadow'])$(k).onchange=appearance;
const position=()=>action('POSITION',{value:{x:+$('positionX').value,y:+$('positionY').value}});
function previewPosition(){$('positionMarker').style.left=`${$('positionX').value}%`;$('positionMarker').style.bottom=`${$('positionY').value}%`;}
for(const id of ['positionX','positionY']){$(id).oninput=()=>{$(id+'Text').value=`${$(id).value}%`;previewPosition();};$(id).onchange=position;}
$('resetPosition').onclick=()=>{$('positionX').value=50;$('positionY').value=10;void position();};
try {const query=new URL(location.href).searchParams.get('tab');tabId=query?Number(query):(await chrome.tabs.query({active:true,currentWindow:true}))[0]?.id;
  pageUrl=(await chrome.tabs.get(tabId).catch(()=>null))?.url||'';
  // ReAnime 밖에서는 자막 추출만 쓸 수 있다.
  if(pageUrl&&!/^https:\/\/reanime\.cz\//.test(pageUrl)){selectTab($('tab-extract'));$('status').textContent='ReAnime 밖에서는 추출 탭만 쓸 수 있습니다.';throw null;}
  const current=await send('GET_STATE');
  if(await ensureEngine(current.state,tabId))$('status').textContent='업데이트 적용 중 · 재생 페이지를 다시 연결합니다';
  else{await action('CONNECT');setInterval(refresh,750);}
}catch(e){if(e)error(e.message);}
document.getElementById('openUploader')?.addEventListener('click',e=>{e.preventDefault();chrome.tabs.create({url:chrome.runtime.getURL('uploader.html')});});

// 새 버전 알림
function showUpdate(info){
  const banner=document.getElementById('updateBanner');if(!banner)return;
  banner.hidden=!info?.available;if(!info?.available)return;
  document.getElementById('updateVersion').textContent=`v${info.latest}`;
  document.getElementById('updateCurrent').textContent=info.current;
  const download=document.getElementById('updateDownload');download.hidden=!info.download;if(info.download)download.href=info.download;
  document.getElementById('updatePage').href=info.page;
}
getUpdateInfo().then(showUpdate).then(()=>checkForUpdate()).then(showUpdate).catch(()=>{});
document.getElementById('checkUpdate')?.addEventListener('click',async e=>{
  e.preventDefault();const link=e.currentTarget;link.textContent='확인 중…';
  try{const info=await checkForUpdate({force:true});showUpdate(info);link.textContent=info.available?`새 버전 v${info.latest}`:'최신 버전입니다';}
  catch(err){link.textContent='확인 실패';link.title=err.message;}
});

// 자막 추출: 지금 보는 탭(모든 사이트)의 영상 자막을 찾아 파일로 받는다.
let extractTracks=[],extractTitle='';
const extractStatus=text=>{$('extractStatus').textContent=text||'';};
// ReAnime·Flixcloud 밖의 사이트는 처음 한 번 모든 사이트 접근 권한을 받는다(플레이어가 다른 사이트 iframe인 경우가 많다).
async function extractAccess(){
  if(/^https:\/\/(?:reanime\.cz|flixcloud\.cc)\//.test(pageUrl))return true;
  if(await chrome.permissions.contains({origins:['<all_urls>']}))return true;
  return chrome.permissions.request({origins:['<all_urls>']}).catch(()=>false);
}
function renderTracks(){
  const list=$('extractList');list.replaceChildren();list.hidden=!extractTracks.length;
  extractTracks.forEach((track,i)=>{
    const li=document.createElement('li');if(i===0)li.className='best';
    const info=document.createElement('div');info.className='info';
    const lang=document.createElement('span');lang.className='lang';lang.textContent=`${LANGUAGE_NAMES[track.language]}${i===0?' · 추천':''}`;
    const detail=document.createElement('small');detail.textContent=[track.label,track.format?.toUpperCase(),track.source].filter(Boolean).join(' · ');
    info.append(lang,detail);
    const button=document.createElement('button');button.className='secondary';button.textContent='받기';button.onclick=()=>downloadTrack(track,button);
    li.append(info,button);list.append(li);
  });
}
async function findSubtitles(){
  $('extractFind').disabled=true;$('extractBest').disabled=true;extractStatus('자막 찾는 중…');
  try{
    if(!/^https?:/.test(pageUrl))throw Error('웹페이지에서만 자막을 찾을 수 있습니다.');
    if(!await extractAccess())throw Error('다른 사이트의 영상 자막을 읽으려면 사이트 접근 권한을 허용해 주세요.');
    let results;
    try{results=await chrome.scripting.executeScript({target:{tabId,allFrames:true},world:'MAIN',func:probeSubtitleTracks});}
    catch{results=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:probeSubtitleTracks});}
    const found=[],seen=new Set();let videos=0;extractTitle='';
    for(const r of results){const v=r.result;if(!v)continue;videos+=v.videos;if(r.frameId===0)extractTitle=v.title;
      for(const t of v.tracks){const key=t.url||`${r.frameId}|${t.cueTrack}`;if(seen.has(key))continue;seen.add(key);found.push({...t,frameId:r.frameId,documentId:r.documentId});}}
    extractTracks=sortTracks(found);renderTracks();
    extractStatus(extractTracks.length?`자막 ${extractTracks.length}개를 찾았습니다. 맨 위가 추천 자막입니다.`:videos?'영상은 있지만 자막을 찾지 못했습니다. 영상을 재생하거나 플레이어에서 자막을 한 번 켠 뒤 다시 찾아 주세요.':'이 페이지에서 영상을 찾지 못했습니다. 영상이 재생 중인 탭에서 다시 시도해 주세요.');
  }catch(e){extractTracks=[];renderTracks();extractStatus(e.message);}
  finally{$('extractFind').disabled=false;$('extractBest').disabled=!extractTracks.length;}
}
function saveText(name,text){
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
async function downloadTrack(track,button){
  if(button)button.disabled=true;extractStatus(`${LANGUAGE_NAMES[track.language]} 자막 받는 중…`);
  try{
    const target={tabId,...(track.documentId?{documentIds:[track.documentId]}:{frameIds:[track.frameId]})};
    let text,format,note='';
    if(track.cueTrack){
      const [r]=await chrome.scripting.executeScript({target,world:'MAIN',func:readCueTrack,args:[track.cueTrack]});
      const v=r?.result;if(!v||v.error)throw Error(v?.error||'자막을 읽지 못했습니다.');
      text=v.text;format='vtt';note='\n영상 트랙에서 읽은 자막은 지금까지 불러온 부분만 들어 있을 수 있습니다.';
    }else if(track.hls){
      extractStatus(`${LANGUAGE_NAMES[track.language]} 자막 조각을 모으는 중…`);
      const [r]=await chrome.scripting.executeScript({target,func:fetchHlsSubtitle,args:[track.url]});
      const v=r?.result;if(!v||v.error)throw Error(v?.error||'HLS 자막을 받지 못했습니다.');
      text=v.text;format='vtt';
    }else{
      const [r]=await chrome.scripting.executeScript({target,func:fetchSubtitleBytes,args:[track.url]});
      const v=r?.result;if(!v||v.error)throw Error(v?.error||'자막 파일을 받지 못했습니다.');
      text=textFromBytes(bytesFromBase64(v.base64));
      if(!looksLikeSubtitle(text))throw Error(track.guess?'이 파일은 자막 형식이 아닙니다. 사이트가 자막을 암호화했거나 다른 용도의 파일일 수 있습니다.':'받은 파일에서 자막 대사를 찾지 못했습니다.');
      format=formatOfText(text,track.format);
    }
    let ext=format;if($('extractSrt').checked&&format!=='srt'){text=toSrt(text,format);ext='srt';}
    if(!track.language){const lang=guessLanguage(text);if(lang){track={...track,language:lang};note+=`\n내용을 보고 ${LANGUAGE_NAMES[lang]} 자막으로 판단했습니다.`;}}
    const name=fileName(extractTitle,track,ext);saveText(name,text);
    extractStatus(`받았습니다: ${name}${note}`);
  }catch(e){extractStatus(`받지 못했습니다: ${e.message}`);}
  finally{if(button)button.disabled=false;}
}
$('extractFind').onclick=findSubtitles;
// 자막을 못 찾을 때 원인을 볼 수 있게 프레임·플레이어·네트워크 정보를 복사한다.
$('extractDiagnose').onclick=async()=>{
  try{
    if(!/^https?:/.test(pageUrl))throw Error('웹페이지에서만 쓸 수 있습니다.');
    if(!await extractAccess())throw Error('사이트 접근 권한을 허용해 주세요.');
    let results;
    try{results=await chrome.scripting.executeScript({target:{tabId,allFrames:true},world:'MAIN',func:diagnoseFrame});}
    catch{results=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:diagnoseFrame});}
    // 찾은 자막 후보를 실제로 받아 보고 결과(응답 코드·형식·크기·앞부분)를 함께 남긴다.
    const tests=[];
    for(const track of extractTracks.filter(t=>t.url&&!t.hls).slice(0,5)){
      const test={source:track.source,url:(()=>{try{const u=new URL(track.url);return u.origin+u.pathname;}catch{return '';}})()};
      try{
        const [r]=await chrome.scripting.executeScript({target:{tabId,...(track.documentId?{documentIds:[track.documentId]}:{frameIds:[track.frameId]})},func:fetchSubtitleBytes,args:[track.url]});
        const v=r?.result;Object.assign(test,v?.meta||{});if(v?.error)test.error=v.error;
        if(v?.base64){const text=textFromBytes(bytesFromBase64(v.base64));test.subtitle=looksLikeSubtitle(text);test.head=text.slice(0,80).replace(/[^\x20-\x7e가-힣ぁ-んァ-ヶ\n]/g,'?');}
      }catch(e){test.error=e.message;}
      tests.push(test);
    }
    const report={version:chrome.runtime.getManifest().version,page:(()=>{try{const u=new URL(pageUrl);return u.origin+u.pathname;}catch{return '';}})(),found:extractTracks.length,tests,frames:results.map(r=>({frameId:r.frameId,...r.result}))};
    await navigator.clipboard.writeText(JSON.stringify(report,null,1));
    extractStatus(`진단 정보를 복사했습니다 (프레임 ${results.length}개). 대화창에 붙여 넣어 주세요.`);
  }catch(e){extractStatus(`진단 정보를 만들지 못했습니다: ${e.message}`);}
};
$('extractBest').onclick=()=>{if(extractTracks[0])void downloadTrack(extractTracks[0],$('extractBest'));};
chrome.storage.local.get('extractSrt').then(r=>{$('extractSrt').checked=!!r.extractSrt;}).catch(()=>{});
$('extractSrt').onchange=()=>chrome.storage.local.set({extractSrt:$('extractSrt').checked});
