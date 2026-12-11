import {activeCues} from './subtitles.mjs';

export function pipLines(state,time) {
  if(!state?.enabled)return [];
  return activeCues(state.cues||[],time,state.offset||0).flatMap(cue=>cue.runs.map(run=>run.text).join('').split(/\r\n?|\n/).filter(line=>/[^\s\u200b\u200c\u200d\ufeff]/u.test(line)));
}

function paint(canvas,video,state) {
  const ctx=canvas.getContext('2d'),{width,height}=canvas;
  ctx.shadowBlur=0;ctx.shadowOffsetY=0;
  ctx.drawImage(video,0,0,width,height);
  const lines=pipLines(state,video.currentTime);if(!lines.length)return;
  const appearance=state.appearance||{},x=(appearance.position?.x??50)/100,y=(appearance.position?.y??10)/100;
  const size=Math.max(16,height*.055*(appearance.scale||1)),gap=size*1.25,maxWidth=width*Math.min(.92,2*Math.min(x,1-x));
  ctx.font=`${size}px system-ui, sans-serif`;ctx.textAlign='center';ctx.textBaseline='bottom';
  const wrapped=[];
  for(const line of lines){let row='';for(const char of line){if(row&&ctx.measureText(row+char).width>maxWidth){wrapped.push(row);row='';}row+=char;}if(row)wrapped.push(row);}
  const bottom=Math.max(gap*wrapped.length,Math.min(height-size/4,height*(1-y)));
  for(let i=0;i<wrapped.length;i++){
    const text=wrapped[i],baseline=bottom-gap*(wrapped.length-i-1),textWidth=Math.min(maxWidth,ctx.measureText(text).width);
    ctx.shadowBlur=0;
    if(appearance.background){ctx.fillStyle='rgba(0,0,0,0.65)';ctx.fillRect(width*x-textWidth/2-6,baseline-size-3,textWidth+12,gap);}
    ctx.lineWidth=Math.max(2,size/16);ctx.strokeStyle='black';
    if(appearance.shadow){ctx.shadowColor='black';ctx.shadowBlur=size/8;ctx.shadowOffsetY=2;}
    if(appearance.outline)ctx.strokeText(text,width*x,baseline,maxWidth);
    ctx.fillStyle='white';ctx.fillText(text,width*x,baseline,maxWidth);
  }
}

export function createPipController({window:win=window,getVideo,getState,onChange=()=>{},onError=()=>{}}) {
  const doc=win.document;let job=null;
  const notify=()=>onChange({active:!!job?.active,pending:!!job&&!job.active});
  function clean(current) {
    if(current.cleaned)return;current.cleaned=true;
    win.clearInterval(current.timer);
    for(const [target,event,listener]of current.listeners)target.removeEventListener(event,listener);
    for(const stream of [current.stream,current.sourceStream])for(const track of stream?.getTracks()||[])track.stop();
    current.output?.pause();current.output?.remove();
    if(job===current){job=null;notify();}
  }
  async function close() {
    const current=job;if(!current)return;clean(current);
    if(doc.pictureInPictureElement===current.output)await doc.exitPictureInPicture().catch(()=>{});
  }
  async function open() {
    if(job)return;
    if(!doc.pictureInPictureEnabled)throw Error('이 브라우저에서는 자막 PIP 베타를 지원하지 않습니다.');
    const video=getVideo();if(!video||video.readyState<2)throw Error('HD-2 / Flixcloud 영상을 먼저 재생해 주세요.');
    const paused=video.paused;
    const canvas=doc.createElement('canvas');
    if(!canvas.captureStream||!video.requestPictureInPicture)throw Error('이 브라우저에서는 자막 PIP 베타를 지원하지 않습니다.');
    const ratio=Math.min(1,1280/video.videoWidth,720/video.videoHeight);
    canvas.width=Math.max(1,Math.round(video.videoWidth*ratio));canvas.height=Math.max(1,Math.round(video.videoHeight*ratio));
    const current={video,src:video.currentSrc,episodeKey:getState()?.episode?.key,listeners:[],active:false,cleaned:false};job=current;notify();
    const listen=(target,event,listener)=>{target.addEventListener(event,listener);current.listeners.push([target,event,listener]);};
    try {
      paint(canvas,video,getState());
      current.stream=canvas.captureStream(25);
      // 캡처 중인 원본 영상은 탭 전환 후에도 프레임 공급을 유지한다.
      current.sourceStream=video.captureStream?.();
      const output=doc.createElement('video');current.output=output;output.dataset.reanimePip='';output.muted=true;output.playsInline=true;output.srcObject=current.stream;
      output.style.cssText='position:fixed;width:1px;height:1px;left:-10000px;pointer-events:none';doc.body.append(output);
      listen(output,'leavepictureinpicture',()=>clean(current));
      listen(output,'pause',()=>{if(current.active&&output.paused&&!video.paused)video.pause();});
      listen(output,'play',()=>{if(current.active&&!output.paused&&video.paused)void video.play().catch(e=>{onError(e.message);void close();});});
      listen(video,'pause',()=>{if(current.active&&video.paused&&!output.paused)output.pause();});
      listen(video,'play',()=>{if(current.active&&!video.paused&&output.paused)void output.play().catch(e=>{onError(e.message);void close();});});
      listen(video,'ended',()=>void close());
      listen(win,'pagehide',()=>void close());
      current.timer=win.setInterval(()=>{
        if(current.cleaned)return;
        if(getVideo()!==video||video.currentSrc!==current.src||getState()?.episode?.key!==current.episodeKey){void close();return;}
        try{paint(canvas,video,getState());}catch(e){onError('PIP 영상을 갱신하지 못했습니다. 일반 재생 화면으로 돌아갑니다.');void close();}
      },40);
      await output.play();
      if(current.cleaned)return;
      await output.requestPictureInPicture();
      // PIP 진입으로 발생한 브라우저 재생 이벤트가 처리된 뒤 원본 상태를 복원한다.
      await new Promise(resolve=>win.setTimeout(resolve,50));
      if(current.cleaned){if(doc.pictureInPictureElement===output)await doc.exitPictureInPicture().catch(()=>{});return;}
      current.active=true;notify();
      if(paused)output.pause();else{if(video.paused)await video.play();if(output.paused)await output.play();}
    }catch(e){
      clean(current);
      if(e.name==='SecurityError')throw Error('이 영상의 보안 정책 때문에 자막 PIP를 만들 수 없습니다. 일반 재생 화면은 그대로 사용할 수 있습니다.');
      if(e.name==='NotAllowedError')throw Error('PIP를 열지 못했습니다. 영상 재생 후 자막 PIP 버튼을 다시 눌러 주세요.');
      throw e;
    }
  }
  return {open,close,get active(){return !!job?.active;}};
}
