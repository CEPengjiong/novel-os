import {dispatch} from '../search/local.ts';
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import type {DatabaseSync} from 'node:sqlite';
import {tools,uri,enabled} from './tools.ts';
export async function serve(db:DatabaseSync,project:string,write:boolean,allowModel=true){
const resource={uri,name:'novel-editor',mimeType:'text/html;profile=mcp-app'};
const version='2025-11-25';
let state=0;
const send=(id:unknown,result:unknown)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n');
const err=(id:unknown,code:number,message:string)=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,error:{code,message}})+'\n');
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  let m;
  try{m=JSON.parse(line)}catch{err(null,-32700,'Parse error');continue}
  if(m?.jsonrpc!=='2.0'||typeof m.method!=='string'){err(null,-32600,'Invalid Request');continue}
  const {method,id,params:p={}}=m;
  if(id===undefined){
    if(method==='notifications/initialized'&&state===1)state=2;
    continue
  }
  if(typeof id!=='string'&&!Number.isSafeInteger(id)){err(null,-32600,'Invalid id');continue}
  if(method==='ping'){send(id,{});continue}
  if(method==='initialize'&&!state){
    state=1;
    send(id,{protocolVersion:version,capabilities:{tools:{},resources:{}},serverInfo:{name:'novel-os',version:'0.6.0'}});continue
  }
  if(state!==2){err(id,-32600,'Initialize first');continue}
  switch(method){
    case 'tools/list':send(id,{tools:tools.filter(t=>enabled(t,write))});break;
    case 'resources/list':send(id,{resources:[resource]});break;
    case 'resources/read':
      if(p?.uri!==uri)err(id,-32002,'Missing resource');
      else send(id,{contents:[{...resource,text:readFileSync(new URL('../../ui/editor.html',import.meta.url),'utf8')}]});
      break;
    case 'tools/call':{
      if(!tools.some(t=>t.name===p?.name&&enabled(t,write))){err(id,-32602,'Unknown tool');break}
      try{
        const result=await dispatch(db,project,write,p.name,p.arguments??{},allowModel);
        const uiOnly=tools.find(t=>t.name===p.name)!._meta.ui.visibility.length===1;
        send(id,uiOnly?{content:[{type:'text',text:'已返回编辑器'}],_meta:{novel:result}}:
          {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result});
      }catch(e){
        const code=e instanceof Error&&['UNAVAILABLE','CONFLICT','REQUEST_REUSED','INVALID'].includes(e.message)?e.message:'STORE_ERROR';
        send(id,{isError:true,content:[{type:'text',text:code}]})
      }break
    }
    default:err(id,-32601,'Method not found')
  }
}
}
