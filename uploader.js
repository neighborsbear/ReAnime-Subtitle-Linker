import {decodeSubtitle,parseSubtitle} from './lib/subtitles.mjs';
import {SUBTITLE_EXT,DEFAULT_BOARD,boardUrl,postIdFrom,arcaTitle,arcaBody,headerLine,titleKey,episodeOf,formatOf,normalizeText,sortItems,duplicates,fillArcaForm} from './lib/arca-upload.mjs';
import {findArcaSubtitles,blockedPage,ARCA_BOARDS} from './lib/arca.mjs';
import {readArcaViaTab} from './lib/arca-tab.mjs';
const $=id=>document.getElementById(id);
const STORE='arcaUpload',SETTINGS='arcaUploadSettings';
let items=[],progress={},tabId=null,pending=null,running=false,timer=null,nextId=1;

const status=text=>{$('status').textContent=text;};
const error=text=>{$('error').textContent=text||'';$('error').hidden=!text;};
const animeTitle=()=>$('title').value.trim();
const doneMap=()=>progress[titleKey(animeTitle())]||{};

async function saveSettings(){await chrome.storage.local.set({[SETTINGS]:{title:$('title').value,board:$('board').value,category:$('category').value,autoNext:$('autoNext').checked,delay:$('delay').value}});}
async function saveProgress(){await chrome.storage.local.set({[STORE]:progress});}

function render(){
  $('titlePreview').textContent=animeTitle()?`${arcaTitle(animeTitle(),1)} (${[...arcaTitle(animeTitle(),1)].length}자)`:'—';$('headerPreview').textContent=animeTitle()?headerLine(animeTitle(),1):'—';
  const list=sortItems(items),done=doneMap(),dup=duplicates(list);
  $('table').hidden=!list.length;$('rows').replaceChildren();
  for(const item of list){
    const tr=document.createElement('tr'),url=done[item.episode];
    const cell=(content,cls)=>{const td=document.createElement('td');if(cls)td.className=cls;td.append(content);tr.append(td);return td;};
    const include=document.createElement('input');include.type='checkbox';include.checked=item.include;include.disabled=!!item.error;
    include.onchange=()=>{item.include=include.checked;render();};cell(include);
    const ep=document.createElement('input');ep.type='number';ep.min='0.1';ep.step='0.1';ep.value=item.episode??'';
    ep.onchange=()=>{const n=Number(ep.value);item.episode=n>0?n:null;render();};cell(ep);
    cell(item.path,'file');cell(item.format.toUpperCase());cell(item.cues?String(item.cues):'—');cell(item.text.length.toLocaleString());
    const state=cell('','state');
    if(item.error){tr.className='bad';state.textContent=item.error;}
    else if(url){tr.className='done';const a=document.createElement('a');a.href=url;a.target='_blank';a.textContent='올림 ↗';
      const undo=document.createElement('button');undo.className='text-button';undo.textContent='취소';undo.title='올림 기록 지우기';
      undo.onclick=async()=>{delete progress[titleKey(animeTitle())][item.episode];await saveProgress();render();};state.append(a,' ',undo);}
    else if(item.existing&&!item.allowDuplicate){tr.className='warn';const a=document.createElement('a');a.href=item.existing;a.target='_blank';a.textContent='이미 있음 ↗';
      const force=document.createElement('button');force.className='text-button';force.textContent='그래도 올리기';force.title='중복 경고를 무시하고 이 화를 올립니다';
      force.onclick=()=>{item.allowDuplicate=true;item.include=true;error('');status(`${item.episode}화는 중복 확인 없이 올립니다. 다음 화 채우기를 눌러 주세요.`);render();};state.append(a,' ',force);}
    else if(item.include&&item.episode==null){tr.className='warn';state.textContent='화 번호 입력 필요';}
    else if(item.include&&dup.has(item.episode)){tr.className='warn';state.textContent='화 번호 중복';}
    else state.textContent=pending?.id===item.id?'작성 중':item.include?'대기':'제외';
    if(pending?.id===item.id)tr.classList.add('current');
    $('rows').append(tr);
  }
  const ready=list.filter(i=>i.include&&!i.error&&i.episode!=null&&!done[i.episode]).length;
  $('fileStatus').textContent=list.length?`파일 ${list.length}개 · 올릴 화 ${ready}개 · 올린 화 ${Object.keys(done).length}개`:'';
  $('start').disabled=running||!ready;$('stop').disabled=!running;
}

async function addFiles(fileList){
  const files=[...fileList].filter(f=>SUBTITLE_EXT.test(f.name)&&!/(?:^|\/)(?:__MACOSX|\.)/.test(f.webkitRelativePath||f.name));
  if(!files.length){status('선택한 곳에 자막 파일이 없습니다.');return;}
  for(const file of files){
    const path=file.webkitRelativePath||file.name;if(items.some(i=>i.path===path))continue;
    const item={id:nextId++,path,name:file.name,episode:episodeOf(file.name),include:true,text:'',format:'',cues:0,error:''};
    try{
      if(file.size>4*1024*1024)throw Error('4MB 초과');
      item.text=normalizeText(decodeSubtitle(new Uint8Array(await file.arrayBuffer())));item.format=formatOf(file.name,item.text);
      try{item.cues=parseSubtitle(item.text,item.format).length;}catch{throw Error('자막 시간을 읽지 못함');}
    }catch(e){item.error=e.message;item.include=false;}
    items.push(item);
  }
  status(`파일 ${files.length}개를 읽었습니다.`);render();
}

function nextItem(){const done=doneMap();return sortItems(items).find(i=>i.include&&!i.error&&i.episode!=null&&!done[i.episode]);}

function waitForLoad(id,timeout=30000){
  return new Promise((resolve,reject)=>{
    const t=setTimeout(()=>{chrome.tabs.onUpdated.removeListener(on);reject(Error('아카라이브 페이지가 열리지 않습니다.'));},timeout);
    const on=(tid,info)=>{if(tid===id&&info.status==='complete'){clearTimeout(t);chrome.tabs.onUpdated.removeListener(on);resolve();}};
    chrome.tabs.onUpdated.addListener(on);
  });
}
async function openWrite(url){
  if(tabId!==null){try{const loaded=waitForLoad(tabId);await chrome.tabs.update(tabId,{url,active:true});await loaded;return;}catch{tabId=null;}}
  const tab=await chrome.tabs.create({url,active:true});tabId=tab.id;await waitForLoad(tabId);
}

// 아카라이브 글을 읽는다. 보안 확인에 막히면 보이지 않는 탭으로 다시 읽는다.
async function readArca(url){
  let status=0;
  try{const r=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(15000)});status=r.status;if(r.ok){const html=await r.text();if(!blockedPage(html))return html;}}catch{}
  if(status===404)throw Error('HTTP 404');
  return readArcaViaTab(url);
}
// 같은 작품·같은 화 자막 글(본문 첫 줄 기준)이 이미 있으면 글 주소를 돌려준다.
async function existingPosts(episode){
  const r=await findArcaSubtitles({title:animeTitle(),aliases:[],season:null,episode},readArca);
  return r.candidates.map(c=>c.sourceUrl);
}

async function fillNext(){
  clearInterval(timer);timer=null;error('');
  const item=nextItem();
  if(!item){running=false;pending=null;status('모든 화를 올렸습니다.');render();return;}
  let board;try{board=boardUrl($('board').value);}catch(e){return stop(e.message);}
  // 같은 화 글이 이미 있으면 기존 글을 새 탭에 열고 멈춘다. '그래도 올리기'를 누른 화는 건너뛴다.
  if(ARCA_BOARDS.includes(board)&&!item.allowDuplicate){
    pending=item;render();status(`${item.episode}화 · 아카라이브에 이미 올라간 글이 있는지 확인 중…`);
    let found=[],checkError='';
    try{found=await existingPosts(item.episode);}catch(e){checkError=e.message;}
    if(!running){pending=null;render();return;}
    if(found.length){
      item.existing=found[0];pending=null;
      await chrome.tabs.create({url:found[0],active:true}).catch(()=>{});
      stop(`⚠ ${item.episode}화는 이미 올라간 자막이 있습니다. 기존 글을 새 탭에 열었습니다.\n중복이면 표에서 이 화의 체크를 끄고, 그래도 올리려면 표의 '그래도 올리기'를 누른 뒤 다시 시작해 주세요.`);
      return;
    }
    if(checkError)error(`${item.episode}화 중복 확인을 하지 못했습니다(${checkError}). 아카라이브에서 직접 확인해 주세요.`);
  }
  pending=item;render();status(`${item.episode}화 글쓰기 칸을 채우는 중…`);
  try{
    await openWrite(`${board}/write`);
    let result;
    for(let tries=0;tries<2&&!result?.ok;tries++){
      if(tries)await new Promise(r=>setTimeout(r,1500));
      [{result}]=await chrome.scripting.executeScript({target:{tabId},world:'MAIN',func:fillArcaForm,args:[{title:arcaTitle(animeTitle(),item.episode),text:arcaBody(animeTitle(),item.episode,item.text),category:$('category').value.trim()||'자막'}]});
    }
    if(!result?.ok)throw Error(result?.error||'글쓰기 칸을 채우지 못했습니다.');
    const tab=await chrome.tabs.get(tabId);await chrome.windows.update(tab.windowId,{focused:true}).catch(()=>{});
    status(`${item.episode}화 준비 완료 · 아카라이브 탭에서 내용을 확인하고 등록 버튼을 눌러 주세요.`);
    if(result.notes?.length)error(result.notes.join('\n'));
  }catch(e){stop(`${item.episode}화: ${e.message}`);}
  render();
}
function stop(message){running=false;pending=null;clearInterval(timer);timer=null;if(message){error(message);status('멈춤');}else status('멈췄습니다. 다시 시작하면 다음 화부터 이어서 채웁니다.');render();}

async function posted(url){
  const item=pending;pending=null;
  const key=titleKey(animeTitle());progress[key]={...progress[key],[item.episode]:url};await saveProgress();
  render();
  if(!running)return;
  if(!$('autoNext').checked){running=false;status(`${item.episode}화 등록 확인. 다음 화 채우기를 눌러 계속하세요.`);render();return;}
  if(!nextItem())return fillNext();
  let left=Math.max(0,Math.round(Number($('delay').value)||0));
  if(!left)return fillNext();
  const tick=()=>{if(left<=0){fillNext();return;}status(`${item.episode}화 등록 확인 · ${left}초 뒤 다음 화를 채웁니다.`);left--;};
  tick();timer=setInterval(tick,1000);
}
chrome.tabs.onUpdated.addListener((id,info,tab)=>{
  if(id!==tabId||!pending)return;
  const url=info.url||(info.status==='complete'?tab.url:'');if(!url)return;
  let board;try{board=boardUrl($('board').value);}catch{return;}
  if(postIdFrom(url,board))posted(url.split('#')[0]);
});
chrome.tabs.onRemoved.addListener(id=>{if(id===tabId){tabId=null;if(running)stop('아카라이브 탭이 닫혀서 멈췄습니다.');}});

$('start').onclick=async()=>{
  error('');
  if(!animeTitle())return error('작품명을 입력해 주세요.');
  try{boardUrl($('board').value);}catch(e){return error(e.message);}
  const list=items.filter(i=>i.include&&!i.error);
  if(list.some(i=>i.episode==null))return error('화 번호가 없는 파일이 있습니다. 표에서 번호를 입력하거나 제외해 주세요.');
  const dup=duplicates(items);if(dup.size)return error(`화 번호가 겹칩니다: ${[...dup].join(', ')}화`);
  await saveSettings();running=true;render();fillNext();
};
$('stop').onclick=()=>stop();
$('pickFolder').onclick=()=>$('folder').click();$('pickFiles').onclick=()=>$('files').click();
$('folder').onchange=e=>{addFiles(e.target.files);e.target.value='';};$('files').onchange=e=>{addFiles(e.target.files);e.target.value='';};
$('clear').onclick=()=>{if(running)return;items=[];render();status('대기 중');};
$('title').oninput=()=>{render();saveSettings();};
for(const id of ['board','category','autoNext','delay'])$(id).onchange=saveSettings;
$('loadTitle').onclick=async()=>{
  error('');
  try{
    const slug=new URL($('reanimeUrl').value.trim()).pathname.match(/^\/anime\/([a-z0-9-]+)/)?.[1];
    if(!slug)throw Error('ReAnime 작품 주소를 확인해 주세요. 예: https://reanime.cz/anime/...');
    const r=await fetch(`https://reanime.cz/api/v1/anime/${slug}`,{credentials:'omit'});if(!r.ok)throw Error(`ReAnime 연결 실패 (HTTP ${r.status})`);
    const t=(await r.json()).title||{},name=t.english||t.romaji||Object.values(t).find(v=>typeof v==='string');
    if(!name)throw Error('작품 제목을 읽지 못했습니다.');
    $('title').value=name;render();saveSettings();status(`작품명: ${name}`);
  }catch(e){error(e.message);}
};

const stored=await chrome.storage.local.get([STORE,SETTINGS]);
progress=stored[STORE]||{};
const s=stored[SETTINGS]||{};
$('title').value=s.title||'';$('board').value=s.board||DEFAULT_BOARD;$('category').value=s.category||'자막';$('autoNext').checked=s.autoNext!==false;$('delay').value=s.delay??1;
render();
