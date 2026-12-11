// GitHub 릴리스에서 새 버전을 확인한다.
// 압축해제 설치 확장은 Chrome이 스스로 갱신하지 못하므로, 새 버전을 알리고 다운로드 링크를 보여 준다.
export const repo='neighborsbear/ReAnime-Subtitle-Linker';
export const releasesPage=`https://github.com/${repo}/releases/latest`;
const key='updateInfo',interval=6*60*60*1000;

export function compareVersions(a,b) {
  const pa=String(a).replace(/^v/i,'').split('.').map(n=>parseInt(n,10)||0),pb=String(b).replace(/^v/i,'').split('.').map(n=>parseInt(n,10)||0);
  for(let i=0;i<Math.max(pa.length,pb.length);i++){const d=(pa[i]||0)-(pb[i]||0);if(d)return d>0?1:-1;}
  return 0;
}

export async function checkForUpdate({force=false,api=chrome}={}) {
  const current=api.runtime.getManifest().version;
  const saved=(await api.storage.local.get(key))[key];
  if(!force&&saved?.checkedAt&&Date.now()-saved.checkedAt<interval&&saved.current===current)return saved;
  const response=await fetch(`https://api.github.com/repos/${repo}/releases/latest`,{headers:{Accept:'application/vnd.github+json'},cache:'no-store'});
  if(response.status===404){const info={current,latest:current,available:false,checkedAt:Date.now()};await save(info,api);return info;}
  if(!response.ok)throw Error(`업데이트 확인 실패 (HTTP ${response.status})`);
  const release=await response.json();
  const latest=String(release.tag_name||'').replace(/^v/i,'');
  const asset=(release.assets||[]).find(a=>/\.zip$/i.test(a.name));
  const info={current,latest,available:!!latest&&compareVersions(latest,current)>0,page:release.html_url||releasesPage,download:asset?.browser_download_url||'',notes:String(release.body||'').slice(0,2000),checkedAt:Date.now()};
  await save(info,api);return info;
}

async function save(info,api) {
  await api.storage.local.set({[key]:info});
  await api.action.setBadgeText({text:info.available?'NEW':''}).catch(()=>{});
  if(info.available)await api.action.setBadgeBackgroundColor({color:'#d9822b'}).catch(()=>{});
}

export async function getUpdateInfo(api=chrome) {
  return (await api.storage.local.get(key))[key]||null;
}
