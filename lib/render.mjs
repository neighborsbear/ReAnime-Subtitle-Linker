export function styleFor(original,appearance,height) {
  const unitScale=height/(original.referenceHeight||540),size=original.fontSize;
  let px=24;
  if(size)px=size.value*({px:1,pt:4/3,em:24,'%':0.24}[size.unit]||1);
  const fallback=appearance.fallback||{background:true,outline:true,shadow:true};
  const outline=original.outline||(fallback.outline?{width:2,color:'black'}:null),shadow=original.shadow||(fallback.shadow?{x:0,y:2,blur:4,color:'black'}:null);
  return {
    fontFamily:original.fontFamily?`${original.fontFamily}, system-ui, sans-serif`:'system-ui, sans-serif',
    fontSize:`${+(px*unitScale*appearance.scale).toFixed(3)}px`,
    fontWeight:original.fontWeight||'normal',fontStyle:original.fontStyle||'normal',
    color:original.color||'white',
    backgroundColor:appearance.background?(original.backgroundColor||(fallback.background?'rgba(0,0,0,0.6)':'transparent')):'transparent',
    webkitTextStroke:appearance.outline&&outline?`${+(outline.width*unitScale).toFixed(3)}px ${outline.color}`:'0px transparent',
    paintOrder:'stroke fill',
    textShadow:appearance.shadow&&shadow?`${shadow.x*unitScale}px ${shadow.y*unitScale}px ${shadow.blur*unitScale}px ${shadow.color}`:'none'
  };
}
export function renderCues(target,cues,appearance,height) {
  const {x=50,y=10}=appearance.position||{};
  Object.assign(target.style,{left:`${x}%`,right:'auto',bottom:`${y}%`,width:`${Math.min(92,2*Math.min(x,100-x))}%`,transform:'translateX(-50%)',fontSize:'0px'});
  const doc=target.ownerDocument,fragment=doc.createDocumentFragment();
  for(const cue of cues){
    const rows=[[]];
    for(const run of cue.runs)run.text.split(/\r\n?|\n/).forEach((text,i)=>{if(i)rows.push([]);if(text)rows.at(-1).push({...run,text});});
    const visible=rows.filter(row=>row.some(run=>/[^\s\u200b\u200c\u200d\ufeff]/u.test(run.text)));if(!visible.length)continue;
    const line=doc.createElement('div');line.style.whiteSpace='pre-wrap';line.style.lineHeight='1.2';
    visible.forEach((row,i)=>{if(i)line.append(doc.createTextNode('\n'));
      for(const run of row){const span=doc.createElement('span');span.textContent=run.text;Object.assign(span.style,styleFor(run.style,appearance,height));line.append(span);}
    });fragment.append(line);
  }
  target.replaceChildren(fragment);
}
