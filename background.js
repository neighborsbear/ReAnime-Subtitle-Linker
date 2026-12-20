import {identifyEpisode,loadCatalog,searchSubtitles,searchDirectSource,downloadSubtitle} from './lib/search.mjs';
import {decodeSubtitle,parseSubtitle} from './lib/subtitles.mjs';
import {initialState,beginSearch,acceptResult,replaceSubtitle as replaceWith,isTranslation} from './lib/state.mjs';
import {controlNativeSubtitles} from './lib/player-bridge.mjs';
import {searchGoogle} from './lib/google.mjs';
import {readArcaViaTab} from './lib/arca-tab.mjs';
const readTab=url=>readArcaViaTab(url);
import {buildVersion,resumeUpdatedTab} from './lib/update.mjs';
import {checkForUpdate} from './lib/update-check.mjs';

const states=new Map(),selectionJobs=new Map(),nativeJobs=new Map(),publishJobs=new Map(),navigationJobs=new Map();let catalogJob=null,storageQueue=Promise.resolve();
const parserVersion=2;
const engineVersion=buildVersion;
// 0.2.71 이전의 내장 자막 기록은 화를 넘길 때 남아 있던 이전 화 플레이어에서 읽었을 수 있어 쓰지 않는다(bound 표시가 없음).
const staleNative=r=>!!r?.selection?.native&&!r.selection.bound;
const outdatedRecord=r=>r&&(staleNative(r)||r.parserVersion!==parserVersion&&!r.selection?.id?.startsWith('local:')&&!r.selection?.native);
// 재생 주소가 가리키는 화의 키. 화를 알 수 없으면 ''.
const urlKey=value=>{try{const url=new URL(value),slug=url.origin==='https://reanime.cz'&&url.pathname.match(/^\/watch\/([a-z0-9-]+)\/?$/)?.[1],number=Number(url.searchParams.get('ep'));return slug&&number>0?`${slug}:${number}`:'';}catch{return '';}};
const recordKey=(episode,id)=>`record:${episode.key}|${id}`;
const publicState=s=>({...s,cueCount:s.cues.length,cues:undefined});
const compact=s=>({...s,cues:undefined});
// 자막 모양(크기·효과·위치)은 마지막으로 고른 값을 모든 작품·화에 이어서 쓴다. 싱크 보정은 화마다 따로 둔다.
let appearancePrefs=null;
const prefsReady=chrome.storage.local.get('appearancePrefs').then(r=>{appearancePrefs=r.appearancePrefs||null;}).catch(()=>{});
const replaceSubtitle=(state,selection,cues,saved={})=>replaceWith(state,selection,cues,saved,appearancePrefs);
async function savePrefs(appearance) {
  const {scale,background,outline,shadow,position}=appearance;
  appearancePrefs={scale,background,outline,shadow,...(position?{position}:{})};
  await chrome.storage.local.set({appearancePrefs});
}
async function getState(tabId) {
  await prefsReady;
  if(states.has(tabId))return states.get(tabId);
  const stored=(await chrome.storage.session.get(`tab:${tabId}`))[`tab:${tabId}`];
  const reusable=stored&&(stored.engineVersion===engineVersion||stored.selectedId||stored.status==='idle');
  let s={...(reusable?{...initialState(),...stored,cues:[]}:initialState()),engineVersion};
  if(s.episode&&s.selectedId){const key=recordKey(s.episode,s.selectedId),record=(await chrome.storage.local.get(key))[key];if(outdatedRecord(record))s=initialState();else s.cues=record?.cues||[];}
  if(s.status==='searching')s={...s,status:s.cues.length?'ready':'error',error:'검색이 중단되었습니다. 다시 검색해 주세요.',progress:''};
  if(states.has(tabId))return states.get(tabId);
  states.set(tabId,s);return s;
}
// 화가 바뀌는 사이에 이전 화 상태를 들고 있던 작업이 새 화 상태를 덮어쓰지 못하게 막는다. 화 자체를 바꿀 때만 navigate를 쓴다.
async function publish(tabId,s,navigate=false) {
  const current=states.get(tabId);if(!navigate&&current&&current.episode?.key!==s.episode?.key)return;
  s.engineVersion=engineVersion;
  states.set(tabId,s);
  const job=(publishJobs.get(tabId)||Promise.resolve()).catch(()=>{}).then(async()=>{
    if(states.get(tabId)!==s)return;
    await chrome.storage.session.set({[`tab:${tabId}`]:compact(s)});
    if(states.get(tabId)!==s)return;
    await chrome.tabs.sendMessage(tabId,{type:'STATE',state:s}).catch(()=>{});
  });publishJobs.set(tabId,job);
  try{await job;}finally{if(publishJobs.get(tabId)===job)publishJobs.delete(tabId);}
}
async function hideNativeEnglish(tabId,s) {
  const n=s.nativeSubtitle;if(!n)return;
  const target=n.documentId?{tabId,documentIds:[n.documentId]}:{tabId,frameIds:[n.frameId]};
  await chrome.scripting.executeScript({target,world:'MAIN',func:controlNativeSubtitles,args:['off',n.url]}).catch(()=>{});
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// 플레이어 자막 목록에 한국어 트랙이 있으면 자동으로 불러온다.
// 사용자가 직접 고른 자막(수동 선택·내 파일·번역)은 덮어쓰지 않는다.
async function applyNativeKorean(tabId,documentId) {
  let s=await getState(tabId);
  if(!s.episode||!s.playerReady||!Number.isInteger(s.playerFrameId)||s.manual||s.selection?.native)return;
  const key=s.episode.key,frameId=s.playerFrameId,jobKey=`${key}|${documentId||frameId}`;
  if(nativeJobs.get(tabId)===jobKey)return;nativeJobs.set(tabId,jobKey);
  const stale=current=>current.episode?.key!==key||current.manual||current.selection?.native||nativeJobs.get(tabId)!==jobKey;
  try{
    let probe=null,probeDocument=documentId;
    // 플레이어가 자막 목록을 늦게 채우는 경우가 있어 잠시 재시도한다.
    for(let attempt=0;attempt<10;attempt++){
      const target=documentId?{tabId,documentIds:[documentId]}:{tabId,frameIds:[frameId]};
      const [r]=await chrome.scripting.executeScript({target,world:'MAIN',func:controlNativeSubtitles,args:['probe']}).catch(()=>[]);
      if(Object.keys(r?.result?.tracks||{}).length){probe=r.result;probeDocument=r.documentId||documentId;break;}
      await sleep(1000);
      if(stale(await getState(tabId)))return;
    }
    const track=probe?.tracks?.ko;if(!track)return;
    const source=await chrome.tabs.sendMessage(tabId,{type:'TRACK_SOURCE',track},probeDocument?{documentId:probeDocument}:{frameId}).catch(()=>null);
    if(source?.error)throw Error(source.error);
    if(typeof source?.text!=='string'||!['ass','srt','vtt'].includes(source.format))throw Error('플레이어의 한국어 자막을 읽지 못했습니다.');
    const cues=parseSubtitle(source.text,source.format);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source.text)))).map(b=>b.toString(16).padStart(2,'0')).join('');
    const selection={id:`native:${hash}`,title:`플레이어 내장 자막 · ${track.language||'Korean'}`.slice(0,200),creator:'플레이어 내장 한국어',translation:false,native:true,bound:true,location:probe.list?.find(t=>t.position===track.position)||null,sourceUrl:'',manual:false};
    let current=await getState(tabId);if(stale(current))return;
    const saved=(await chrome.storage.local.get(recordKey(current.episode,selection.id)))[recordKey(current.episode,selection.id)];
    current=await getState(tabId);if(stale(current))return;
    // 진행 중인 자동 검색은 후보 목록을 계속 채우도록 requestId를 유지하고, 자동 적용만 막는다(selection.native).
    selectionJobs.delete(tabId);
    const next={...replaceSubtitle(current,selection,cues,saved||{}),requestId:current.requestId,status:'ready'};
    await publish(tabId,next);await saveSelection(next);
  }catch(e){
    const current=await getState(tabId);
    if(current.episode?.key===key)await publish(tabId,{...current,issues:[...(current.issues||[]),`플레이어 내장 한국어 자막: ${e.message}`]});
  }
}
function saveSelection(s) {
  const job=storageQueue.catch(()=>{}).then(async()=>{
    const key=recordKey(s.episode,s.selectedId);
    const value={cues:s.cues,selection:s.selection,offset:s.offset,appearance:s.appearance,manual:s.manual,used:Date.now(),parserVersion};
    const choiceKey=`choice:${s.episode.key}`,choice={id:s.selectedId,manual:s.manual,enabled:s.enabled,episode:s.episode};
    await chrome.storage.local.set({[key]:value,[choiceKey]:choice});
  });storageQueue=job;return job;
}
async function catalog(tabId,token) {
  const saved=(await chrome.storage.local.get('catalog')).catalog;
  if(saved&&Date.now()-saved.time<86400000)return saved.items;
  if(!catalogJob)catalogJob=loadCatalog(fetch,(done,total)=>{
    for(const [id,s]of states)if(s.status==='searching')void publish(id,{...s,progress:`작품 목록 준비 ${done}/${total}`});
  }).then(async items=>{await chrome.storage.local.set({catalog:{time:Date.now(),items}});return items;}).finally(()=>{catalogJob=null;});
  return catalogJob;
}
async function select(tabId,candidate,manual,expectedToken=null) {
  let before=await getState(tabId);before=states.get(tabId)||before;const key=before.episode.key,job=crypto.randomUUID();selectionJobs.set(tabId,job);
  if(manual){before={...before,requestId:job,translationRequested:false};states.set(tabId,before);}
  const savedKey=recordKey(before.episode,candidate.id),saved=(await chrome.storage.local.get(savedKey))[savedKey];
  let cues=outdatedRecord(saved)?null:saved?.cues;
  if(!cues){const file=await downloadSubtitle(candidate,fetch,{readTab});cues=parseSubtitle(decodeSubtitle(file.bytes),file.format);}
  let current=await getState(tabId);
  if(current.episode?.key!==key||selectionJobs.get(tabId)!==job||(expectedToken&&current.requestId!==expectedToken))return;
  if(!manual&&current.selection?.native)return;
  const next=replaceSubtitle(current,{...candidate,manual},cues,saved||{});await saveSelection(next);
  current=await getState(tabId);if(current.episode?.key!==key||selectionJobs.get(tabId)!==job||(expectedToken&&current.requestId!==expectedToken))return;
  await hideNativeEnglish(tabId,next);
  current=await getState(tabId);if(current.episode?.key!==key||selectionJobs.get(tabId)!==job||(expectedToken&&current.requestId!==expectedToken))return;
  await publish(tabId,next);
}
async function search(tabId,episode,sourceUrl=null) {
  let s=beginSearch(await getState(tabId),episode);const token=s.requestId;await publish(tabId,s);
  try {
    const options={readTab,catalog:sourceUrl!==null?[]:await catalog(tabId,token).catch(()=>[]),webSearch:url=>searchGoogle(url,{isCurrent:()=>states.get(tabId)?.requestId===token}),onStatus:progress=>{const current=states.get(tabId);if(current?.requestId===token)void publish(tabId,{...current,progress});}};
    let result=sourceUrl!==null?await searchDirectSource(sourceUrl,episode):await searchSubtitles(episode,fetch,options);
    s=await getState(tabId);if(s.requestId!==token)return;
    s=acceptResult(s,token,result);await publish(tabId,s);
    const failures=[];
    for(let pass=0;pass<2;pass++){
    for(const candidate of result.candidates.filter(c=>c.match==='exact')){
      s=await getState(tabId);if(s.requestId!==token||s.manual||s.selection?.native)return;
      try{await select(tabId,candidate,false,token);return;}
      catch(e){s=await getState(tabId);if(s.requestId!==token||s.manual||s.selection?.native)return;
        const reason=`${candidate.creator}: ${e.message}`;failures.push(reason);await publish(tabId,{...s,issues:[...s.issues,reason],progress:'다른 자막 후보 확인 중…'});}
    }
    if(pass===1||!failures.length||sourceUrl!==null)break;
    const extra=await searchSubtitles(episode,fetch,{...options,webOnly:true,broadOnly:!!result.searchedWeb,excludeSources:result.sources.filter(x=>x.kind!=='search').map(x=>x.url).concat(result.candidates.map(c=>c.sourceUrl))});
    s=await getState(tabId);if(s.requestId!==token||s.manual||s.selection?.native)return;
    result={...extra,candidates:[...result.candidates.filter(c=>c.match!=='exact'),...extra.candidates],sources:[...result.sources,...extra.sources],issues:[...s.issues,...extra.issues]};
    s=acceptResult(s,token,result);await publish(tabId,s);
    }
    if(failures.length)throw Error(`검색된 자동 적용 후보를 모두 시도했지만 불러오지 못했습니다.\n${failures.join('\n')}`);
  }catch(e){s=await getState(tabId);if(s.requestId===token)await publish(tabId,{...s,status:s.cues.length?'ready':'error',error:e.message,progress:''});}
}
async function episodeChanged(tabId,slug,number,navigationToken) {
  const key=`${slug}:${number}`,existing=await getState(tabId);
  if(navigationJobs.get(tabId)!==navigationToken)return existing;
  if(existing.episode?.key===key){await publish(tabId,existing);return existing;}
  selectionJobs.delete(tabId);
  const token=crypto.randomUUID();await publish(tabId,{...initialState({key,slug,title:slug,season:1,episode:number}),requestId:token,status:'searching',progress:'작품 정보 확인 중'},true);
  void hydrateEpisode(tabId,slug,number,key,token);
  return getState(tabId);
}
async function hydrateEpisode(tabId,slug,number,key,token) {
  try{
    const choice=(await chrome.storage.local.get(`choice:${key}`))[`choice:${key}`];
    if((await getState(tabId)).requestId!==token)return;
    if(choice){let record=(await chrome.storage.local.get(recordKey({key},choice.id)))[recordKey({key},choice.id)];if(staleNative(record))record=null;
      const current=await getState(tabId);if(current.requestId!==token)return;
      if(record&&!choice.manual&&current.selection?.native&&current.selectedId!==choice.id)return;
      if(record){let cues=record.cues;
        if(outdatedRecord(record)){const file=await downloadSubtitle(record.selection,fetch,{readTab});cues=parseSubtitle(decodeSubtitle(file.bytes),file.format);}
        if((await getState(tabId)).requestId!==token)return;
        const next=replaceSubtitle(current,{...record.selection,manual:choice.manual},cues,record);next.episode=choice.episode||current.episode;next.enabled=choice.enabled;
        if(outdatedRecord(record)){await saveSelection(next);if((await getState(tabId)).requestId!==token)return;}
        await publish(tabId,next);return;}}
    if((await getState(tabId)).requestId!==token)return;
    const ep=await identifyEpisode(slug,number);if((await getState(tabId)).requestId!==token)return;
    await search(tabId,ep);
  }catch(e){const s=await getState(tabId);if(s.requestId===token)await publish(tabId,{...s,status:'error',error:e.message,progress:''});}
}
function reanime(url) {try{return new URL(url).origin==='https://reanime.cz';}catch{return false;}}
async function syncTab(tabId) {
  const token=crypto.randomUUID();navigationJobs.set(tabId,token);
  const tab=await chrome.tabs.get(tabId),url=new URL(tab.url);
  if(navigationJobs.get(tabId)!==token)return getState(tabId);
  const slug=reanime(tab.url)&&url.pathname.match(/^\/watch\/([a-z0-9-]+)\/?$/)?.[1],number=Number(url.searchParams.get('ep'));
  if(slug&&number>0)return episodeChanged(tabId,slug,number,token);
  selectionJobs.delete(tabId);await publish(tabId,initialState(),true);return getState(tabId);
}
async function handle(message,sender) {
  const extension=sender.id===chrome.runtime.id&&sender.url?.startsWith(chrome.runtime.getURL(''));
  const site=sender.frameId===0&&reanime(sender.url),player=sender.url?.startsWith('https://flixcloud.cc/e/')&&reanime(sender.tab?.url);
  const allowed=extension?['CONNECT','RELOAD_TAB','GET_STATE','SEARCH','SOURCE_SEARCH','SELECT','IMPORT','IMPORT_BATCH','REMOVE_LOCAL','NATIVE_TRACKS','TRANSLATION_PROBE','TRANSLATION_SOURCE','TRANSLATION_OFF','OFFSET','POSITION','APPEARANCE','ENABLED','RESET_SELECTION']:site?['EPISODE','LEAVE','GET_STATE','OPEN_PANEL']:player?['PLAYER_BIND','PLAYER_READY']:[];
  if(!allowed.includes(message?.type))throw Error('허용되지 않은 요청입니다.');
  const tabId=extension?message.tabId:sender.tab.id;
  if(!Number.isInteger(tabId))throw Error('ReAnime 탭을 먼저 열어주세요.');
  let targetTab;
  if(extension){targetTab=await chrome.tabs.get(tabId);if(!reanime(targetTab.url))throw Error('ReAnime 재생 탭에서 사용해 주세요.');}
  if(message.type==='CONNECT'||message.type==='RELOAD_TAB') {
    const url=new URL(targetTab.url),slug=url.pathname.match(/^\/watch\/([a-z0-9-]+)\/?$/)?.[1],number=Number(url.searchParams.get('ep'));
    if(!slug||!(number>0))throw Error('ReAnime 재생 페이지에서 화를 선택한 뒤 다시 연결해 주세요.');
    if(message.type==='RELOAD_TAB'){await chrome.tabs.reload(tabId);return {ok:true};}
    await syncTab(tabId);
    const connection=await chrome.tabs.sendMessage(tabId,{type:'SITE_PING'},{frameId:0}).catch(()=>null);
    let current=await getState(tabId);
    if(current.episode?.key===`${slug}:${number}`){current={...current,siteConnected:connection?.ready===true};await publish(tabId,current);}
    return {state:publicState(current)};
  }
  if(message.type==='EPISODE'){
    await syncTab(tabId);return {ok:true};
  }
  if(message.type==='LEAVE'){await syncTab(tabId);return {ok:true};}
  if(message.type==='OPEN_PANEL'){
    try{await chrome.action.openPopup({windowId:sender.tab.windowId});}
    catch{throw Error('팝업을 열지 못했습니다. 크롬 우상단의 확장 아이콘을 눌러 주세요.');}
    return {ok:true};
  }
  // 플레이어 문서가 만들어질 때 보고 있던 화를 알려 준다. 사이트는 주소를 먼저 바꾸고 플레이어를 나중에 바꾸므로,
  // 플레이어는 이 값을 계속 들고 있다가 다른 화에서는 연결하지 않는다.
  if(message.type==='PLAYER_BIND')return {episodeKey:urlKey(sender.tab.url)};
  let s=await getState(tabId);
  if(message.type==='PLAYER_READY'){const key=urlKey(sender.tab.url);if(key&&key!==s.episode?.key)await syncTab(tabId);}
  s=states.get(tabId)||s;
  if(message.type==='GET_STATE')return {state:publicState(s)};
  if(message.type==='PLAYER_READY'&&message.episodeKey&&message.episodeKey!==s.episode?.key)return {state:s};
  if(message.type==='PLAYER_READY'){s={...s,playerReady:true,playerFrameId:sender.frameId};await publish(tabId,s);void applyNativeKorean(tabId,sender.documentId);return {state:await getState(tabId)};}
  if(!s.episode)throw Error('재생 화면에서 작품과 화를 선택한 뒤 다시 연결해 주세요.');
  if(message.type==='TRANSLATION_OFF') {
    if(message.episodeKey!==s.episode.key)return {state:publicState(s)};
    selectionJobs.delete(tabId);
    s={...s,requestId:crypto.randomUUID(),translationRequested:false,enabled:isTranslation(s.selection)?false:s.enabled};
    await publish(tabId,s);
    if(s.selectedId)await saveSelection(s);
    await hideNativeEnglish(tabId,s);return {state:publicState(await getState(tabId))};
  }
  // 플레이어 자막 메뉴의 내장 자막 목록과 메뉴 안의 위치를 돌려준다.
  if(message.type==='NATIVE_TRACKS') {
    if(!s.playerReady||!Number.isInteger(s.playerFrameId))throw Error('HD-2 / Flixcloud 플레이어를 먼저 재생해 주세요.');
    const [probe]=await chrome.scripting.executeScript({target:{tabId,frameIds:[s.playerFrameId]},world:'MAIN',func:controlNativeSubtitles,args:['probe']}).catch(()=>[]);
    if(!probe?.result?.ready)throw Error('플레이어를 읽지 못했습니다. 영상을 재생한 뒤 다시 찾아 주세요.');
    return {tracks:probe.result.list||[],recommended:probe.result.tracks?.ko?.position||null};
  }
  // 이 화에 저장된 내 파일만 지운다. 다른 화에 저장된 파일은 그대로 둔다.
  if(message.type==='REMOVE_LOCAL') {
    if(message.episodeKey!==s.episode.key||!s.selection?.id?.startsWith('local:')||isTranslation(s.selection))throw Error('이 화에 적용된 내 파일이 없습니다.');
    const keys=[`choice:${s.episode.key}`,recordKey(s.episode,s.selectedId)];selectionJobs.delete(tabId);
    s={...s,requestId:crypto.randomUUID(),selection:null,selectedId:null,manual:false,cues:[],offset:0,status:'idle',searchStatus:null,error:'',progress:''};await publish(tabId,s);
    const job=storageQueue.catch(()=>{}).then(()=>chrome.storage.local.remove(keys));storageQueue=job;await job;
    return {state:publicState(await getState(tabId))};
  }
  if(message.type==='TRANSLATION_PROBE') {
    if(!s.playerReady||!Number.isInteger(s.playerFrameId))throw Error('HD-2 / Flixcloud 플레이어를 먼저 재생해 주세요.');
    const [probe]=await chrome.scripting.executeScript({target:{tabId,frameIds:[s.playerFrameId]},world:'MAIN',func:controlNativeSubtitles,args:['probe']}).catch(()=>[]);
    return {languages:Object.keys(probe?.result?.tracks||{})};
  }
  if(message.type==='TRANSLATION_SOURCE') {
    if(message.episodeKey!==s.episode.key||message.episodeNumber!==s.episode.episode)throw Error('작품이나 화가 바뀌었습니다. 현재 화에서 번역을 다시 시작해 주세요.');
    if(!s.playerReady||!Number.isInteger(s.playerFrameId))throw Error('HD-2 / Flixcloud 플레이어를 먼저 재생해 주세요.');
    const languages=Array.isArray(message.languages)?message.languages.filter(l=>l==='ja'||l==='en'):[];if(!languages.length)languages.push('ja','en');
    const requestId=crypto.randomUUID();selectionJobs.delete(tabId);
    s={...s,requestId,translationRequested:true,status:s.cues.length?'ready':s.status==='searching'?'idle':s.status,error:'',progress:''};await publish(tabId,s);
    const [activation]=await chrome.scripting.executeScript({target:{tabId,frameIds:[s.playerFrameId]},world:'MAIN',func:controlNativeSubtitles,args:['source','',languages]});
    if((await getState(tabId)).requestId!==requestId){
      if(!(await getState(tabId)).translationRequested&&activation?.result?.url)await hideNativeEnglish(tabId,{nativeSubtitle:{frameId:s.playerFrameId,documentId:activation.documentId,url:activation.result.url}});
      throw Error('자막 선택이 바뀌어 번역이 취소되었습니다.');
    }
    const track=activation?.result;if(!track?.url)throw Error('플레이어에서 번역할 자막 트랙을 활성화하지 못했습니다.');
    s={...await getState(tabId),nativeSubtitle:{frameId:s.playerFrameId,documentId:activation.documentId,url:track.url}};await publish(tabId,s);
    const source=await chrome.tabs.sendMessage(tabId,{type:'ENGLISH_SOURCE',track},activation.documentId?{documentId:activation.documentId}:{frameId:s.playerFrameId}).catch(()=>{throw Error('원본 자막을 읽지 못했습니다. 재생 페이지를 새로고침한 뒤 다시 시도해 주세요.');});
    if((await getState(tabId)).requestId!==requestId)throw Error('자막 선택이 바뀌어 번역이 취소되었습니다.');
    if(source?.error)throw Error(source.error);
    if(typeof source?.text!=='string'||source.text.length>4*1024*1024||!['ass','srt','vtt'].includes(source.format))throw Error('읽을 수 있는 원본 자막이 없습니다.');
    return {...source,lang:track.lang||'en',requestId};
  }
  if(message.type==='SOURCE_SEARCH'){void search(tabId,s.episode,String(message.url||'').trim().slice(0,2000));return {ok:true};}
  if(message.type==='SEARCH'||message.type==='RESET_SELECTION') {
    if(message.type==='RESET_SELECTION'){
      const translated=isTranslation(s.selection),token=crypto.randomUUID(),key=s.episode.key;
      selectionJobs.delete(tabId);
      s={...s,manual:false,translationRequested:false,requestId:token,candidates:[],error:'',progress:'',...(translated?{selection:null,selectedId:null,cues:[],status:'idle',enabled:false}:{})};
      await publish(tabId,s);
      if(translated){const job=storageQueue.catch(()=>{}).then(()=>chrome.storage.local.remove(`choice:${key}`));storageQueue=job;await job;}
      else if(s.selectedId)await saveSelection(s);
      await hideNativeEnglish(tabId,s);
      if((await getState(tabId)).requestId!==token)return {state:publicState(await getState(tabId))};
    }
    let ep=s.episode;
    if(message.type==='SEARCH'&&message.title){
      const season=message.season===null?null:+message.season;
      if(season!==null&&(!Number.isInteger(season)||season<1)||!Number.isFinite(+message.episode)||+message.episode<=0)throw Error('시즌과 화를 올바르게 입력해 주세요.');
      const title=String(message.title).trim().slice(0,200),changed=title!==ep.title||season!==ep.season;
      ep={...ep,title,aliases:changed?[]:ep.aliases,seasonConflict:changed?false:ep.seasonConflict,season,seasonManual:season!==null&&(ep.seasonManual||season!==ep.season),episode:+message.episode};
    }
    void search(tabId,ep);return {ok:true};
  }
  if(message.type==='SELECT') {
    const c=s.candidates.find(c=>c.id===message.id);if(!c)throw Error('검색 후보를 다시 선택해 주세요.');await select(tabId,c,true);return {state:publicState(await getState(tabId))};
  }
  if(message.type==='IMPORT_BATCH') {
    if(message.episodeKey!==s.episode.key||message.episodeNumber!==s.episode.episode)throw Error('파일을 여는 동안 작품이나 화가 바뀌었습니다. 현재 화에서 파일을 다시 열어주세요.');
    if(!Array.isArray(message.files)||!message.files.length||message.files.length>128)throw Error('자막은 한 번에 1~128개까지 저장할 수 있습니다.');
    const numbers=new Set(),targetKeys=new Set(),parsed=[];let total=0;
    for(const file of message.files){
      if(!Number.isFinite(file.episode)||file.episode<=0)throw Error('자막 파일의 화수를 확인해 주세요.');
      if(numbers.has(file.episode))throw Error(`${file.episode}화 자막이 중복됩니다. 원하는 파일 하나만 선택해 주세요.`);numbers.add(file.episode);
      if(typeof file.text!=='string'||!['smi','srt','vtt','ass'].includes(file.format))throw Error('지원하는 자막 파일을 선택해 주세요.');
      const bytes=new TextEncoder().encode(file.text);total+=bytes.length;
      if(bytes.length>4*1024*1024||total>64*1024*1024)throw Error('자막은 파일당 4MB, 한 번에 총 64MB 이하만 지원합니다.');
      const key=file.episode===s.episode.episode?s.episode.key:`${s.episode.slug}:${file.episode}`;
      if(key===s.episode.key&&file.episode!==s.episode.episode||targetKeys.has(key))throw Error('수정한 화수와 재생 주소의 회차가 겹칩니다. 현재 화 파일만 선택하거나 작품 정보의 화수를 확인해 주세요.');targetKeys.add(key);
      parsed.push({...file,key,bytes,cues:parseSubtitle(file.text,file.format)});
    }
    // 현재 화 파일이 있으면 진행 중인 자동 검색을 먼저 멈춘다(검색 진행 표시 때문에 저장이 실패하거나 나중에 덮어쓰이지 않게).
    s=states.get(tabId)||s;if(message.episodeKey!==s.episode?.key)throw Error('파일을 여는 동안 작품이나 화가 바뀌었습니다. 현재 화에서 파일을 다시 열어주세요.');
    if(parsed.some(file=>file.key===s.episode.key)){selectionJobs.delete(tabId);s={...s,requestId:crypto.randomUUID(),translationRequested:false,status:s.cues.length?'ready':'idle',progress:''};states.set(tabId,s);}
    const importToken=s.requestId,currentKey=s.episode.key,values={},records=[];
    for(const file of parsed){
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',file.bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
      const episode={...s.episode,key:file.key,episode:file.episode};
      const selection={id:`local:${hash}`,title:String(file.name||`${file.episode}화 자막`).slice(0,200),creator:'내 파일',translation:false,sourceUrl:'',manual:true};
      const key=recordKey(episode,selection.id),saved=(await chrome.storage.local.get(key))[key];
      const next=replaceSubtitle({...s,episode},selection,file.cues,saved||{});
      values[key]={cues:next.cues,selection,offset:next.offset,appearance:next.appearance,manual:true,used:Date.now(),parserVersion};
      values[`choice:${episode.key}`]={id:selection.id,manual:true,enabled:true,episode};records.push(next);
    }
    const job=storageQueue.catch(()=>{}).then(async()=>{
      const now=states.get(tabId);if(now?.episode?.key!==currentKey||parsed.some(file=>file.key===currentKey)&&now.requestId!==importToken)throw Error('파일을 여는 동안 작품이나 자막 선택이 바뀌었습니다. 다시 열어주세요.');
      await chrome.storage.local.set(values);
    });storageQueue=job;await job;
    const saved=records.find(record=>record.episode.key===currentKey),now=states.get(tabId);
    if(saved&&now?.requestId===importToken){
      const next={...saved,playerReady:now.playerReady,playerFrameId:now.playerFrameId,siteConnected:now.siteConnected};states.set(tabId,next);await hideNativeEnglish(tabId,next);
      if(states.get(tabId)===next)await publish(tabId,next);
    }
    return {state:publicState(await getState(tabId)),importedCount:records.length};
  }
  if(message.type==='IMPORT') {
    if(message.translation&&(typeof message.expectedRequestId!=='string'||s.requestId!==message.expectedRequestId))throw Error('자막 선택이 바뀌어 번역이 취소되었습니다.');
    if(message.episodeKey!==undefined&&(message.episodeKey!==s.episode.key||message.episodeNumber!==s.episode.episode))throw Error('파일을 여는 동안 작품이나 화가 바뀌었습니다. 현재 화에서 파일을 다시 열어주세요.');
    if(typeof message.text!=='string'||message.text.length>4*1024*1024)throw Error('자막 파일은 4MB 이하만 지원합니다.');
    const cues=parseSubtitle(message.text,message.format),job=crypto.randomUUID();
    s={...s,requestId:job,translationRequested:false};states.set(tabId,s);selectionJobs.set(tabId,job);
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(message.text)))).map(b=>b.toString(16).padStart(2,'0')).join('');
    const selection={id:`local:${hash}`,title:String(message.name||'내 자막').slice(0,200),creator:message.translation?'Chrome 내장 번역':'내 파일',translation:!!message.translation,sourceUrl:'',manual:true};
    const saved=(await chrome.storage.local.get(recordKey(s.episode,selection.id)))[recordKey(s.episode,selection.id)];
    if((await getState(tabId)).requestId!==job)return {state:publicState(await getState(tabId))};
    const next=replaceSubtitle(s,selection,cues,saved||{});await saveSelection(next);
    if((await getState(tabId)).requestId!==job)return {state:publicState(await getState(tabId))};
    await hideNativeEnglish(tabId,next);
    if((await getState(tabId)).requestId!==job)return {state:publicState(await getState(tabId))};
    await publish(tabId,next);return {state:publicState(next)};
  }
  if(!s.cues.length)throw Error('자막을 먼저 불러와 주세요.');
  const previous=s;
  if(message.type==='POSITION') {
    const p=message.value;if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<10||p.x>90||p.y<0||p.y>80)throw Error('가로 위치는 10~90%, 세로 위치는 0~80%입니다.');
    s={...s,appearance:{...s.appearance,position:{x:p.x,y:p.y}}};
  }
  if(message.type==='OFFSET') {if(!Number.isFinite(message.value)||Math.abs(message.value)>3600)throw Error('보정값은 -3600~3600초입니다.');s={...s,offset:Math.round(message.value*10)/10};}
  if(message.type==='ENABLED')s={...s,enabled:!!message.value};
  if(message.type==='APPEARANCE') {
    const a=message.value;if(!a||!Number.isFinite(a.scale)||a.scale<0.5||a.scale>2||['background','outline','shadow'].some(k=>typeof a[k]!=='boolean'))throw Error('표시 설정을 확인하세요.');
    s={...s,appearance:{...s.appearance,scale:a.scale,background:a.background,outline:a.outline,shadow:a.shadow}};
  }
  if(message.type==='APPEARANCE'||message.type==='POSITION')await savePrefs(s.appearance);
  await saveSelection(s);if(states.get(tabId)!==previous)return {state:publicState(await getState(tabId))};await publish(tabId,s);return {state:publicState(s)};
}
chrome.runtime.onMessage.addListener((message,sender,respond)=>{handle(message,sender).then(respond).catch(e=>respond({error:e.message}));return true;});
chrome.tabs.onUpdated.addListener((tabId,change)=>{
  if(change.url&&(reanime(change.url)||states.has(tabId)))void syncTab(tabId).catch(()=>{});
});
chrome.tabs.onRemoved.addListener(tabId=>{states.delete(tabId);selectionJobs.delete(tabId);navigationJobs.delete(tabId);void chrome.storage.session.remove(`tab:${tabId}`);});
void resumeUpdatedTab().catch(()=>{});

// 새 버전 알림: 시작 시와 6시간마다 GitHub 릴리스를 확인한다.
const runUpdateCheck=force=>checkForUpdate({force}).catch(()=>{});
chrome.runtime.onInstalled.addListener(()=>{chrome.alarms.create('update-check',{periodInMinutes:360});void runUpdateCheck(true);});
chrome.runtime.onStartup.addListener(()=>{void runUpdateCheck(false);});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='update-check')void runUpdateCheck(true);});
