import SevenZip from '../vendor/7zip/7zz.mjs';
export async function extract7z(bytes,choose,type='7z'){
  const label=type==='7z'?'7z':'RAR';
  let output='',capturing=true;
  const z=await SevenZip({stdin:()=>null,print:line=>{if(capturing){output+=line+'\n';if(output.length>128*1024)throw Error(label+' 파일 목록이 너무 큽니다.');}},printErr:()=>{}});
  z.FS.writeFile('/input.7z',bytes);
  const run=args=>{let code;try{code=z.callMain(['-bd','-bsp0','-sccUTF-8','-punsupported',...args]);}catch{throw Error(label+'가 손상되었거나 암호화되어 있습니다. 압축을 풀고 자막 파일을 열어주세요.');}if(code!==0)throw Error(label+'가 손상되었거나 암호화되어 있습니다. 압축을 풀고 자막 파일을 열어주세요.');};
  try{
    run(['l','-slt','-ba','-t'+type,'/input.7z']);
    const entries=output.trim().split(/\r?\n\s*\r?\n/).filter(Boolean).map(block=>{
      const fields=Object.fromEntries(block.split(/\r?\n/).map(line=>{const at=line.indexOf(' = ');return [line.slice(0,at),line.slice(at+3)];}));
      return {name:fields.Path,length:Number(fields.Size),encrypted:fields.Encrypted==='+'};
    });
    if(entries.length>128)throw Error(label+' 내부 항목은 128개 이하만 지원합니다.');
    if(entries.some(e=>!e.name||!Number.isSafeInteger(e.length)||e.length<0||/[\r\n]/.test(e.name)))throw Error(label+' 파일 목록을 읽지 못했습니다.');
    if(entries.some(e=>e.encrypted))throw Error('암호가 걸린 '+label+'는 지원하지 않습니다. 압축을 풀고 자막 파일을 열어주세요.');
    if(entries.reduce((sum,e)=>sum+e.length,0)>64*1024*1024)throw Error(label+' 내부 전체 크기는 64MB 이하만 지원합니다.');
    const selected=choose(entries),results=[];
    capturing=false;z.FS.mkdir('/out');
    for(const entry of Array.isArray(selected)?selected:[selected]){
    if(entry.length>4*1024*1024)throw Error('압축 해제한 자막은 4MB 이하만 지원합니다.');
    if(/^(?:[\\/]|[a-z]:)|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(entry.name))throw Error('잘못된 '+label+' 내부 파일 경로입니다.');
    // -spd는 대괄호/별표 등이 포함된 파일명을 와일드카드로 해석하지 않게 한다.
    run(['e','-t'+type,'/input.7z','-o/out','-y','-spd','--',entry.name]);
    const names=z.FS.readdir('/out').filter(n=>n!=='.'&&n!=='..');
    if(names.length!==1)throw Error(label+'에서 선택한 자막 한 개를 확인하지 못했습니다.');
    const result=z.FS.readFile('/out/'+names[0]);if(result.length!==entry.length)throw Error(label+' 자막 크기를 확인하지 못했습니다.');
    results.push({bytes:result,format:entry.name.split('.').at(-1).toLowerCase(),filename:entry.name});z.FS.unlink('/out/'+names[0]);
    }
    return Array.isArray(selected)?results:results[0];
  }finally{try{z.FS.unlink('/input.7z');for(const name of z.FS.readdir('/out').filter(n=>n!=='.'&&n!=='..'))z.FS.unlink('/out/'+name);z.FS.rmdir('/out');}catch{}}
}
