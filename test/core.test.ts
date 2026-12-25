import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {open,createProject,decide,save,search} from '../src/storage/store.ts';
import {auto,snapshot,seal,restore} from '../src/storage/backup.ts';
import {cosine,rrf,rerank} from '../src/search/fusion.ts';
import {call,uri,tools} from '../src/mcp/tools.ts';
import type {DatabaseSync} from 'node:sqlite';

function scenario(name:string,fn:(db:DatabaseSync,p:string,dir:string)=>void){
  test(name,()=>{
    const dir=mkdtempSync(join(tmpdir(),'novel-test-'));
    const db=open(dir);
    try{fn(db,createProject(db,'测试作品'),dir)}
    finally{db.close();rmSync(dir,{recursive:true,force:true})}
  })
}
const draft=(body='青鸟落在风车上')=>({request:randomUUID(),expected:0,kind:'chapter',title:'单元测试',body});
scenario('重试只追加一次，防止复用请求及过期写入',(db,p)=>{
  const d=draft(),one=save(db,p,d);
  assert.deepEqual(save(db,p,d),one);
  assert.throws(()=>save(db,p,{...d,title:'变更'}),/REQUEST_REUSED/);
  assert.throws(()=>save(db,p,{...draft(),item:one.item}),/CONFLICT/);
  assert.throws(()=>db.exec("UPDATE revisions SET body='x'"),/APPEND_ONLY/);
  assert.throws(()=>db.exec('DELETE FROM revisions'),/APPEND_ONLY/);
});
scenario('隔离项目与私有资料，禁止越权关联和伪造正式版本',(db,p)=>{
  const other=createProject(db,'第二作品');
  const a=save(db,p,draft()),b=save(db,other,draft(),'shared');
  for(const [pid,i] of [[p,a.item],[other,b.item]]) {
    decide(db,pid,i,1,'approve','测试');
    assert.throws(()=>call(db,p,false,'read_draft',{item:i}),/UNAVAILABLE/)
  }
  assert.equal(search(db,p,'青鸟').length,0);
  assert.throws(()=>db.prepare('INSERT INTO canon(project,item,rev,seq) VALUES (?,?,1,1)').run(p,b.item),/FOREIGN KEY/);
});
scenario('部分采纳、修改、暂缓、否决都不更新正式指针',(db,p)=>{
  for(const v of ['partial','revise','defer','reject']){
    const {item}=save(db,p,draft(),'shared');decide(db,p,item,1,v,'意见');
    assert.equal(db.prepare('SELECT count(*) n FROM canon WHERE item=?').get(item)?.n,0);
    if(v==='defer')decide(db,p,item,1,'approve','重新审核通过');
    else assert.throws(()=>decide(db,p,item,1,'approve','错误重试'),/CLOSED/);
  }
  assert.equal(search(db,p,'青鸟').length,1)
});
scenario('新稿不挤掉正式版，重批时撤旧索引，并保留原文和队列',(db,p)=>{
  const {item}=save(db,p,draft(),'shared');
  assert.equal(search(db,p,'青鸟').length,0);
  decide(db,p,item,1,'approve','测试');
  save(db,p,{...draft('金色沙滩'),item,expected:1},'shared');
  assert.equal(search(db,p,'青鸟')[0].rev,1);
  assert.throws(()=>decide(db,p,item,1,'approve','旧版'),/CONFLICT/);
  decide(db,p,item,2,'approve','测试');
  assert.equal(search(db,p,'青鸟').length,0);
  assert.equal(search(db,p,'金色沙滩')[0].rev,2);
  assert.equal(db.prepare("SELECT count(*) n FROM jobs WHERE state='stale'").get()?.n,2);
  assert.equal(db.prepare('SELECT count(*) n FROM revisions').get()?.n,2)
});
scenario('中文短词、跨块、引号、特殊符号、位置去重',(db,p)=>{
  const {item}=save(db,p,draft('岛'.repeat(760)+'青鸟落在风车上" AND *'+'云'.repeat(400)),'shared');
  decide(db,p,item,1,'approve','核对');
  for(const q of ['鸟','青鸟','青鸟落在风车上','风车上','" AND *','上" A'])assert.equal(search(db,p,q).length,1,q);
  assert.equal(search(db,p,'青鸟')[0].offset,765);
  assert.equal(search(db,p,' OR 1').length,0)
});
scenario('失败事务不会留下半份版本或审批记录',(db,p)=>{
  assert.throws(()=>save(db,p,{...draft(),title:''}));
  assert.equal(db.prepare('SELECT count(*) n FROM items').get()?.n,0);
  const {item}=save(db,p,draft());
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON chunks BEGIN SELECT RAISE(ABORT,'STOP'); END;");
  assert.throws(()=>decide(db,p,item,1,'approve','测试'),/STOP/);
  for(const table of ['canon','decisions','chunks','jobs'])assert.equal(db.prepare('SELECT count(*) n FROM '+table).get()?.n,0)
});
scenario('本地快照、自动间隔、加密往返、错口令、篡改、拒绝覆盖',(db,p,dir)=>{
  const {item}=save(db,p,draft(),'shared');decide(db,p,item,1,'approve','测试');
  const file=auto(db,dir)!;assert.ok(file);assert.equal(auto(db,dir),undefined);
  const out=join(dir,'copy'),pack=join(dir,'demo.nos'),password='DEMO-TEST-SECRET-ONLY';
  const bytes=seal(readFileSync(file),password);
  writeFileSync(pack,bytes);
  assert.throws(()=>restore(pack,out,'wrong'));assert.equal(existsSync(out),false);
  restore(pack,out,password);
  const copy=open(out);
  try{assert.equal(search(copy,p,'青鸟落')[0].item,item)}finally{copy.close()}
  assert.throws(()=>restore(file,out),/EEXIST/);
  bytes[40]^=1;writeFileSync(pack,bytes);
  assert.throws(()=>restore(pack,join(dir,'damaged'),password));
  const plain=join(dir,'plain');restore(snapshot(db,dir),plain);
  assert.ok(existsSync(join(plain,'novel.sqlite')))
});
scenario('拒绝额外参数、空查询、越权写入、非数字版本',(db,p)=>{
  for(const args of [{query:'  '},{query:'abc',project:p},{query:'a'.repeat(129)},{query:'\0'}])
    assert.throws(()=>call(db,p,false,'search_canon',args),/INVALID/);
  assert.throws(()=>call(db,p,false,'save_draft',draft()),/INVALID/);
  assert.throws(()=>call(db,p,true,'save_draft',{...draft(),expected:'0'}),/INVALID/);
  assert.throws(()=>call(db,p,true,'approve',{}),/INVALID/);
  assert.deepEqual(JSON.parse(readFileSync('docs/tools.json','utf8')),tools)
});
scenario('stdio 握手、工具发现、资源、写草稿及重启读取',(db,p,dir)=>{
  function run(write:boolean,method:string,params:object){
    const rows=[['initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'test',version:'1'},capabilities:{}}],['notifications/initialized',{}],['tools/list',{}],['resources/read',{uri}],[method,params]];
    const input=rows.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',method,params,...(id===1?{}:{id})})).join('\n')+'\n';
    const result=spawnSync(process.execPath,['src/mcp/stdio.ts'],{encoding:'utf8',input,env:{...process.env,NOVEL_HOME:dir,NOVEL_PROJECT:p,NOVEL_DEMO_WRITE:write?'1':'0'}});
    assert.equal(result.status,0,result.stderr);
    const replies=result.stdout.trim().split('\n').map(line=>JSON.parse(line).result);
    assert.equal(replies[0].protocolVersion,'2025-11-25');assert.equal(replies[1].tools.length,write?19:12);
    assert.match(replies[2].contents[0].text,/ui\/initialize/);return replies[3]
  }
  const out=run(true,'tools/call',{name:'save_draft',arguments:draft()});
  const item=out._meta.novel.item;
  const row=run(false,'tools/call',{name:'read_draft',arguments:{item}});
  assert.equal(row._meta.novel.body,draft().body);
  assert.ok(!JSON.stringify(row.content).includes(draft().body))
});
test('向量计算、融合与重排接口使用模拟分数',async()=>{
  assert.equal(cosine(new Float32Array([1,0]),new Float32Array([0,1])),0);
  assert.throws(()=>cosine(new Float32Array([0]),new Float32Array([1])));
  assert.equal(rrf([2,1],[3,1])[0],1);
  const rows=await rerank('测试',[1,2,3],new Map([[2,'甲'],[3,'乙']]),{modelId:'mock',async embed(){return []},async rerank(_,texts){assert.deepEqual(texts,['甲','乙']);return [.2,.8]}});
  assert.equal(rows[0].id,3)
});
scenario('版本回看按作品、授权及分支隔离，拒绝越界版本，不泄漏审批说明',(db,p)=>{
  const {item}=save(db,p,draft('初稿'),'shared');
  decide(db,p,item,1,'approve','本机私有意见');
  save(db,p,{...draft('修订'),item,expected:1},'shared');
  const read=(id:string,rev:number)=>call(db,p,false,'read_version',{item:id,rev});
  const list=(id:string,cursor=0)=>(call(db,p,false,'list_versions',{item:id,cursor}) as any).versions;
  assert.equal((read(item,1) as any).body,'初稿');
  assert.deepEqual(list(item).map((v:any)=>[v.rev,v.decision,v.approved]),[[2,null,1],[1,'approve',1]]);
  assert.equal(list(item,1).length,1);
  assert.doesNotMatch(JSON.stringify(list(item)),/本机私有意见|初稿|修订/);
  assert.throws(()=>read(item,0),/INVALID/);assert.throws(()=>read(item,3),/UNAVAILABLE/);
  const branch=save(db,p,draft(),'shared').item;
  db.prepare("UPDATE items SET branch='other' WHERE item=?").run(branch);
  for(const id of [save(db,p,draft()).item,save(db,createProject(db,'隔离'),draft(),'shared').item,branch]){
    assert.equal(list(id).length,0);assert.throws(()=>read(id,1),/UNAVAILABLE/)
  }
});
test('只读联调程序忽略全部作品配置，不能持久化或追加草稿',()=>{
 const dir=mkdtempSync(join(tmpdir(),'nos-probe-'));
 try{
  const requests=[
   ['initialize',{}],['notifications/initialized',{}],['tools/list',{}],['tools/call',{name:'open_workspace'}],
   ['tools/call',{name:'search_canon',arguments:{query:'银色纸签'}}],['tools/call',{name:'save_draft',arguments:draft()}]
  ];
  const input=requests.map(([method,params],id)=>JSON.stringify({jsonrpc:'2.0',method,params,...(id===1?{}:{id})})).join('\n')+'\n';
  const result=spawnSync(process.execPath,['src/mcp/probe.ts'],{encoding:'utf8',input,env:{...process.env,NOVEL_HOME:dir,NOVEL_PROJECT:'ignored',NOVEL_DEMO_WRITE:'1'}});
  assert.equal(result.status,0,result.stderr);
  const replies=result.stdout.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(replies[1].result.tools.length,12);
  assert.ok(replies[1].result.tools.every((t:any)=>t.annotations.readOnlyHint));
  assert.equal(replies[2].result.structuredContent.write,false);
  assert.equal(replies[3].result.structuredContent.hits[0].title,'连接检查');
  assert.equal(replies[4].error.code,-32602);
  assert.equal(existsSync(join(dir,'novel.sqlite')),false)
 }finally{rmSync(dir,{recursive:true,force:true})}
});

import {derive,rebuild} from '../src/storage/derive.ts';
import {tx} from '../src/storage/store.ts';
function fixture(db:DatabaseSync,p:string){
 function add(title:string,body:string,kind='chapter',ok=true,access:'shared'|'private'='shared'){
  const {item}=save(db,p,{...draft(body),kind,title},access);
  if(ok)decide(db,p,item,1,'approve','测试');return item
 }
 function run(name:string,args:object){return call(db,p,false,name,args) as any}
 return {add,run}
}
scenario('前情只取之前的共享正式章节，排除当前章、未来设定、外部作品和私密资料',(db,p)=>{
 const {add,run}=fixture(db,p),other=fixture(db,createProject(db,'其他作品'));
 const person=add('闻雨','未来设定','person');
 const item=add('出门','闻雨拿着一把蓝布伞。谁留下了纸条？');
 const secret=add('内部','私密雨伞','chapter',true,'private');
 const branch=add('分支','分支雨伞');db.prepare("UPDATE items SET branch='alt' WHERE item=?").run(branch);
 add('未审','未审雨伞','chapter',false);add('剧透','未来雨伞','outline');
 const before=add('当前','当前雨伞','chapter',false);add('结尾','末章雨伞');
 const foreign=other.add('另一作品','外部雨伞');
 const out=run('get_context',{query:'雨伞',before});
 assert.equal(out.chapters.length,1);assert.equal(out.chapters[0].item,item);
 assert.equal(out.chapters[0].events[0].subject,person);
 assert.equal(out.chapters[0].events[0].certainty,'inference');
 assert.equal(out.chapters[0].threads[0],'谁留下了纸条？');
 assert.equal(out.search.hits.length,1);assert.equal(out.search.hits[0].match,'concept');assert.equal(out.search.hits[0].item,item);
 assert.doesNotMatch(JSON.stringify(out),/私密|未审雨伞|当前雨伞|末章雨伞|分支雨伞|外部|未来/);
 for(const id of [secret,branch,foreign,person])assert.throws(()=>run('get_context',{before:id,query:'雨伞'}),/UNAVAILABLE/);
 assert.throws(()=>run('get_context',{query:'雨伞'}),/INVALID/);
 db.prepare("UPDATE items SET access='private' WHERE item=?").run(person);
 assert.equal(run('chapter_memory',{before}).chapters[0].events.length,0)
});
scenario('修订审批前后严格切换，引文、记忆、事件和向量只认当前正式版',(db,p)=>{
 const {add,run}=fixture(db,p);
 add('闻雨','人物卡','person');const item=add('出门','闻雨发现一把蓝布伞。');
 save(db,p,{...draft('闻雨递给同伴一封信。'),item,expected:1},'shared');
 const ask=()=>run('search_hybrid',{query:'雨伞'}).hits;
 assert.equal(ask()[0].rev,1);assert.equal(run('chapter_memory',{}).chapters[0].events[0].predicate,'发现');
 decide(db,p,item,2,'approve','确定');
 assert.equal(ask().length,0);assert.equal(run('chapter_memory',{}).chapters[0].events[0].predicate,'转交');
 assert.equal(run('search_hybrid',{query:'书信'}).hits[0].rev,2);
 assert.throws(()=>derive(db,p,item,1),/STALE/);
 assert.equal(db.prepare("SELECT count(*) AS n FROM vectors").get()?.n,2);
 assert.equal(db.prepare("SELECT count(*) AS n FROM memories").get()?.n,2)
});
scenario('混合召回、精确词优先、Unicode 位置、逐字切换与无关查询',(db,p)=>{
 const {add,run}=fixture(db,p);
 add('旧物','门后有一把蓝布伞。');add('🌊','🌦雨伞在屋外。');
 const ask=(query:string,mode='hybrid')=>run('search_hybrid',{query,mode});
 const r=ask('雨伞');assert.equal(r.mode,'hybrid');
 assert.deepEqual(r.hits.map((x:any)=>x.match),['exact','concept']);assert.equal(r.hits[0].offset,3);
 assert.equal(ask('雨伞','literal').hits.length,1);assert.equal(ask('飞船轨迹').hits.length,0);
 assert.throws(()=>ask('雨伞','unknown'),/INVALID/)
});
scenario('索引缺失、零向量时明确降级，重建能补录后来批准的人物且不重复',(db,p)=>{
 const {add,run}=fixture(db,p);
 add('出发','许舟拿着蓝布伞。');add('许舟','测试','person');
 const ask=()=>run('search_hybrid',{query:'布伞'});
 assert.equal(run('chapter_memory',{}).chapters[0].events.length,0);
 db.exec('DELETE FROM vectors');assert.equal(ask().reason,'INDEX_MISSING');assert.equal(ask().hits.length,1);
 tx(db,()=>rebuild(db,p));db.exec('UPDATE vectors SET embedding=zeroblob(dim*4)');
 assert.equal(ask().reason,'INDEX_INVALID');
 tx(db,()=>rebuild(db,p));assert.equal(ask().mode,'hybrid');
 assert.equal(run('chapter_memory',{}).chapters[0].events.length,1)
});
scenario('记忆索引失败整笔回滚，不将半份内容暴露为正式版本',(db,p)=>{
 const {add}=fixture(db,p);const item=add('测试','测试','chapter',false);
 db.exec("CREATE TRIGGER fault BEFORE INSERT ON memories BEGIN SELECT RAISE(ABORT,'MEMORY_FAIL');END;");
 assert.throws(()=>decide(db,p,item,1,'approve','测试'),/MEMORY_FAIL/);
 for(const t of ['vectors','memories','chunks','canon','decisions','jobs'])assert.equal(db.prepare('SELECT COUNT(*) n FROM '+t).get()?.n,0)
});
scenario('章节记忆逐页读取，恢复快照后仍可查出带来源的上下文',(db,p,dir)=>{
 const {add,run}=fixture(db,p);
 for(let i=0;i<11;i++)add('第'+i+'段','核对'+i);
 const before=add('待写','临时','chapter',false);
 assert.equal(run('chapter_memory',{before}).next,8);
 assert.equal(run('chapter_memory',{before,cursor:8}).chapters.length,3);
 const ctx=run('get_context',{before,query:'核对6'});
 assert.equal(ctx.chapters.length,3);
 const dest=join(dir,'copy');restore(snapshot(db,dir),dest);
 const copy=open(dest);try{assert.deepEqual(fixture(copy,p).run('get_context',{before,query:'核对6'}),ctx)}finally{copy.close()}
});
import {storyEngine} from '../src/story.js';
import {readdirSync} from 'node:fs';
import {DatabaseSync as CreateDB} from 'node:sqlite';
const record=(to='昏迷',action='埋设',day=5)=>JSON.stringify({day,changes:[{name:'林夏',field:'状态',from:'清醒',to}],clues:[{name:'钥匙',action,due:3,note:'门后'}]});
scenario('状态和伏笔只随作者批准切换，保留旧版，禁止改写历史及越权读取',(db,p)=>{
 const {run,add}=fixture(db,p);
 const x=save(db,p,{...draft('林夏在门后昏迷。'),story:record()},'shared');
 const before=add('本章','林夏站起。','chapter',false);
 const get=()=>run('story_log',{before});
 assert.equal(get().people.length,0);decide(db,p,x.item,1,'approve','核对');
 assert.equal(get().people[0].to,'昏迷');
 save(db,p,{...draft('林夏醒了。'),story:record('清醒','回收'),item:x.item,expected:1},'shared');
 assert.equal(get().clues[0].action,'埋设');
 decide(db,p,x.item,2,'approve','再次确认');assert.equal(get().clues[0].action,'回收');
 assert.equal(get().people[0].to,'清醒');assert.equal(get().people[0].rev,2);
 assert.equal(JSON.parse(run('read_version',{item:x.item,rev:1}).story).day,5);
 assert.throws(()=>db.exec("UPDATE revisions SET story='{}'"),/APPEND_ONLY/);
 const another=createProject(db,'另一个项目');assert.throws(()=>call(db,another,false,'story_log',{before}),/UNAVAILABLE/);
 db.prepare("UPDATE items SET access='private' WHERE item=?").run(x.item);
 assert.equal(get().people.length,0)
});
scenario('拒绝未声明字段、非章节记录和重复变更，同请求异记录不得重放',(db,p)=>{
 const a={...draft(),story:record()};
 for(const story of ['{','null','{"day":0}','{"extra":1}','{"changes":[null]}',JSON.stringify({changes:[...JSON.parse(record()).changes,...JSON.parse(record()).changes]})]){
   assert.throws(()=>save(db,p,{...a,story} ),/INVALID/)
 }
 assert.throws(()=>save(db,p,{...a,kind:'person'}),/INVALID/);
 const v=save(db,p,a);assert.deepEqual(save(db,p,a),v);
 assert.throws(()=>save(db,p,{...a,story:record('康复')}),/REQUEST_REUSED/);
 save(db,p,{...draft(),expected:1,item:v.item});
 assert.equal(db.prepare('SELECT count(DISTINCT story) n FROM revisions').get()?.n,1)
});
test('时间、状态、动作、重复埋设、超期与倒叙例外均可核对',()=>{
 const prev=storyEngine.fold([{no:1,story:record()}]);
 const s=storyEngine.parse('{"day":2}');
 const alerts=(a:object,b='林夏站起来。')=>storyEngine.check(prev,a,b,4).map(w=>w.type);
 assert.deepEqual(alerts(s),['时间倒退','伏笔逾期','行为待核']);
 assert.deepEqual(alerts({...s,flashback:true},'林夏昏迷了。'),['伏笔逾期']);
 const modified=alerts(storyEngine.parse(record('苏醒')));
 assert.ok(modified.includes('状态不符')&&modified.includes('伏笔重复'));
 assert.equal(storyEngine.diff('春🌧天','春🌤天').after,'🌤')
});
scenario('临时建议绑定作品、选区、版本，只可交一份，不存稿且过期失效',(db,p)=>{
 const {add}=fixture(db,p);const item=add('测试','🌙这是一段文字');
 const ticket=randomUUID(),data={ticket,item,rev:1,start:2,end:5};
 const invoke=(method:string,a:object)=>call(db,p,true,method,a) as any;
 assert.throws(()=>invoke('begin_revision',{...data,start:1}),/INVALID/);
 assert.throws(()=>call(db,p,false,'begin_revision',data),/INVALID/);
 invoke('begin_revision',data);
 const send={ticket,replacement:'提案'};
 assert.throws(()=>call(db,createProject(db,'别的'),true,'propose_revision',send),/UNAVAILABLE/);
 assert.equal(invoke('propose_revision',send).status,'pending_author');
 assert.equal(invoke('read_proposal',{ticket}).replacement,'提案');
 assert.throws(()=>invoke('propose_revision',{...send,replacement:'覆盖'}),/CONFLICT/);
 assert.equal(invoke('read_draft',{item}).rev,1);
 const now=Date.now;
 try{Date.now=()=>now()+901000;assert.throws(()=>invoke('read_proposal',{ticket}),/UNAVAILABLE/)}
 finally{Date.now=now}
 invoke('begin_revision',data);save(db,p,{...draft(),item,expected:1},'shared');
 assert.throws(()=>invoke('propose_revision',send),/CONFLICT/)
});
test('升级旧库前保留独立副本，迁移可重开，带记录备份能恢复',()=>{
 const home=mkdtempSync(join(tmpdir(),'nos-migrate-'));
 try{
  const old=new CreateDB(join(home,'novel.sqlite'));
  old.exec(readFileSync('db/001.sql','utf8'));const p=createProject(old,'旧测试作品');old.close();
  const db=open(home);assert.equal(db.prepare('PRAGMA user_version').get()?.user_version,3);
  const one=save(db,p,{...draft(),story:record()},'shared');decide(db,p,one.item,1,'approve','核对');
  const file=snapshot(db,home);db.close();open(home).close();
  const saved=readdirSync(home).filter(x=>x.startsWith('pre-v3-'));assert.equal(saved.length,1);
  const prior=new CreateDB(join(home,saved[0]),{readOnly:true});
  assert.equal(prior.prepare('PRAGMA user_version').get()?.user_version,1);prior.close();
  const dest=join(home,'copy');restore(file,dest);const copy=open(dest);
  try{assert.equal(fixture(copy,p).run('story_log',{}).people[0].to,'昏迷')}finally{copy.close()}
 }finally{rmSync(home,{force:true,recursive:true})}
});
