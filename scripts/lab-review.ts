import {previous} from '../src/storage/story.ts';
import {storyEngine} from '../src/story.js';
// 仅在本地交互终端操作隔离测试库，禁止经 MCP 运行。
import {createInterface} from 'node:readline/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {open,decide} from '../src/storage/store.ts';
import {auto} from '../src/storage/backup.ts';
import {call} from '../src/mcp/tools.ts';
if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('LOCAL_TERMINAL_REQUIRED');
process.env.NOVEL_HOME=join(process.env.LOCALAPPDATA||homedir(),'NovelOS-Lab-06');
const db=open();
const ui=createInterface({input:process.stdin,output:process.stdout});
const display=(s:unknown)=>JSON.stringify(s).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,'�');
async function main(){
 const p=db.prepare("SELECT project FROM projects WHERE name='写作台测试' AND archived=0 ORDER BY rowid LIMIT 1").get();
 if(!p)return console.log('请先启动 npm run lab 并保存一份测试草稿。');
 const project=String(p.project);
 const all:{item:string;title:string;rev:number;decision:string|null}[]=[];
 for(let cursor=0;;cursor+=50){
   const result=call(db,project,false,'list_items',{cursor}) as {items:typeof all};
   all.push(...result.items.filter(i=>!i.decision||i.decision==='defer'));
   if(result.items.length<50)break
 }
 if(!all.length)return console.log('测试库没有待审版本。');
 all.forEach((r,i)=>console.log(i+1,display(r.title),'v'+r.rev));
 const x=all[Number(await ui.question('输入条目编号，回车取消  '))-1];if(!x)return;
 const row=call(db,project,false,'read_version',{item:x.item,rev:x.rev}) as {body:string;kind:string;story:string};
 console.log('测试条目',x.item,'v'+x.rev,display(x.title));
 for(const line of row.body.split('\n'))console.log(display(line));
 if(row.kind==='chapter'){
  const s=storyEngine.parse(row.story),prior=previous(db,project,x.item);
  console.log('随版本审批的时间、人物变化与伏笔',display(s));
  for(const w of storyEngine.check(prior,s,row.body,prior.no))console.log('待核对',display(w.message))
 }
 const action=await ui.question('通过 approve ／ 退改 revise ／ 暂缓 defer ／ 部分采纳 partial ／ 否决 reject ／ 回车取消  ');
 if(!['approve','revise','defer','partial','reject'].includes(action))return;
 const note=await ui.question('输入决定理由，回车留空取消  ');if(!note.trim())return;
 if(await ui.question('本次决定为 '+action+'，输入 v'+x.rev+' 确认  ')!=='v'+x.rev)return;
 decide(db,project,x.item,x.rev,action,note);
 console.log('测试决定已记录。请在写作台点击刷新。');
 try{auto(db)}catch{console.warn('自动快照失败。决定已入库，无需重复审批。')}
}
try{await main()}finally{ui.close();db.close()}
