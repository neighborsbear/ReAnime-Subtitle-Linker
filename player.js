(() => {
  if(!Array.from(location.ancestorOrigins||[]).includes('https://reanime.cz'))return;
  // 지원 플레이어가 자체 자막을 초기화하기 전에 적용한다.
  try {localStorage.setItem('artplayer-subtitle-pref-sub','off');localStorage.setItem('artplayer-subtitle-pref-dub','off');}catch{}
  let state=null,video=null,host=null,target=null,last='',alive=true,stateRevision=0,englishActive=false,pip=null,pipButton=null,pipNotice=null,reconnect=null,boundKey='';
  // 이 플레이어가 맡은 화. 화를 넘기면 주소가 먼저 바뀌고 이 문서는 잠시 남으므로, 다른 화에서는 연결하거나 자막을 그리지 않는다.
  const bound=chrome.runtime.sendMessage({type:'PLAYER_BIND'}).then(r=>{boundKey=r?.episodeKey||'';}).catch(()=>{});
  const mine=()=>!boundKey||!state?.episode||state.episode.key===boundKey;
  chrome.runtime.onMessage.addListener((message,sender,respond)=>{
    if(sender.id!==chrome.runtime.id)return;
    if(message.type==='STATE'){stateRevision++;state=message.state;last='';
      // 화가 바뀌어 백그라운드가 플레이어 연결을 잊었으면 다시 알린다(내장 한국어 자막 확인에 필요).
      if(state?.episode&&mine()&&!state.playerReady&&video&&reconnect)reconnect();}
    if(message.type==='ENGLISH_SOURCE'||message.type==='TRACK_SOURCE'){
      if(message.type==='ENGLISH_SOURCE')englishActive=true;
      import(chrome.runtime.getURL('lib/translation.mjs')).then(({loadTrackSubtitle})=>loadTrackSubtitle(message.track||[...document.scripts].map(s=>s.textContent).join('\n'))).then(respond).catch(e=>respond({error:e.message}));return true;
    }
  });
  Promise.all([import(chrome.runtime.getURL('lib/render.mjs')),import(chrome.runtime.getURL('lib/subtitles.mjs')),import(chrome.runtime.getURL('lib/pip.mjs'))]).then(([{renderCues},{activeCues},{createPipController}])=>{
    const notice=text=>{if(pipNotice){pipNotice.textContent=text;pipNotice.hidden=!text;}};
    pip=createPipController({getVideo:()=>video,getState:()=>state,onError:notice,onChange:status=>{if(pipButton){pipButton.disabled=status.pending;pipButton.textContent=status.pending?'PIP 준비 중…':status.active?'자막 PIP 닫기':'자막 PIP · 베타';}}});
    const disable=()=>{if(!englishActive)for(const t of video?.textTracks||[])t.mode='disabled';};
    const connect=async()=>{await bound;const revision=stateRevision;try{const r=await chrome.runtime.sendMessage({type:'PLAYER_READY',episodeKey:boundKey});if(!boundKey)boundKey=r?.state?.episode?.key||'';if(r?.state&&revision===stateRevision){state=r.state;last='';}}catch{alive=false;}};
    let reconnecting=0;reconnect=()=>{const now=Date.now();if(now-reconnecting<3000)return;reconnecting=now;void connect();};
    const observe=new MutationObserver(()=>attach());
    function attach(){
      const v=document.querySelector('video:not([data-reanime-pip])');if(!v)return;
      if(v!==video){if(video)video.removeEventListener('loadedmetadata',disable);video=v;disable();video.addEventListener('loadedmetadata',disable);last='';void connect();}
      const parent=video.closest('.art-video-player')||video.parentElement;
      if(host?.parentElement!==parent){host?.remove();host=document.createElement('div');host.id='reanime-ko-captions';
        Object.assign(host.style,{position:'absolute',inset:'0',pointerEvents:'none',zIndex:'25'});
        const root=host.attachShadow({mode:'open'});target=document.createElement('div');Object.assign(target.style,{position:'absolute',bottom:'10%',left:'4%',right:'4%',textAlign:'center',pointerEvents:'none'});
        const controlsStyle=document.createElement('style');controlsStyle.textContent='button{transition:opacity .2s ease,visibility .2s ease}:host-context(.art-video-player:not(.art-control-show):not(.art-hover)) button{opacity:0;visibility:hidden;pointer-events:none!important}';
        pipButton=document.createElement('button');pipButton.textContent=pip.active?'자막 PIP 닫기':'자막 PIP · 베타';pipButton.title='한국어 자막과 함께 PIP로 보기 · PC Chrome 베타';pipButton.style.cssText='position:absolute;top:12px;right:12px;padding:7px 10px;border:1px solid #9ed7ff60;border-radius:8px;background:#101925e8;color:#eaf0fa;font:12px system-ui,sans-serif;cursor:pointer;pointer-events:auto';
        pipButton.onclick=async event=>{event.stopPropagation();notice('');try{if(pip.active)await pip.close();else await pip.open();}catch(e){notice(e.message);}};
        pipNotice=document.createElement('small');pipNotice.hidden=true;pipNotice.style.cssText='position:absolute;top:50px;right:12px;max-width:80%;padding:8px;background:#101925ed;color:#eaf0fa;font:12px/1.5 system-ui,sans-serif;white-space:normal';root.append(controlsStyle,target,pipButton,pipNotice);parent.append(host);last='';}
    }
    function draw(){
      if(!alive){void pip.close();host?.remove();observe.disconnect();return;}
      if(video&&target&&state){const cues=state.enabled&&mine()?activeCues(state.cues||[],video.currentTime,state.offset):[];
        const height=video.clientHeight||540,key=JSON.stringify([cues,state.appearance,height]);
        if(key!==last){renderCues(target,cues,state.appearance,height);last=key;}}
      requestAnimationFrame(draw);
    }
    const start=()=>{observe.observe(document.documentElement,{childList:true,subtree:true});attach();draw();};
    if(document.documentElement)start();else document.addEventListener('DOMContentLoaded',start,{once:true});
  }).catch(()=>{});
})();
