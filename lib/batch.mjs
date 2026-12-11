import {decodeSubtitle} from './subtitles.mjs';
import {extractSubtitles,filenameEpisode,hasFilenameNumber,isSpecial,isArchive} from './zip.mjs';

export async function prepareSubtitleFiles(files,episode){
  if(!files.length||files.length>128)throw Error('한 번에 자막 또는 압축 파일을 1~128개 선택해 주세요.');
  if(files.reduce((total,file)=>total+file.size,0)>64*1024*1024)throw Error('선택한 파일은 총 64MB 이하만 지원합니다.');
  const result=[];let total=0;
  for(const file of files){
    const bytes=new Uint8Array(await file.arrayBuffer());
    const extracted=isArchive(file.name,bytes)?await extractSubtitles(bytes,{allowSpecial:isSpecial(episode.resolvedTitle||episode.title)}):[{bytes,format:file.name.split('.').at(-1).toLowerCase(),filename:file.name}];
    for(const item of extracted){
      if(!['smi','srt','vtt','ass'].includes(item.format))throw Error(`지원하지 않는 자막 파일입니다: ${item.filename}`);
      total+=item.bytes.length;if(item.bytes.length>4*1024*1024||total>64*1024*1024)throw Error('자막은 파일당 4MB, 한 번에 총 64MB 이하만 지원합니다.');
      const season=item.filename.match(/S(\d+)E\d+/i)?.[1];
      if(season&&episode.season!==null&&episode.season!==undefined&&Number(season)!==episode.season)throw Error(`현재 작품과 다른 시즌 자막입니다: ${item.filename}`);
      const number=filenameEpisode(item.filename);
      if(number===null&&hasFilenameNumber(item.filename))throw Error(`파일명의 숫자에서 화수를 확인하지 못했습니다: ${item.filename}\n01, 02 또는 1화, 2화처럼 회차를 표시해 주세요.`);
      result.push({name:extracted.length===1&&item.filename===file.name?file.name:`${file.name} / ${item.filename}`,format:item.format,text:decodeSubtitle(item.bytes),episode:number});
      if(result.length>128)throw Error('한 번에 자막을 128개까지 저장할 수 있습니다.');
    }
  }
  const numbers=new Set();
  for(const item of result){
    if(item.episode===null){if(result.length!==1)throw Error(`파일명에서 화수를 확인하지 못했습니다: ${item.name}\n01, 02 또는 1화, 2화처럼 회차를 표시해 주세요.`);item.episode=episode.episode;}
    if(item.episode<=0)throw Error(`자막 화수를 확인해 주세요: ${item.name}`);
    if(numbers.has(item.episode))throw Error(`${item.episode}화 자막이 여러 개입니다. 원하는 파일 하나만 선택해 주세요.`);numbers.add(item.episode);
  }
  return result.sort((a,b)=>a.episode-b.episode);
}
