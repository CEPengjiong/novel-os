import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';

test('本地宿主拒绝缺少凭据、跨源和作者审批，强制终止后保留草稿和恢复副本', {timeout:15000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'nos-lab-'));
 const args={request:randomUUID(),kind:'chapter',expected:0,title:'测试标题',body:'临时内容'};
 let item='';const slot=randomUUID();
 try{
  for(let i=0;i<2;i++){
   const proc=spawn(process.execPath,['scripts/launch.mjs','start','--headless'],{env:{...process.env,LOCALAPPDATA:dir,NOVEL_HOME:join(dir,'forbidden')}});
   try{
    let url:URL|undefined;
    for await(const l of createInterface({input:proc.stdout})){if(l.startsWith('http://')){url=new URL(l);break}}
    assert.ok(url);const {origin,hash}=url;
    assert.equal(url.hostname,'127.0.0.1');
    const page=await fetch(origin);assert.ok((await page.text()).includes('tools/call'));
    const editor=await (await fetch(origin+'/editor')).text();
    assert.ok(editor.includes('ui/initialize'));assert.ok(!editor.includes('模拟批准</button>')&&!editor.includes('雨停之前'));
    const post=(name:string,a:object,t=hash.slice(1),o=origin)=>fetch(origin+'/tool',{method:'POST',headers:{Authorization:'Bearer '+t,Origin:o,'Content-Type':'application/json'},body:JSON.stringify({name,arguments:a})});
    assert.equal((await post('save_draft',args,'bad')).status,403);
    assert.equal((await post('save_draft',args,undefined,'https://other.invalid')).status,403);
    const call=async(name:string,a:object)=>await (await post(name,a)).json() as any;
    assert.equal((await call('approve',{})).isError,true);
    if(!i){
     item=(await call('save_draft',args))._meta.novel.item;
     assert.equal((await call('save_draft',args))._meta.novel.item,item)
    }
    if(!i){
     const a=await call('put_recovery',{slot,seq:1,expected:1,item,kind:'chapter',title:'测试',body:'进程中断前的内容'});
     assert.equal(a._meta.novel.seq,1)
    }else{
     const copy=(await call('read_recovery',{slot}))._meta.novel;
     assert.equal(copy.body,'进程中断前的内容');assert.equal(copy.base,1)
    }
    assert.equal((await call('read_draft',{item}))._meta.novel.body,args.body);
    assert.equal((await call('search_canon',{query:args.body}))._meta.novel.hits.length,0);
    assert.equal(existsSync(join(dir,'forbidden')),false)
   }finally{if(proc.exitCode===null){const exit=once(proc,'exit');proc.kill('SIGKILL');await exit}}
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('独立回传页只能提案，作者采纳后另存草稿，旧授权不可覆盖新版', {timeout:15000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'nos-proposal-'));
 const proc=spawn(process.execPath,['src/lab.ts'],{env:{...process.env,LOCALAPPDATA:dir}});
 try{
  let url:URL|undefined;
  for await(const l of createInterface({input:proc.stdout})){if(l.startsWith('http://')){url=new URL(l);break}}
  assert.ok(url);
  const {origin,hash}=url;
  const post=(path:string,key:string,args:object,source=origin)=>fetch(origin+path,{method:'POST',headers:{Origin:source,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args)});
  const owner=hash.slice(1);
  const call=async(name:string,args:object)=>(await (await post('/tool',owner,{name,arguments:args})).json() as any)._meta.novel;
  const base={title:'回传测试',kind:'chapter',body:'头段\n合成选段\n尾段',expected:0,request:randomUUID()};
  const {item}=await call('save_draft',base);
  const ticket=randomUUID(),req={item,ticket,rev:1,start:3,end:7};
  const open=async()=>new URL((await call('begin_revision',req)).link);
  const old=await open(),link=await open(),key=link.hash.slice(1);
  assert.equal(link.origin,origin);assert.match(await (await fetch(link)).text(),/回传候选稿/);
  const data={replacement:'候选内容'};
  assert.equal((await post('/suggest',old.hash.slice(1),data)).status,403);
  assert.equal((await post('/suggest',owner,data)).status,403);
  assert.equal((await post('/suggest',key,data,'https://wrong.invalid')).status,403);
  assert.equal((await post('/suggest',key,{...data,item})).status,400);
  for(const name of ['save_draft','read_draft','approve','read_proposal'])assert.equal((await post('/tool',key,{name,arguments:{item}})).status,403);
  assert.equal((await post('/tool',owner,{name:'propose_revision',arguments:{ticket,...data}})).status,403);
  const submit=async(replacement:string)=>await (await post('/suggest',key,{replacement})).json() as any;
  assert.equal((await call('read_proposal',{ticket})).replacement,null);
  assert.deepEqual(await submit(data.replacement),{received:true});
  assert.deepEqual(await submit(data.replacement),{received:true});
  assert.equal((await submit('第二份')).isError,true);
  assert.equal((await call('read_draft',{item})).body,base.body);
  const v=await call('read_proposal',{ticket});
  const body=base.body.slice(0,v.start)+v.replacement+base.body.slice(v.end);
  assert.equal(body,'头段\n候选内容\n尾段');
  await call('save_draft',{...base,body,item,expected:1,request:randomUUID()});
  assert.equal((await call('read_draft',{item})).rev,2);
  assert.equal((await submit(data.replacement)).isError,true);
  assert.equal((await call('search_canon',{query:data.replacement})).hits.length,0);
 }finally{
  if(proc.exitCode===null){const exit=once(proc,'exit');proc.kill('SIGKILL');await exit}
  rmSync(dir,{recursive:true,force:true})
 }
});
