// 可重复的合成规模测试。只打开临时目录，不读取已有项目。
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {open,createProject,save,decide} from '../src/storage/store.ts';
import {call} from '../src/mcp/tools.ts';
import assert from 'node:assert/strict';
const home=mkdtempSync(join(tmpdir(),'nos-scale-'));
const db=open(home);
try{
 const p=createProject(db,'临时规模测试');
 const t0=performance.now();
 let before='';
 for(let i=1;i<=500;i++){
  const head=i===320?'他在车窗边放了一把蓝布伞。':i===500?'这把雨伞属于末章。':'';
  const body=(head+('第'+i+'组测试。仓库管理员核对纸箱标签，沿着台阶走进大厅。').repeat(100)).slice(0,2000);
  const x=save(db,p,{title:'测试段落'+i,body,kind:'chapter',request:randomUUID(),expected:0},'shared');
  decide(db,p,x.item,1,'approve','规模测试');
  before=x.item
 }
 const times:number[]=[];
 const t1=performance.now();
 for(let i=0;i<25;i++){
  const start=performance.now();
  const data=call(db,p,false,'get_context',{before,query:'雨伞'}) as any;
  times.push(performance.now()-start);
  assert.equal(data.search.hits[0].title,'测试段落320');assert.equal(data.search.hits[0].match,'concept');
  assert.equal(data.chapters[0].title,'测试段落499')
 }
 times.sort((a,b)=>a-b);
 console.log(JSON.stringify({node:process.version,platform:process.platform,syntheticCharacters:1000000,chapters:500,
  chunks:db.prepare('SELECT count(*) AS n FROM chunks').get()?.n,buildSeconds:+((t1-t0)/1000).toFixed(2),runs:times.length,
  medianMs:+times[12].toFixed(2),p95Ms:+times[23].toFixed(2),expectedTopHit:320,excluded:500},null,2))
}finally{db.close();rmSync(home,{recursive:true,force:true})}
