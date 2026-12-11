export function initialState(episode=null) {
  return {episode,requestId:'',status:'idle',candidates:[],selectedId:null,selection:null,manual:false,enabled:true,offset:0,appearance:{scale:1,background:false,outline:false,shadow:false},cues:[],error:'',issues:[],progress:'',playerReady:false};
}
export function initialAppearance(cues) {
  const styles=cues.flatMap(c=>c.runs.map(r=>r.style));
  const effects={background:styles.some(s=>s.backgroundColor&&s.backgroundColor!=='transparent'),outline:styles.some(s=>s.outline?.width>0),shadow:styles.some(s=>s.shadow&&(s.shadow.x||s.shadow.y||s.shadow.blur))};
  return {scale:1,...effects,fallback:Object.fromEntries(Object.entries(effects).map(([key,exists])=>[key,!exists]))};
}
export function beginSearch(state,episode) {
  const next=state.episode?.key===episode.key?{...state}:initialState(episode);
  return {...next,episode,requestId:crypto.randomUUID(),status:'searching',searchStatus:null,error:'',progress:''};
}
export function acceptResult(state,requestId,result) {
  if(state.requestId!==requestId)return state;
  return {...state,episode:result.episode||state.episode,candidates:result.candidates||[],issues:result.issues||[],sources:result.sources||[],error:result.error||'',status:state.cues.length?'ready':result.status,searchStatus:result.status,progress:''};
}
export function replaceSubtitle(state,selection,cues,savedSettings={}) {
  if(!cues.length)throw Error('교체할 자막이 비어 있습니다.');
  return {...state,status:'ready',searchStatus:null,selection,selectedId:selection.id,manual:!!selection.manual,cues,offset:savedSettings.offset??0,appearance:savedSettings.appearance||initialAppearance(cues),enabled:true,translationRequested:false,error:'',progress:'',requestId:crypto.randomUUID()};
}
export function needsSearchReview(s) {
  return !!s.episode&&s.status!=='searching'&&!s.progress&&!!(s.error||['review','not-found','unsupported','error','identity-unresolved','anime-not-found','source-not-found'].includes(s.searchStatus||s.status));
}
export const isTranslation=selection=>selection?.translation===true||selection?.creator==='Chrome 내장 번역';
