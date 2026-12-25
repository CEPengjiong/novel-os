import type {DatabaseSync} from 'node:sqlite';
// 请求只存在于创建该请求的服务进程中，不持久化正文或替换文本。
type Ticket={item:string;rev:number;start:number;end:number;expires:number;replacement?:string};
const inbox=new WeakMap<DatabaseSync,Map<string,Ticket>>();
export function proposal(db:DatabaseSync,project:string,method:string,a:Record<string,unknown>){
 let map=inbox.get(db);if(!map){map=new Map();inbox.set(db,map)}
 const now=Date.now();
 for(const [k,t] of map)if(now>=t.expires)map.delete(k);
 const key=project+'/'+a.ticket;
 let t=map.get(key);
 if(method==='begin_revision'){
  if(t&&(t.item!==a.item||t.rev!==a.rev||t.start!==a.start||t.end!==a.end))throw Error('CONFLICT');
  if(!t&&map.size>=128)throw Error('UNAVAILABLE');
  t??={item:String(a.item),rev:Number(a.rev),start:Number(a.start),end:Number(a.end),expires:now+900000};
 }
 if(!t)throw Error('UNAVAILABLE');
 const head=db.prepare("SELECT rev,body FROM revisions JOIN items USING(project,item) WHERE project=? AND item=? AND access='shared' AND branch='main' AND kind IN ('chapter','person','world','outline') ORDER BY rev DESC LIMIT 1").get(project,t.item);
 if(!head||head.rev!==t.rev){map.delete(key);throw Error('CONFLICT')}
 const body=String(head.body).replace(/\r\n?/g,'\n');
 if(t.end<=t.start||t.end>body.length||t.end-t.start>4000||!body.slice(t.start,t.end).isWellFormed())throw Error('INVALID');
 if(method==='begin_revision'){map.set(key,t);return {expires:t.expires}}
 if(method==='propose_revision'){
  if(t.replacement!==undefined&&t.replacement!==a.replacement)throw Error('CONFLICT');
  t.replacement=String(a.replacement);return {status:'pending_author'}
 }
 return {item:t.item,rev:t.rev,start:t.start,end:t.end,replacement:t.replacement??null}
}
