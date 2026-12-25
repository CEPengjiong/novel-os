import {request} from 'node:http';
import {cosine} from './fusion.ts';
import type {DatabaseSync} from 'node:sqlite';
import {call} from '../mcp/tools.ts';

export const model='bge-m3:latest';
type Hit={score:number;excerpt:string;match:string};
type Search={mode:string;hits:Hit[];neural?:string};
type Transport=(texts:string[])=>Promise<unknown>;
let running=false;
let last='idle';
export function localState(){
 return {mode:process.env.NOVEL_OLLAMA==='1'?'optional':'builtin',last:running?'running':last}
}
// 只连接本机。无代理、无重定向、不拉取模型，失败时保留原有本地排序。
export const embed:Transport=input=>loopback(input,11434);
export function loopback(input:string[],port:number):Promise<unknown>{return new Promise((resolve,reject)=>{
 const payload=JSON.stringify({model,input,truncate:false,keep_alive:'1m'});
 const req=request({host:'127.0.0.1',port,path:'/api/embed',method:'POST',agent:false,
   headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload)}},res=>{
  if(res.statusCode!==200){res.destroy();reject(Error('OFFLINE'));return}
  let size=0;const parts:Buffer[]=[];
  res.on('error',reject);
  res.on('data',(chunk:Buffer)=>{
   size+=chunk.length;
   if(size>2*1024*1024){res.destroy(Error('SIZE'));return}
   parts.push(chunk)
  });
  res.on('end',()=>{
   try{const out=JSON.parse(Buffer.concat(parts).toString('utf8'));
    if(out.model!==model)throw Error('MODEL');resolve(out.embeddings)
   }catch(e){reject(e)}
  })
 });
 const timer=setTimeout(()=>req.destroy(Error('TIMEOUT')),6000);
 req.on('close',()=>clearTimeout(timer));req.on('error',reject);req.end(payload)
})}
export async function enhance(search:Search,query:string,send:Transport=embed){
 if(search.mode!=='hybrid'||search.hits.length<2)return {...search,neural:'skipped'};
 if(running)return {...search,neural:'busy'};
 running=true;
 try{
  const inputs=[query,...search.hits.slice(0,8).map(h=>Array.from(h.excerpt).slice(0,220).join(''))];
  const raw=await send(inputs);
  if(!Array.isArray(raw)||raw.length!==inputs.length||raw.some(v=>!Array.isArray(v)||!v.length||v.length>4096||!v.every(Number.isFinite)))throw Error('INVALID');
  const vectors=raw.map(x=>Float32Array.from(x));
  const hits=search.hits.slice(0,8).map((h,i)=>({...h,score:h.score+cosine(vectors[0],vectors[i+1])*.7}));
  hits.sort((a,b)=>Number(b.match==='exact')-Number(a.match==='exact')||b.score-a.score);
  last='active';return {...search,neural:'active',hits}
 }catch{last='fallback';return {...search,neural:'fallback'}}
 finally{running=false}
}
export async function dispatch(db:DatabaseSync,project:string,write:boolean,name:string,args:unknown,allowModel=true){
 const result=call(db,project,write,name,args);
 if(name==='workspace_status'){const engine=allowModel?localState():{mode:'builtin',last:'idle'};return {...result,model:engine.mode,engine}}
 if(!allowModel||process.env.NOVEL_OLLAMA!=='1'||!['search_hybrid','get_context'].includes(name))return result;
 const search=(name==='get_context'?(result as {search:Search}).search:result) as Search;
 const ranked=await enhance(search,(args as {query:string}).query);
 // 模型返回前，作者可能批准了新版或收回共享范围。重读并在变化时舍弃旧结果。
 const fresh=call(db,project,write,name,args);
 if(JSON.stringify(fresh)!==JSON.stringify(result))return fresh;
 return name==='get_context'?{...result,search:ranked}:ranked
}
