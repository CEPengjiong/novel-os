import {inline} from "../scripts/inline.ts";
// 在受控的最小 DOM 中运行交付的内联 JS。仅覆盖行为，不验证浏览器排版。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script,createContext} from 'node:vm';
class Element{
 value='';textContent='';children:Element[]=[];dataset:Record<string,string>={};
 disabled=false;readOnly=false;open=false;className='';classList={toggle(){return true}};style={};id='';
 replaceChildren(){this.children=[];this.textContent=''}
 append(c:Element){this.children.push(c)}
 selectionStart=0;selectionEnd=0;
 setSelectionRange(start:number,end:number){this.selectionStart=start;this.selectionEnd=end}
 focus(){}close(){this.open=false}showModal(){this.open=true}
 click(){if(!this.disabled)return this.onclick()}
 onclick:()=>any=()=>{};oninput:()=>any=()=>{};onsubmit:(e:any)=>any=()=>{};
}
type Peer={html:string;request:(method:string,params:any)=>Promise<any>};
async function mount(demo:boolean,write=true,peer?:Peer){
 const html=peer?.html||readFileSync('ui/editor.html','utf8');
 let script=html.split('<script type="module">')[1].split('</script>')[0];
 if(demo)script=script.replace('const preview=null;',()=>inline());
 const els:Record<string,Element>={};
 for(const m of html.matchAll(/id="(\w+)"/g))els[m[1]]=new Element();
 const document={getElementById:(id:string)=>els[id],querySelectorAll:()=>[],createElement:()=>new Element(),addEventListener(){},body:new Element()};
 let listen:(e:object)=>void;
 let row:Record<string,unknown>|undefined;
 const parent={postMessage({method,id,params}:any){
  if(!id)return;
  if(peer&&method==='tools/call'){
   void peer.request(method,params).then(result=>listen({origin:'https://mock.invalid',source:parent,data:{jsonrpc:'2.0',id,result}}));
   return
  }
  let result:unknown={};
  if(method==='tools/call'){
   const {name,arguments:a}=params;
   if(name==='workspace_status')result={_meta:{novel:{write,name:'空白测试'}}};
   else if(name==='list_items')result={_meta:{novel:{items:row?[row]:[]}}};
   else if(name==='read_draft')result={_meta:{novel:row}};
   else if(name==='save_draft'){
    if(row)result={isError:true,content:[{text:'CONFLICT'}]};
    else{row={...a,item:'TEST',rev:1};result={_meta:{novel:row}}}
   }else if(name==='search_canon'||name==='search_hybrid')result={structuredContent:{hits:[]}};
   else if(name==='chapter_memory')result={_meta:{novel:{chapters:[],next:null}}};else throw Error(name)
  }
  listen({origin:'https://mock.invalid',source:parent,data:{jsonrpc:'2.0',id,result}})
 }};
 const window={parent,addEventListener:(k:string,fn:typeof listen)=>{if(k==='message')listen=fn}};
 const api=await new Script('(async()=>{'+script+'\nreturn {tool,inspect,checkpoint,get:()=>active,showTab:k=>{tab=k;panel()}}})()').runInContext(createContext({parent,document,window,setTimeout,clearTimeout,crypto:globalThis.crypto}));
 const find=(el:Element,t:string):Element|undefined=>{
  if(el.children[0]?.textContent===t)return el;
  for(const c of el.children){const b=find(c,t);if(b)return b}
 };
 return {els,api,button:(t:string)=>{const b=find(els.details,t);assert.ok(b,t);return b}}
}
test('编辑器模拟宿主加载、保存、重开、检索、冲突保留修改',async()=>{
 const {els,api}=await mount(false);
 assert.equal(els.project.textContent,'空白测试');
 els.title.value='临时';els.body.value='测试';els.body.oninput();
 await els.save.click();assert.equal(els.status.textContent,'已保存到本机');
 await els.add.click();assert.equal(els.body.value,'');
 await els.list.children[0].click();assert.equal(els.body.value,'测试');
 api.showTab('find');const form=els.panel.children[1];
 form.children[0].value='测试';await form.onsubmit({preventDefault(){}});
 assert.match(els.panel.children[3].textContent,/没有匹配/);
 els.body.value='保留草稿';els.body.oninput();await els.save.click();
 assert.match(els.status.textContent,/版本冲突/);assert.equal(els.body.value,'保留草稿');
 await els.add.click();assert.equal(els.body.value,'保留草稿')
});
test('只读模式不能添加、修改或保存',async()=>{
 const {els}=await mount(false,false);
 assert.ok(els.add.disabled&&els.body.readOnly&&els.save.disabled)
});
test('离线演示保留正式版、退回修订、批准、历史载入和作品隔离',async()=>{
 const {els,api,button}=await mount(true);
 assert.equal(els.project.textContent,'雨停之前');assert.equal(api.get().rev,2);
 const hits=async()=>(await api.tool('search_canon',{query:'独立测试短语'})).hits;
 els.body.value='独立测试短语';els.body.oninput();await els.save.click();
 assert.equal(api.get().rev,3);assert.equal((await hits()).length,0);
 els.review.click();await button('退回修改').click();assert.equal(els.stage.textContent,'需修改');
 els.body.value+='修订';els.body.oninput();await els.save.click();els.review.click();await button('模拟批准').click();
 assert.equal((await hits())[0].rev,4);
 await api.inspect(api.get(),1);button('将此版本载入为待保存修改').click();
 assert.equal(els.stage.textContent,'未保存');await els.save.click();
 assert.equal(api.get().rev,5);assert.equal((await hits())[0].rev,4);
 els.shelf.click();await els.details.children[1].click();
 assert.equal(els.project.textContent,'海上邮局');assert.equal((await hits()).length,0);
 assert.doesNotMatch(els.body.value,/林苇/)
});
test('演示能查看前情、追溯人物事件、排除当前章并生成写作参考',async()=>{
 const {els,api}=await mount(true);
 const before=api.get().item;
 const c=await api.tool('get_context',{query:'雨伞',before});
 assert.equal(c.chapters.length,3);assert.equal(c.chapters[0].events[0].name,'周衡');
 assert.equal(c.search.hits[0].match,'concept');
 assert.ok(!JSON.stringify(c).includes('第七站台'));
 const previous=els.body.value;
 els.panel.children.at(-1)!.click();
 const form=els.details.children[1];form.children[0].value='雨伞';
 await form.onsubmit({preventDefault(){}});
 const text=els.details.children[2].children[0].textContent;
 assert.match(text,/候选事件/);assert.match(text,/蓝布伞/);assert.equal(els.body.value,previous)
});

import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
test('MCP 本机联调 · stdio 发现、实际资源、模拟宿主挂载、回读前情、拒绝写入',{timeout:12000},async()=>{
 const proc=spawn(process.execPath,['src/mcp/probe.ts'],{env:{...process.env,NOVEL_DEMO_WRITE:'1'}});
 let id=0;const pending=new Map<number,(m:any)=>void>();
 const reader=createInterface({input:proc.stdout});
 reader.on('line',s=>{const m=JSON.parse(s);pending.get(m.id)?.(m);pending.delete(m.id)});
 function send(method:string,params:object){
   return new Promise<any>(resolve=>{
    pending.set(++id,resolve);
    proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method,params,id})+'\n')
   })
 }
 async function request(method:string,params:object){
  const reply=await send(method,params);
  assert.equal(reply.error,undefined);return reply.result
 }
 try{
  const info=await request('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'self-check',version:'1'},capabilities:{}});
  assert.equal(info.serverInfo.version,'0.6.0');
  proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const listing=await request('tools/list',{});
  assert.equal(listing.tools.length,12);assert.ok(listing.tools.every((x:any)=>x.annotations.readOnlyHint));
  const uri=listing.tools.find((x:any)=>x.name==='open_workspace')._meta.ui.resourceUri;
  const workspace=await request('tools/call',{name:'open_workspace',arguments:{}});
  assert.equal(workspace.structuredContent.write,false);
  const html=(await request('resources/read',{uri})).contents[0].text;
  assert.ok(!html.includes('雨停之前'));
  const {els,api}=await mount(false,false,{html,request});
  assert.equal(els.title.value,'只读测试章');assert.ok(els.save.disabled);
  const ctx=await api.tool('get_context',{query:'银色纸签',before:api.get().item});
  assert.equal(ctx.chapters[0].title,'连接检查');
  assert.equal(ctx.search.hits[0].title,'连接检查');assert.equal(ctx.search.mode,'hybrid');
  assert.equal((await send('tools/call',{name:'save_draft',arguments:{}})).error.code,-32602);
 }finally{
  const stopped=once(proc,'exit');proc.stdin.end();await stopped;reader.close()
 }
});
test('演示校对可推进到回收，作者批准前不会改变下一章记录',async()=>{
 const {els,button,api}=await mount(true);
 const chapters=(await api.tool('list_items')).items.filter((x:any)=>x.kind==='chapter');
 const prior=()=>api.tool('story_log',{before:chapters[4].item});
 await els.studio.click();
 button('处理伏笔').click();
 const box=els.details.children[0],form=box.children[3],fields=form.children[1];
 assert.equal(fields.children[0].children[1].value,'车票上的字');
 fields.children[1].children[1].value='回收';form.children[2].children[1].value='父亲署名';
 button('加入本章').click();els.close.click();
 await els.save.click();assert.equal((await prior()).clues[0].action,'推进');
 els.review.click();await button('模拟批准').click();
 assert.equal((await prior()).clues[0].action,'回收')
});
test('局部改写需主动采纳，保存只新增一版，其他段落保持不变',async()=>{
 const {els,button,api}=await mount(true);
 const old=els.body.value;els.rewrite.click();button('试用示例稿').click();
 assert.equal(els.body.value,old);button('采纳到编辑区').click();
 assert.equal(els.stage.textContent,'未保存');assert.equal(api.get().rev,2);
 assert.equal(els.body.value.slice(els.body.value.indexOf('\n')),old.slice(old.indexOf('\n')));
 await els.save.click();assert.equal(api.get().rev,3);assert.equal(api.get().approved,null);
 assert.equal((await api.tool('read_version',{item:api.get().item,rev:2})).body,old)
});
test('演示暂存、离开、恢复及重新存稿，保留原副本',async()=>{
 const {els,api,button}=await mount(true);
 const base=api.get().rev;
 els.title.value='恢复示例';els.body.value='写到一半。';els.body.oninput();
 await els.protect.click();await button('暂存并离开编辑').click();
 assert.equal(api.get().rev,base);assert.notEqual(els.body.value,'写到一半。');
 await els.protect.click();await button('恢复示例').click();await button('载入编辑区').click();
 assert.equal(els.body.value,'写到一半。');assert.equal(els.stage.textContent,'未保存');
 await els.save.click();assert.equal(api.get().rev,base+1);assert.equal((await api.tool('list_recovery')).rows.length,1)
});
test('输入静置触发暂存，网络故障保留输入并用同一标识重试',async()=>{
 const events:any[]=[];
 const peer={html:readFileSync('ui/editor.html','utf8'),request:async(_:string,p:any)=>{
  const ok=(v:any)=>({_meta:{novel:v}});
  switch(p.name){
   case 'workspace_status':return ok({write:true,recovery:true,name:'断线测试'});
   case 'list_items':return ok({items:[]});
   case 'list_recovery':return ok({rows:[]});
   case 'chapter_memory':return ok({chapters:[],next:null});
   case 'put_recovery':events.push(p.arguments);
     return events.length===1?{isError:true,content:[{text:'HOST'}]}:ok(p.arguments);
   default:throw Error(p.name)
  }
 }};
 const {els,api}=await mount(false,true,peer);
 els.body.value='断线测试输入';els.body.oninput();
 await new Promise(r=>setTimeout(r,1750));
 assert.equal(events.length,1);assert.match(els.protect.textContent,/重试/);
 assert.equal(els.body.value,'断线测试输入');
 await api.checkpoint();assert.deepEqual(events[0],events[1]);assert.equal(els.protect.textContent,'已自动暂存');
 assert.equal(els.stage.textContent,'未保存')
});
