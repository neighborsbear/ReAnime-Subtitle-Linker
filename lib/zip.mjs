import {extract7z} from './sevenzip.mjs';
// 압축 파일은 디스크에 쓰거나 실행하지 않고 선택한 자막 한 개만 메모리에서 해제한다.
export const is7z=bytes=>[0x37,0x7a,0xbc,0xaf,0x27,0x1c].every((b,i)=>bytes[i]===b);
const rarType=bytes=>[0x52,0x61,0x72,0x21,0x1a,0x07].every((b,i)=>bytes[i]===b)?bytes[6]===0?'rar':bytes[6]===1&&bytes[7]===0?'rar5':null:null;
export const isArchive=(name,bytes)=>/\.(zip|7z|rar)$/i.test(name)||is7z(bytes)||!!rarType(bytes)||bytes[0]===0x50&&bytes[1]===0x4b;
export const withoutMixedSpecials=name=>name.replace(/\bTV\s*\+\s*(?:OVA|OAD|SP)(?:\s*\+\s*(?:OVA|OAD|SP))*(?=$|[^a-z])/gi,'TV');
const stem=name=>name.split(/[\\/]/).at(-1).replace(/\.[^.]+$/,'').replace(/(?:\s*\[[^\]]*\]|\s*\([^)]*\))+\s*$/g,'').trim();
export const hasFilenameNumber=name=>/\d/.test(stem(name));
export const isSpecial=name=>/(?:^|[^a-z])(?:OVA|OAD|SP|SPECIAL|CHRISTMAS|NCOP|NCED)(?=$|[^a-z])|특전|외전|특별편/i.test(name);
export function filenameEpisode(name) {
  const base=stem(name).replace(/((?:^|[\s._-])\d+(?:\.\d+)?(?:화|話|회))\s*[-_]\s*[a-z][a-z0-9._-]*$/i,'$1').replace(/(\d)[\s._-]+(?:TV|BD|WEB)$/i,'$1').replace(/(\d)\s+END$/i,'$1').replace(/(\d)[\s._-]*(?:SubsPlease|Ohys(?:-Raws)?|NanDesuKa)$/i,'$1');
  const m=base.match(/S\d+E(\d+(?:\.\d+)?)/i)||base.match(/(?:^|[\s._-])#\s*0*(\d+(?:\.\d+)?)(?:\s+END)?$/i)||base.match(/(?:^|[\s._-])(?:EP?|제)\s*0*(\d+(?:\.\d+)?)(?:화|話|회|\b)/i)||base.match(/(?:^|[\s._-])0*(\d+(?:\.\d+)?)(?:화|話|회)?(?:\s*\([^)]*\))?$/);
  return m?Number(m[1]):null;
}
export const extractSubtitles=(bytes,options={})=>extractSubtitle(bytes,null,{...options,batch:true});
export async function extractSubtitle(bytes,episode,{allowSpecial=false,requireEpisode=false,batch=false}={}) {
  // 한 화를 꺼낼 때도 폰트가 함께 든 여러 화 묶음을 받을 수 있게 32MB까지 연다. 꺼낸 자막은 4MB 제한을 따로 둔다.
  if(bytes.length>(batch?64:32)*1024*1024)throw Error(`${batch?64:32}MB 이하 압축 파일을 선택해 주세요.`);
  const choose=(entries,type)=>batch?batchEntries(entries,{allowSpecial}):selectEntry(entries,episode,{allowSpecial,requireEpisode},type);
  if(is7z(bytes))return extract7z(bytes,entries=>choose(entries,'7z'));
  const rar=rarType(bytes);if(rar)return extract7z(bytes,entries=>choose(entries,'RAR'),rar);
  const limit=4*1024*1024,view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const fail=()=>{throw Error('ZIP이 손상되었거나 지원하지 않는 압축 형식입니다.');};
  const check=(at,size)=>{if(at<0||at+size>bytes.length)fail();};
  const u16=at=>{check(at,2);return view.getUint16(at,true);},u32=at=>{check(at,4);return view.getUint32(at,true);};
  let end=-1;for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){end=p;break;}
  if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))fail();
  const count=u16(end+10),start=u32(end+16),size=u32(end+12);if(count>128||start+size>end)fail();
  let at=start;const entries=[];
  for(let n=0;n<count;n++){
    check(at,46);if(u32(at)!==0x02014b50)fail();
    const flags=u16(at+8),method=u16(at+10),crc=u32(at+16),packed=u32(at+20),length=u32(at+24),namesize=u16(at+28),extra=u16(at+30),comment=u16(at+32),offset=u32(at+42);
    check(at+46,namesize+extra+comment);const name=new TextDecoder(flags&0x800?'utf-8':'euc-kr').decode(bytes.subarray(at+46,at+46+namesize));
    if(/\.(srt|smi|vtt|ass)$/i.test(name)&&!/(?:^|[\\/])(?:__MACOSX|\.)/.test(name)&&(allowSpecial||!isSpecial(name)))entries.push({name,flags,method,crc,packed,length,offset,episode:filenameEpisode(name)});
    at+=46+namesize+extra+comment;
  }
  if(at!==start+size)fail();
  const selected=choose(entries,'ZIP'),results=[];
  for(const e of Array.isArray(selected)?selected:[selected]){
  if(e.length>limit)throw Error('압축 해제한 자막은 4MB 이하만 지원합니다.');
  if(e.flags&1||![0,8].includes(e.method))fail();
  check(e.offset,30);if(u32(e.offset)!==0x04034b50||u16(e.offset+8)!==e.method||u16(e.offset+6)!==e.flags)fail();
  if(!(e.flags&8)&&(u32(e.offset+14)!==e.crc||u32(e.offset+18)!==e.packed||u32(e.offset+22)!==e.length))fail();
  const dataStart=e.offset+30+u16(e.offset+26)+u16(e.offset+28);if(dataStart+e.packed>start)fail();check(dataStart,e.packed);
  const packed=bytes.subarray(dataStart,dataStart+e.packed);let output;
  if(e.method===0)output=packed;
  else {
    const reader=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(),chunks=[];let total=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit||total>e.length)throw Error('압축 해제 크기가 4MB 또는 ZIP의 선언 크기를 초과했습니다.');chunks.push(value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}
    output=new Uint8Array(total);let pos=0;for(const c of chunks){output.set(c,pos);pos+=c.length;}
  }
  if(output.length!==e.length)fail();
  let crc=0xffffffff;for(const b of output){crc^=b;for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  if(((crc^0xffffffff)>>>0)!==e.crc)fail();
  results.push({bytes:output,format:e.name.split('.').at(-1).toLowerCase(),filename:e.name});
  }
  return batch?results:results[0];
}
function batchEntries(all,{allowSpecial}){
  const entries=all.filter(e=>/\.(srt|smi|vtt|ass)$/i.test(e.name)&&!/(?:^|[\\/])(?:__MACOSX|\.)/.test(e.name)&&(allowSpecial||!isSpecial(e.name)));
  if(!entries.length)throw Error('압축 파일에 지원하는 자막이 없습니다.');
  if(entries.some(e=>e.length>4*1024*1024))throw Error('압축 해제한 자막은 파일당 4MB 이하만 지원합니다.');
  if(entries.reduce((total,e)=>total+e.length,0)>64*1024*1024)throw Error('한 번에 저장하는 자막은 총 64MB 이하만 지원합니다.');
  return entries;
}
function selectEntry(all,episode,{allowSpecial,requireEpisode},type){
  const entries=all.filter(e=>/\.(srt|smi|vtt|ass)$/i.test(e.name)&&!/(?:^|[\\/])(?:__MACOSX|\.)/.test(e.name)&&(allowSpecial||!isSpecial(e.name))).map(e=>({...e,episode:filenameEpisode(e.name)}));
  const exact=entries.filter(e=>e.episode===Number(episode));
  const choices=exact.length?exact:!requireEpisode&&entries.length===1&&entries[0].episode===null&&!hasFilenameNumber(entries[0].name)?entries:[];
  const listing=list=>list.length?`\n확인한 자막 파일 (${list.length}개):\n${list.slice(0,20).map(e=>e.name.slice(0,200)).join('\n')}${list.length>20?'\n외 '+(list.length-20)+'개':''}`:'\n지원하는 자막 파일이 없습니다.';
  if(!choices.length)throw Error(`${type}에서 해당 화의 자막 파일을 찾지 못했습니다. (요청: ${episode}화)${listing(entries)}`);
  if(choices.length!==1)throw Error(`${type}에 해당 화 자막이 여러 개입니다. 압축을 풀고 원하는 파일을 직접 열어주세요.`+listing(choices));
  return choices[0];
}
