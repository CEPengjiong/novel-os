import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createProject,open,save,decide} from '../src/storage/store.ts';
import {snapshot,restore} from '../src/storage/backup.ts';
import {call} from '../src/mcp/tools.ts';
import {enhance} from '../src/search/local.ts';

function scenario(label:string,fn:(db:DatabaseSync,p:string,run:(name:string,a?:object)=>any,dir:string)=>void){
 test(label,()=>{
  const dir=mkdtempSync(join(tmpdir(),'nos-safe-'));
  const old=process.env.NOVEL_HOME;process.env.NOVEL_HOME=dir;
  const db=open(dir),p=createProject(db,'测试');
  try{fn(db,p,(n,a={})=>call(db,p,true,n,a),dir)}
  finally{db.close();if(old)process.env.NOVEL_HOME=old;else delete process.env.NOVEL_HOME;rmSync(dir,{recursive:true,force:true})}
 })
}
const copy=()=>({slot:randomUUID(),seq:1,title:'',body:'未提交内容',expected:0,kind:'chapter',story:'{"day":6}'});
scenario('未完成稿可暂存，隔离读权限、其他作品、版本和检索',(db,p,run)=>{
 const x=copy();const res=run('put_recovery',x);
 assert.deepEqual(run('put_recovery',x),res);
 assert.equal(run('list_recovery').rows.length,1);
 assert.equal(run('list_items').items.length,0);
 assert.equal(run('search_hybrid',{query:x.body}).hits.length,0);
 assert.equal(run('chapter_memory').chapters.length,0);
 assert.equal(JSON.parse(run('read_recovery',{slot:x.slot}).story).day,6);
 assert.throws(()=>call(db,p,false,'list_recovery',{}),/INVALID/);
 assert.throws(()=>call(db,p,false,'read_recovery',{slot:x.slot}),/INVALID/);
 assert.throws(()=>call(db,createProject(db,'其他'),true,'read_recovery',{slot:x.slot}),/UNAVAILABLE/)
});
scenario('同窗口乱序拒绝，多个窗口独立，主保存与恢复记录原子更新',(db,p,run)=>{
 const a=copy(),b=copy();run('put_recovery',a);run('put_recovery',b);
 const x={...a,seq:2,title:'副本甲',body:'修改'};
 run('put_recovery',x);assert.throws(()=>run('put_recovery',a),/CONFLICT/);
 assert.throws(()=>run('put_recovery',{...x,body:'其他'}),/CONFLICT/);
 assert.throws(()=>run('discard_recovery',{slot:a.slot,seq:1}),/CONFLICT/);
 const d={...x,request:randomUUID()};
 assert.throws(()=>run('save_draft',{...d,seq:1}),/CONFLICT/);
 assert.equal(run('list_items').items.length,0);
 const saved=run('save_draft',d);assert.equal(run('save_draft',d).item,saved.item);
 assert.equal(run('list_items').items.length,1);
 assert.equal(run('list_recovery').rows[0].slot,b.slot);
 assert.throws(()=>run('put_recovery',{...x,seq:3}),/CONFLICT/);
 assert.equal(db.prepare('SELECT body FROM recovery WHERE slot=?').get(a.slot)?.body,null)
});
scenario('正式版不受暂存影响，版本冲突保留副本，权限收回后隐藏',(db,p,run)=>{
 const a={request:randomUUID(),title:'标题',kind:'chapter',expected:0,body:'正式正文'};
 const {item}=save(db,p,a,'shared');decide(db,p,item,1,'approve','测试');
 const x={...copy(),item,expected:1,title:'标题'};run('put_recovery',x);
 assert.equal(run('search_canon',{query:'正式正文'}).hits.length,1);
 assert.equal(run('search_canon',{query:x.body}).hits.length,0);
 save(db,p,{...a,item,expected:1,request:randomUUID()},'shared');
 assert.throws(()=>run('save_draft',{...x,request:randomUUID()}),/CONFLICT/);
 assert.equal(run('read_recovery',{slot:x.slot}).body,x.body);
 db.prepare("UPDATE items SET access='private' WHERE item=?").run(item);
 assert.equal(run('list_recovery').rows.length,0);
 assert.throws(()=>run('read_recovery',{slot:x.slot}),/UNAVAILABLE/);
 assert.throws(()=>run('put_recovery',{...x,seq:2}),/UNAVAILABLE/)
});
scenario('快照回读未完成稿，分页和清理确认正确',(db,p,run,dir)=>{
 for(let i=0;i<22;i++)run('put_recovery',copy());
 const list=run('list_recovery');assert.equal(list.next,20);assert.equal(run('list_recovery',{cursor:20}).rows.length,2);
 const dest=join(dir,'restore');restore(snapshot(db,dir),dest);
 const restored=open(dest);
 try{assert.deepEqual(call(restored,p,true,'list_recovery',{}),list)}finally{restored.close()}
 const {slot,seq}=list.rows[0];run('discard_recovery',{slot,seq});run('discard_recovery',{slot,seq});
 assert.throws(()=>run('read_recovery',{slot}),/UNAVAILABLE/)
});
test('v2 原库升级前快照，v3 重开不重复迁移',()=>{
 const dir=mkdtempSync(join(tmpdir(),'nos-v2-'));
 try{
  const old=new DatabaseSync(join(dir,'novel.sqlite'));
  for(const n of ['001','002'])old.exec(readFileSync('db/'+n+'.sql','utf8'));
  const p=createProject(old,'旧测试');old.close();
  const db=open(dir);call(db,p,true,'put_recovery',copy());db.close();
  const after=open(dir);try{assert.equal(after.prepare('PRAGMA user_version').get()?.user_version,3)}finally{after.close()}
  const backups=readdirSync(dir).filter(x=>x.startsWith('pre-v3-'));assert.equal(backups.length,1);
  const prev=new DatabaseSync(join(dir,backups[0]),{readOnly:true});assert.equal(prev.prepare('PRAGMA user_version').get()?.user_version,2);prev.close()
 }finally{rmSync(dir,{recursive:true,force:true})}
});
const search={mode:'hybrid',hits:[{score:1,match:'concept',excerpt:'甲'},{score:.9,match:'concept',excerpt:'乙'}]};
test('本机重排仅输入查询和候选摘录，精确命中保持优先',async()=>{
 const model=async(inputs:string[])=>{assert.deepEqual(inputs,['问','甲','乙']);return [[1,0],[0,1],[1,0]]};
 const r=await enhance(search,'问',model);assert.equal(r.neural,'active');assert.equal(r.hits[0].excerpt,'乙');
 const q=await enhance({...search,hits:[{...search.hits[0],match:'exact'},search.hits[1]]},'问',model);
 assert.equal(q.hits[0].excerpt,'甲')
});
test('本机模型拒绝并行推理，错误、维度异常和零向量降级',async()=>{
 const first=enhance(search,'问',async()=>[[1],[1],[1]]);
 assert.equal((await enhance(search,'问',async()=>[])).neural,'busy');await first;
 for(const value of [null,[[1],[1],[0]],[[1],[1,1],[1]],[[1],[Infinity],[1]]]){
  const r=await enhance(search,'问',async()=>value);assert.equal(r.neural,'fallback');assert.deepEqual(r.hits,search.hits)
 }
 const r=await enhance(search,'问',async()=>{throw Error('offline')});assert.equal(r.neural,'fallback')
});
import {createServer} from 'node:http';
import {once} from 'node:events';
import {loopback,model} from '../src/search/local.ts';
test('本地模拟 HTTP 服务验证嵌入请求、重排与拒绝跳转',async()=>{
 let redirect=false,count=0;
 const server=createServer(async(req,res)=>{
  count++;
  if(redirect){res.writeHead(302,{Location:'/other'});res.end();return}
  let body='';for await(const part of req)body+=part;
  const args=JSON.parse(body);
  assert.equal(req.url,'/api/embed');assert.equal(req.method,'POST');
  assert.deepEqual(args,{model,input:['问','甲','乙'],truncate:false,keep_alive:'1m'});
  res.end(JSON.stringify({model,embeddings:[[1,0],[0,1],[1,0]]}))
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const addr=server.address();assert.ok(addr&&typeof addr!=='string');
  const send=(v:string[])=>loopback(v,addr.port);
  assert.equal((await enhance(search,'问',send)).hits[0].excerpt,'乙');
  redirect=true;assert.equal((await enhance(search,'问',send)).neural,'fallback');assert.equal(count,2)
 }finally{server.close()}
});
