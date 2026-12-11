// 자막은 실행 가능한 HTML이 아니라 텍스트와 허용된 스타일 값으로 변환한다.
export function decodeSubtitle(bytes) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', {fatal:true}).decode(bytes); }
  catch { return new TextDecoder('euc-kr').decode(bytes); }
}
export function entities(s) {
  const named={nbsp:' ',lt:'<',gt:'>',amp:'&',quot:'"',apos:"'"};
  return String(s).replace(/&(#x[\da-f]+|#\d+|nbsp|lt|gt|amp|quot|apos);/gi, (all,n)=>{
    if(n[0]!=='#')return named[n.toLowerCase()]??all;
    const num=n[1].toLowerCase()==='x'?parseInt(n.slice(2),16):Number(n.slice(1));
    return num>0&&num<=0x10ffff?String.fromCodePoint(num):'';
  });
}
function color(v) {
  v=String(v||'').trim().toLowerCase();
  return /^(#[\da-f]{3,8}|[a-z]{3,24}|rgba?\([\d.,%\s]+\))$/.test(v)?v:undefined;
}
function family(v) { v=String(v||'').trim(); return v && !/[;{}()<>\\]|url\s*\(/i.test(v)?v.slice(0,160):undefined; }
function size(v) { const m=String(v||'').match(/^([\d.]+)(px|pt|em|%)$/i); return m&&+m[1]>0&&+m[1]<=1000?{value:+m[1],unit:m[2].toLowerCase()}:undefined; }
function cssStyle(css='') {
  const out={};
  for(const part of css.split(';')) {
    const split=part.indexOf(':'); if(split<0)continue;
    const key=part.slice(0,split).trim().toLowerCase(),v=part.slice(split+1).trim();
    if(key==='font-family')out.fontFamily=family(v);
    if(key==='font-size')out.fontSize=size(v);
    if(key==='color')out.color=color(v);
    if(key==='background-color'||key==='background')out.backgroundColor=color(v);
    if(key==='font-weight'&&/^(normal|bold|[1-9]00)$/.test(v))out.fontWeight=v;
    if(key==='font-style'&&/^(normal|italic)$/.test(v))out.fontStyle=v;
    if(key==='text-shadow') {
      const m=v.match(/^(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px\s+(.+)$/);
      if(m&&color(m[4]))out.shadow={x:+m[1],y:+m[2],blur:+m[3],color:color(m[4])};
    }
    if(key==='-webkit-text-stroke') {
      const m=v.match(/^([\d.]+)px\s+(.+)$/); if(m&&color(m[2]))out.outline={width:+m[1],color:color(m[2])};
    }
  }
  return Object.fromEntries(Object.entries(out).filter(([,v])=>v!==undefined));
}
function attr(tag,name) {
  const m=tag.match(new RegExp('\\b'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))','i'));
  return m?entities(m[1]??m[2]??m[3]):'';
}
function rules(text) {
  const out={base:{},classes:{}};
  const blocks=[...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m=>m[1]);
  blocks.push(...[...text.matchAll(/(?:^|\n)STYLE\s*\n([\s\S]*?)(?=\n\s*\n|$)/g)].map(m=>m[1]));
  for(const block of blocks)for(const m of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel=m[1].replace(/<!--[\s\S]*?$/,'').trim();
    if(/^(p|::cue)$/i.test(sel))Object.assign(out.base,cssStyle(m[2]));
    const cls=sel.match(/^(?:p)?\.([\w-]+)$|^::cue\(\.([\w-]+)\)$/i);
    if(cls)out.classes[(cls[1]||cls[2]).toLowerCase()]=cssStyle(m[2]);
  }
  // SAMI wraps CSS in legacy HTML comments.
  if(text.includes('<!--'))return rules(text.replace(/<!--|-->/g,''));
  return out;
}
function markupRuns(html,base={},classes={}) {
  html=html.replace(/<!--[\s\S]*?-->/g,'').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'');
  const runs=[],stack=[{tag:'',style:{...base}}];
  for(const token of html.match(/<[^>]*>|[^<]+/g)||[]) {
    if(token[0]!=='<') { const text=entities(token); if(text)runs.push({text,style:{...stack.at(-1).style}}); continue; }
    const m=token.match(/^<\s*(\/?)\s*([\w-]+)/); if(!m)continue;
    const tag=m[2].toLowerCase();
    if(tag==='br'){runs.push({text:'\n',style:{...stack.at(-1).style}});continue;}
    if(m[1]) { const i=stack.findLastIndex(s=>s.tag===tag);if(i>0)stack.splice(i);continue; }
    if(!['font','span','p','b','i','u','c'].includes(tag))continue;
    if(tag==='p')stack.splice(1);
    const style={...stack.at(-1).style};
    const cls=(attr(token,'class')||token.match(/^<c\.([\w-]+)/)?.[1]||'').toLowerCase();
    Object.assign(style,classes[cls]||{},cssStyle(attr(token,'style')));
    if(tag==='font') {
      if(color(attr(token,'color')))style.color=color(attr(token,'color'));
      if(family(attr(token,'face')))style.fontFamily=family(attr(token,'face'));
      const n=Number(attr(token,'size'));if(n>=1&&n<=7)style.fontSize={value:[0,10,13,16,18,24,32,48][n],unit:'px'};
    }
    if(tag==='b')style.fontWeight='bold';if(tag==='i')style.fontStyle='italic';
    stack.push({tag,style});
  }
  return trimRuns(runs);
}
function trimRuns(runs) {
  while(runs.length&&!runs[0].text.trim())runs.shift();while(runs.length&&!runs.at(-1).text.trim())runs.pop();
  if(runs.length){runs[0].text=runs[0].text.trimStart();runs.at(-1).text=runs.at(-1).text.trimEnd();}
  return runs;
}
function time(s) { const nums=s.trim().replace(',','.').split(':').map(Number);return nums.reduce((a,b)=>a*60+b,0); }
function cue(start,end,runs){return {start,end,text:runs.map(r=>r.text).join(''),runs};}
function assColor(v) {
  const s=String(v||'').replace(/^&H/i,'').replace(/&$/,'').padStart(8,'0');
  if(!/^[\da-f]{8}$/i.test(s))return undefined;
  return `rgba(${parseInt(s.slice(6,8),16)},${parseInt(s.slice(4,6),16)},${parseInt(s.slice(2,4),16)},${+(1-parseInt(s.slice(0,2),16)/255).toFixed(3)})`;
}
function ass(text) {
  let section='',format=[],styles={},cues=[];
  const height=Number(text.match(/PlayResY:\s*(\d+)/i)?.[1])||288;
  for(const line of text.split('\n')) {
    if(line.startsWith('[')){section=line.toLowerCase();continue;}
    if(/^Format:/i.test(line)){format=line.slice(7).split(',').map(s=>s.trim().toLowerCase());continue;}
    const m=line.match(/^(Style|Dialogue):\s*(.*)$/i);if(!m)continue;
    const parts=m[2].split(','),obj={}; format.forEach((k,i)=>obj[k]=i===format.length-1?parts.slice(i).join(','):parts[i]?.trim());
    if(section.includes('styles')) {
      const st={fontFamily:family(obj.fontname),fontSize:{value:+obj.fontsize||24,unit:'px'},referenceHeight:height,color:assColor(obj.primarycolour),fontWeight:+obj.bold?'bold':'normal',fontStyle:+obj.italic?'italic':'normal'};
      if(+obj.borderstyle===3)st.backgroundColor=assColor(obj.outlinecolour);
      else if(+obj.outline>0)st.outline={color:assColor(obj.outlinecolour)||'black',width:+obj.outline};
      if(+obj.shadow>0)st.shadow={color:assColor(obj.backcolour)||'black',x:+obj.shadow,y:+obj.shadow,blur:0};
      styles[obj.name]=st;
    } else if(section==='[events]'&&m[1].toLowerCase()==='dialogue') {
      const base=styles[obj.style]||{},runs=[];let st={...base},drawing=false;
      for(const tok of (obj.text||'').match(/\{[^}]*\}|[^{}]+/g)||[]) {
        if(tok[0]!=='{'){if(!drawing)runs.push({text:tok.replace(/\\[Nn]/g,'\n').replace(/\\h/g,' '),style:{...st}});continue;}
        const clean=tok.slice(1,-1).replace(/\\t\([^)]*\)/g,'');
        for(const cmd of clean.split('\\').slice(1)) {
          if(/^r/.test(cmd)){st={...(styles[cmd.slice(1)]||base)};continue;}
          if(/^fn/.test(cmd)&&family(cmd.slice(2)))st.fontFamily=family(cmd.slice(2));
          if(/^fs[\d.]+$/.test(cmd))st.fontSize={value:+cmd.slice(2),unit:'px'};
          const c=cmd.match(/^(1?c|3c|4c)(&H[\da-f]+&?)$/i);
          if(c){const v=assColor(c[2]);if(c[1]==='c'||c[1]==='1c')st.color=v;else if(c[1]==='3c')st.outline={...(st.outline||{width:2}),color:v};else st.shadow={...(st.shadow||{x:2,y:2,blur:0}),color:v};}
          if(/^bord[\d.]+$/.test(cmd))st.outline={color:st.outline?.color||'black',width:+cmd.slice(4)};
          if(/^shad[\d.]+$/.test(cmd)){const n=+cmd.slice(4);st.shadow={color:st.shadow?.color||'black',x:n,y:n,blur:0};}
          if(/^p\d+$/.test(cmd))drawing=+cmd.slice(1)>0;
        }
      }
      cues.push(cue(time(obj.start||''),time(obj.end||''),trimRuns(runs)));
    }
  }
  return cues;
}
export function parseSubtitle(raw,format='') {
  const text=String(raw).replace(/^\ufeff/,'').replace(/\r/g,'');let cues=[];const css=rules(text);
  if(/<sync\b/i.test(text)) {
    const korean=text.match(/\.([\w-]+)\s*\{[^}]*lang\s*:\s*ko(?:-kr)?/i)?.[1]||'KRCC';
    const classes=[...text.matchAll(/<p\b[^>]*>/gi)].map(m=>attr(m[0],'class').toLowerCase()).filter(Boolean);
    const selectedClass=classes.includes(korean.toLowerCase())?korean.toLowerCase():classes[0];
    const sync=[...text.matchAll(/<sync\b[^>]*\bstart\s*=\s*["']?(\d+)[^>]*>([\s\S]*?)(?=<sync\b|$)/gi)];
    cues=sync.map((m,i)=>{
      let body=m[2];const paragraphs=[...body.matchAll(/<p\b([^>]*)>([\s\S]*?)(?=<p\b|$)/gi)];
      if(selectedClass){const selected=paragraphs.find(p=>attr('<p '+p[1]+'>','class').toLowerCase()===selectedClass);body=selected?selected[0]:'';}
      // SAMI는 HTML이므로 소스 파일의 개행은 공백이고 <br>만 표시 줄바꿈이다.
      body=body.replace(/[\t\n ]*<br\b[^>]*>[\t\n ]*/gi,'<br>').replace(/[\t\n ]+/g,' ');
      return cue(+m[1]/1000,i+1<sync.length?+sync[i+1][1]/1000:+m[1]/1000+5,markupRuns(body,css.base,css.classes));
    });
  } else if(/^\[Events\]/im.test(text)||format.toLowerCase()==='ass')cues=ass(text);
  else {
    for(const block of text.split(/\n\s*\n/)) {
      const m=block.match(/(?:^|\n)((?:\d+:)?\d{2}:\d{2}[.,]\d+)\s*-->\s*((?:\d+:)?\d{2}:\d{2}[.,]\d+)[^\n]*\n([\s\S]*)$/);
      if(m)cues.push(cue(time(m[1]),time(m[2]),markupRuns(m[3],css.base,css.classes)));
    }
  }
  cues=cues.filter(c=>c.text.trim());
  if(!cues.length||cues.some(c=>!Number.isFinite(c.start)||!Number.isFinite(c.end)||c.start<0||c.end<=c.start))throw Error('유효한 자막 시간과 대사를 찾지 못했습니다. SMI/SRT/VTT/ASS 파일을 확인하세요.');
  if(cues.length>30000)throw Error('자막 항목이 너무 많습니다.');
  return cues.sort((a,b)=>a.start-b.start);
}
export function activeCues(cues,videoTime,offset=0) {const t=videoTime-offset;return cues.filter(c=>t>=c.start&&t<c.end);}
