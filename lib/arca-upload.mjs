import {filenameEpisode} from './zip.mjs';
import {arcaTitle,arcaBody,headerLine} from './arca.mjs';
export {arcaTitle,arcaBody,headerLine};
// 아카라이브 반자동 업로드: 글쓰기 칸만 채우고 등록 버튼은 사용자가 직접 누른다.
export const SUBTITLE_EXT=/\.(txt|srt|smi|sami|ass|ssa|vtt)$/i;
export const DEFAULT_BOARD='https://arca.live/b/gamedata';
export function boardUrl(value) {
  const u=new URL(String(value||'').trim()||DEFAULT_BOARD);
  const m=u.pathname.match(/^\/b\/([a-z0-9_-]+)/i);
  if(u.protocol!=='https:'||u.hostname!=='arca.live'||!m)throw Error('아카라이브 채널 주소를 입력해 주세요. 예: https://arca.live/b/gamedata 또는 https://arca.live/b/datark');
  return `https://arca.live/b/${m[1]}`;
}
// 글 등록 후 이동하는 개별 글 주소(/b/채널/글번호)인지 확인한다.
export function postIdFrom(url,board) {
  try{const u=new URL(url),b=new URL(board);if(u.origin!==b.origin)return null;
    const m=u.pathname.match(/^\/b\/([a-z0-9_-]+)\/(\d+)\/?$/i);return m&&`/b/${m[1]}`===b.pathname?m[2]:null;}catch{return null;}
}
export const titleKey=t=>String(t).normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'').toLowerCase();
// 파일명 번호를 읽고, 없으면 사용자가 직접 입력하도록 null로 둔다.
export function episodeOf(name){const n=filenameEpisode(name);return Number.isFinite(n)&&n>0?n:null;}
export function formatOf(name,text) {
  if(/<sync\b/i.test(text))return 'smi';
  if(/^\[Events\]/im.test(text)&&/^Dialogue:/im.test(text))return 'ass';
  if(/^WEBVTT/i.test(text))return 'vtt';
  if(/-->/.test(text))return 'srt';
  const ext=name.match(/\.([^.]+)$/)?.[1]?.toLowerCase();return ext==='sami'?'smi':ext==='ssa'?'ass':ext||'txt';
}
export function normalizeText(text){return String(text).replace(/^﻿/,'').replace(/\r\n?/g,'\n').replace(/\s+$/,'')+'\n';}
export function sortItems(items){return [...items].sort((a,b)=>(a.episode??Infinity)-(b.episode??Infinity)||a.path.localeCompare(b.path,'ko',{numeric:true}));}
export function duplicates(items){const seen=new Map();for(const i of items)if(i.include&&i.episode!=null)seen.set(i.episode,(seen.get(i.episode)||0)+1);return new Set([...seen].filter(([,n])=>n>1).map(([e])=>e));}

// 아래 함수는 아카라이브 탭(MAIN world)에서 그대로 실행되므로 바깥 변수를 쓰지 않는다.
export async function fillArcaForm({title,text,category}) {
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  const visible=el=>!!el&&el.getClientRects().length>0;
  const pick=selectors=>{for(const s of selectors)for(const el of document.querySelectorAll(s))if(visible(el)||el.type==='hidden')return el;return null;};
  const titleSelectors=['input[name="title"]','#inputTitle','input.title','input[placeholder*="제목"]'];
  const editorSelectors=['.fr-element[contenteditable="true"]','.write-body [contenteditable="true"]','.article-write [contenteditable="true"]','form [contenteditable="true"]','[contenteditable="true"]'];
  let titleEl=null,editor=null;
  for(let i=0;i<60&&!(titleEl&&editor);i++){titleEl=pick(titleSelectors);editor=pick(editorSelectors);if(!(titleEl&&editor))await sleep(250);}
  if(!/\/write\b/.test(location.pathname))return {ok:false,error:`글쓰기 화면이 아닙니다 (${location.pathname}). 로그인 상태와 글쓰기 권한을 확인해 주세요.`};
  if(!titleEl)return {ok:false,error:'제목 입력칸을 찾지 못했습니다.'};
  if(!editor)return {ok:false,error:'본문 편집기를 찾지 못했습니다.'};
  const notes=[];
  // 카테고리: select → 라디오 → 같은 이름의 버튼/라벨 순서로 찾는다.
  let categoryDone=false;
  const same=t=>String(t||'').replace(/\s+/g,'').trim()===String(category).replace(/\s+/g,'');
  for(const sel of document.querySelectorAll('select')){
    const opt=[...sel.options].find(o=>same(o.textContent)||same(o.value));
    if(opt&&(/categ/i.test(sel.name+sel.id)||!categoryDone)){sel.value=opt.value;sel.dispatchEvent(new Event('input',{bubbles:true}));sel.dispatchEvent(new Event('change',{bubbles:true}));categoryDone=true;break;}
  }
  if(!categoryDone)for(const radio of document.querySelectorAll('input[type="radio"]')){
    const label=radio.closest('label')||document.querySelector(`label[for="${CSS.escape(radio.id||'')}"]`);
    if(same(label?.textContent)||same(radio.value)){radio.click();categoryDone=radio.checked;if(categoryDone)break;}
  }
  if(!categoryDone){
    const form=titleEl.closest('form')||document;
    const el=[...form.querySelectorAll('label,button,a,span,li')].find(e=>visible(e)&&same(e.textContent)&&!e.closest('.fr-box,[contenteditable]'));
    if(el){el.click();categoryDone=true;notes.push('카테고리 버튼을 눌렀습니다. 선택됐는지 확인해 주세요.');}
  }
  if(!categoryDone)notes.push(`카테고리 「${category}」를 찾지 못했습니다. 직접 선택해 주세요.`);
  // 제목: React 등 프레임워크도 값을 인식하도록 기본 setter와 input 이벤트를 쓴다.
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(titleEl,title);titleEl.dispatchEvent(new Event('input',{bubbles:true}));titleEl.dispatchEvent(new Event('change',{bubbles:true}));
  // 본문: 줄마다 문단으로 넣고 <, >는 글자로 표시되게 이스케이프한다(SMI 태그 보존).
  const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const html=text.replace(/\n$/,'').split('\n').map(l=>l.trim()?`<p>${esc(l)}</p>`:'<p><br></p>').join('');
  const lines=text.split('\n').map(l=>l.trim()).filter(Boolean),first=lines[0]||'',last=lines.at(-1)||'';
  const flat=s=>String(s).replace(/\s+/g,'');
  const filled=()=>flat(editor.innerText).includes(flat(first))&&flat(editor.innerText).includes(flat(last));
  let method='';
  const F=window.FroalaEditor;
  const instance=F?.INSTANCES?.find(i=>i.el===editor||i.$el?.[0]===editor||i.el?.contains?.(editor)||editor.contains?.(i.el));
  if(instance){try{instance.html.set(html);instance.undo?.saveStep?.();instance.events?.trigger?.('contentChanged');method='froala';}catch{}}
  if(!filled()){
    editor.focus();
    const sel=getSelection(),range=document.createRange();range.selectNodeContents(editor);sel.removeAllRanges();sel.addRange(range);
    const data=new DataTransfer();data.setData('text/plain',text);data.setData('text/html',html);
    const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
    editor.dispatchEvent(event);await sleep(300);
    if(event.defaultPrevented&&filled())method='paste';
  }
  if(!filled()){editor.innerHTML=html;editor.dispatchEvent(new InputEvent('input',{bubbles:true}));method='dom';}
  for(const area of document.querySelectorAll('textarea[name="content"]'))area.value=editor.innerHTML;
  if(!filled())return {ok:false,error:'본문을 넣었지만 확인되지 않았습니다. 본문을 직접 붙여 넣어 주세요.',notes};
  titleEl.scrollIntoView({block:'center'});
  return {ok:true,method,category:categoryDone,notes};
}
