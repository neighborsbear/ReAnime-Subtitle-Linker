import {decodeSubtitle} from './subtitles.mjs';
import {extractSubtitles,filenameEpisode,hasFilenameNumber,isSpecial,isArchive} from './zip.mjs';

const usable=/\.(smi|srt|vtt|ass|zip|7z|rar)$/i;
const limitText='자막은 파일당 4MB, 한 번에 총 64MB 이하만 지원합니다.';
const versionOf=name=>{const text=name.normalize('NFKC'),v=text.match(/\bv(?:er)?\.?\s*(\d+(?:\.\d+)?)\b/i);return (v?+v[1]:0)+(/수정|재업|최종|\bfix(?:ed)?\b|\bfinal\b/i.test(text)?0.5:0);};
// 화 번호 뒤에 붙은 버전 표시(01 v2, 01화 수정본)는 떼고 화 번호를 읽는다.
const numberOf=name=>filenameEpisode(name.replace(/[\s._-]*[([]?(?:v(?:er)?\.?\s*\d+(?:\.\d+)?|수정본?|최종본?|fix(?:ed)?|final)[)\]]?(?=\.[^.]+$)/i,''));
// 파일명(S02E03)이나 폴더명(Season 2, 시즌 2, 2기, S2)에 적힌 시즌.
const seasonOf=(filename,dir)=>{const m=filename.match(/S(\d+)E\d+/i)||dir.split('/').reverse().map(part=>part.match(/(?:\bSeason|시즌)\s*0*(\d+)/i)||part.match(/(\d+)\s*기(?![가-힣])/)||part.match(/^S0*(\d+)$/i)).find(Boolean);return m?Number(m[1]):null;};
// 같은 화 파일이 여럿이면 버전 표시 → 수정한 날짜 → 스타일이 많은 형식 순으로 고른다.
const formatRank={ass:3,smi:2,srt:1,vtt:0};
const newer=(a,b)=>versionOf(b.name)-versionOf(a.name)||b.modified-a.modified||formatRank[b.format]-formatRank[a.format];

// 파일 하나: 파일명의 번호와 관계없이 지금 보는 화에만 쓴다.
// 여러 파일·묶음 압축: 파일명의 번호에 맞는 화에 나눈다. 헷갈리는 파일이 있으면 멈춘다.
// 폴더(folder): 하위 폴더까지 읽고, 자막이 아니거나 화를 알 수 없는 파일은 건너뛰고 알린다.
export async function prepareSubtitleFiles(files,episode,{folder=false}={}){
  if(folder){files=files.filter(file=>usable.test(file.name)&&!/(?:^|\/)(?:__MACOSX|\.)/.test(file.webkitRelativePath||file.name));if(!files.length)throw Error('폴더에 지원하는 자막 파일(SMI·SRT·VTT·ASS·ZIP·7z·RAR)이 없습니다.');}
  if(!files.length||files.length>(folder?1000:128))throw Error(folder?'폴더에 파일이 너무 많습니다. 작품 폴더 하나만 선택해 주세요.':'한 번에 자막 또는 압축 파일을 1~128개 선택해 주세요.');
  if(files.reduce((total,file)=>total+file.size,0)>64*1024*1024)throw Error('선택한 파일은 총 64MB 이하만 지원합니다.');
  const items=[],skipped=[];let total=0;
  const allowSpecial=isSpecial(episode.resolvedTitle||episode.title);
  for(const file of files){
    const dir=(file.webkitRelativePath||'').split('/').slice(0,-1).join('/');
    let extracted;
    try{
      const bytes=new Uint8Array(await file.arrayBuffer()),archive=isArchive(file.name,bytes);
      extracted=archive?(await extractSubtitles(bytes,{allowSpecial})).map(item=>({...item,archive})):[{bytes,format:file.name.split('.').at(-1).toLowerCase(),filename:file.name}];
    }catch(e){if(!folder)throw e;skipped.push(`${file.name} (${e.message.split('\n')[0]})`);continue;}
    for(const item of extracted){
      const name=item.archive?`${file.name} / ${item.filename}`:file.name;
      if(!['smi','srt','vtt','ass'].includes(item.format))throw Error(`지원하지 않는 자막 파일입니다: ${item.filename}`);
      if(folder&&!allowSpecial&&isSpecial(item.filename)){skipped.push(`${name} (특별편)`);continue;}
      total+=item.bytes.length;if(item.bytes.length>4*1024*1024||total>64*1024*1024)throw Error(limitText);
      const inner=item.archive?item.filename.split(/[\\/]/).slice(0,-1).join('/'):'';
      items.push({...item,name,dir:[dir,inner].filter(Boolean).join('/'),modified:file.lastModified||0,number:numberOf(item.filename),season:folder?seasonOf(item.filename,[dir,inner].filter(Boolean).join('/')):seasonOf(item.filename,'')});
    }
  }
  const output=(item,number)=>({name:item.name,format:item.format,text:decodeSubtitle(item.bytes),episode:number});
  if(!folder&&files.length===1&&items.length===1){
    const [item]=items,other=item.number!==null&&item.number!==episode.episode;
    return {files:[output(item,episode.episode)],notes:other?[`파일명에는 ${item.number}화로 적혀 있습니다. 다른 화 자막이면 '이 화에서 내 파일 빼기'를 눌러 주세요.`]:[]};
  }
  let usableItems=[];
  const known=episode.season!==null&&episode.season!==undefined;
  for(const item of items){
    if(known&&item.season!==null&&item.season!==episode.season){if(!folder)throw Error(`현재 작품과 다른 시즌 자막입니다: ${item.filename}`);skipped.push(`${item.name} (${item.season}기)`);continue;}
    if(item.number===null||item.number<=0){
      if(!folder)throw Error(`${item.number===null&&!hasFilenameNumber(item.filename)?'파일명에서 화수를 확인하지 못했습니다':'파일명의 숫자에서 화수를 확인하지 못했습니다'}: ${item.name}\n01, 02 또는 1화, 2화처럼 회차를 표시해 주세요.`);
      skipped.push(`${item.name} (화 번호 없음)`);continue;
    }
    usableItems.push(item);
  }
  // 시즌을 모르는 작품에 여러 시즌이 섞여 있으면 어느 쪽인지 정할 수 없다.
  if(!known&&new Set(usableItems.map(item=>item.season).filter(season=>season!==null)).size>1)throw Error('여러 시즌의 자막이 섞여 있습니다. 지금 보는 시즌의 자막만 선택해 주세요.');
  const groups=new Map();for(const item of usableItems)groups.set(item.number,[...groups.get(item.number)||[],item]);
  const result=[];
  for(const [number,group]of groups){
    if(group.length>1){
      if(!folder)throw Error(`${number}화 자막이 여러 개입니다. 원하는 파일 하나만 선택해 주세요.`);
      if(new Set(group.map(item=>item.dir)).size>1)throw Error(`${number}화 자막이 여러 하위 폴더에 있습니다. 지금 보는 작품·시즌의 폴더 하나만 선택해 주세요.\n${group.slice(0,5).map(item=>`${item.dir} / ${item.filename.split(/[\\/]/).at(-1)}`).join('\n')}`);
      group.sort(newer);for(const item of group.slice(1))skipped.push(`${item.name} (${number}화는 ${group[0].name} 사용)`);
    }
    result.push(output(group[0],number));
  }
  if(!result.length)throw Error(`화 번호를 확인할 수 있는 자막이 없습니다.\n${skipped.slice(0,10).join('\n')}`);
  if(result.length>128)throw Error('한 번에 자막을 128개까지 저장할 수 있습니다.');
  return {files:result.sort((a,b)=>a.episode-b.episode),notes:skipped.length?[`건너뛴 파일 ${skipped.length}개: ${skipped.slice(0,5).join(', ')}${skipped.length>5?' 등':''}`]:[]};
}
