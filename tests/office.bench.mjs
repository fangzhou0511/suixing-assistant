/** Synthetic local benchmarks. Do not pass user paths or credentials. */
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import * as office from '../bridge/office/index.mjs';
import {officeFile} from '../bridge/files.mjs';

const root=await realpath(tmpdir());
const dir=await mkdtemp(join(root,'assistant-benchmark-'));
async function bench(name, count, run) {
  const times=[];
  for(let i=0;i<count;i++){
    const start=performance.now();
    await run();
    times.push(Math.round((performance.now()-start)*100)/100);
  }
  times.sort((a,b)=>a-b);
  console.log(JSON.stringify({name,iterations:count,medianMs:times[Math.floor(count/2)],times}));
}

try {
  const file=join(dir,'sample.txt');
  await writeFile(file,Buffer.alloc(8*1024*1024,97));
  const mail='Thanks for the update.\nI will check the file today.\n测试回复。';
  const event=JSON.stringify({title:'会议',start:'2027-06-08T15:00:00+08:00',end:'2027-06-08T16:00:00+08:00'});
  const excel='| ID | 项目 | 数字 | 结果 |\n|--|--|--|--|\n'+Array.from({length:1000},(_,i)=>'| '+i+' | 测试 | 25 | 正常 |').join('\n');
  await bench('8MiB plain text, first 120k chars',7,async()=>assert.match(await office.extract(file),/已截断/));
  for (const [format,answer,count] of [['eml',mail,5],['ics',event,5],['xlsx',excel,3]]) {
    await bench(format+' generate+verify+register',count,async()=>{
      const info=await officeFile({action:format==='eml'?'email':format==='ics'?'calendar':'document',format},answer,dir);
      assert.ok(info.size>0&&info.digest);
    });
  }
} finally {
  const actual=await realpath(dir);
  assert.equal(relative(root,dirname(actual)),'');
  await rm(actual,{recursive:true,force:true});
}
