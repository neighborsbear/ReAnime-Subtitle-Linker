// manifest 표시와 별개로 실제 실행 코드의 버전을 확인한다.
export const buildVersion='0.2.58';
export async function ensureEngine(state,tabId,api=chrome) {
  if(state?.engineVersion===buildVersion)return false;
  const saved=(await api.storage.local.get('engineReloadAttempt')).engineReloadAttempt;
  if(saved===buildVersion)throw Error('검색 엔진 갱신을 확인하지 못했습니다. 확장 카드의 새로고침을 눌러 주세요.');
  await api.storage.local.set({engineReloadAttempt:buildVersion,pendingEngineUpdate:{version:buildVersion,tabId}});
  api.runtime.reload();return true;
}
export async function resumeUpdatedTab(api=chrome) {
  const pending=(await api.storage.local.get('pendingEngineUpdate')).pendingEngineUpdate;
  if(pending?.version!==buildVersion||!Number.isInteger(pending.tabId))return;
  await api.storage.local.remove('pendingEngineUpdate');
  const tab=await api.tabs.get(pending.tabId).catch(()=>null);
  if(/^https:\/\/reanime\.cz\/watch\/[a-z0-9-]+\?/.test(tab?.url||''))await api.tabs.reload(pending.tabId);
}
