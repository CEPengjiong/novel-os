// 仅限本机测试的宿主模拟器。它不提供远程 MCP 端点，也不读取已有作品配置。
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {open,createProject,tx} from './storage/store.ts';
import {dispatch} from './search/local.ts';
import {spawn} from 'node:child_process';

const base=join(process.env.LOCALAPPDATA||homedir(),'NovelOS-Lab-06');
process.env.NOVEL_HOME=base;
const db=open();
const project=tx(db,()=>{
 const row=db.prepare("SELECT project FROM projects WHERE name='写作台测试' AND archived=0 ORDER BY rowid LIMIT 1").get();
 return row?String(row.project):createProject(db,'写作台测试')
});
const key=randomBytes(32).toString('hex');
const editor=readFileSync(new URL('../ui/editor.html',import.meta.url),'utf8');
const shell='<!doctype html><html lang="zh"><meta charset="utf-8"><title>NOVEL OS · 本地测试</title>'+
 '<style>body{margin:0}iframe{width:100%;height:100dvh;display:block;border:none}</style>'+
 '<iframe title="写作台"></iframe><script>'+readFileSync(new URL('../ui/lab.js',import.meta.url),'utf8')+'</script></html>';
const reply=readFileSync(new URL('../ui/reply.html',import.meta.url),'utf8');
const grants=new Map<string,{ticket:string;expires:number}>();
let origin='';
const server=createServer(async(req,res)=>{
 const done=(status:number,body='',mime='text/plain')=>{
  res.writeHead(status,{'Content-Type':mime+'; charset=utf-8','Cache-Control':'no-store',
   'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
   'Content-Security-Policy':"default-src 'none'; frame-ancestors 'self'; frame-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"});
  res.end(body)
 };
 if('http://'+req.headers.host!==origin)return done(403);
 if(req.method==='GET'&&req.url==='/reply')return done(200,reply,'text/html');
 if(req.method==='GET'&&(req.url==='/'||req.url==='/editor'))return done(200,req.url==='/'?shell:editor,'text/html');
 if(req.method!=='POST'||!['/tool','/suggest'].includes(req.url||''))return done(404);
 if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return done(403);
 for(const [id,g] of grants)if(g.expires<=Date.now())grants.delete(id);
 const auth=req.headers.authorization;
 const grant=auth?.startsWith('Bearer ')?grants.get(auth.slice(7)):undefined;
 if(req.url==='/suggest'?!grant:auth!=='Bearer '+key)return done(403);
 try{
   const chunks:Buffer[]=[];let bytes=0;
   for await(const part of req){
     bytes+=part.length;if(bytes>700000)return done(413);chunks.push(part)
   }
   const a=JSON.parse(Buffer.concat(chunks).toString());
   if(grant){
    if(!a||Object.keys(a).join()!=='replacement')return done(400);
    await dispatch(db,project,true,'propose_revision',{ticket:grant.ticket,replacement:a.replacement});
    return done(200,JSON.stringify({received:true}),'application/json')
   }
   if(a.name==='propose_revision')return done(403);
   const value=await dispatch(db,project,true,a.name,a.arguments);
   if(a.name==='begin_revision'){
    for(const [id,g] of grants)if(g.ticket===a.arguments.ticket)grants.delete(id);
    const token=randomBytes(32).toString('hex');
    grants.set(token,{ticket:a.arguments.ticket,expires:(value as {expires:number}).expires});
    return done(200,JSON.stringify({_meta:{novel:{...value,link:origin+'/reply#'+token}}}),'application/json')
   }
   done(200,JSON.stringify({_meta:{novel:a.name==='workspace_status'?{...value,lab:true}:value}}),'application/json')
 }catch(e){
   const message=e instanceof Error&&['CONFLICT','UNAVAILABLE','INVALID','REQUEST_REUSED'].includes(e.message)?e.message:'STORE_ERROR';
   done(200,JSON.stringify({isError:true,content:[{type:'text',text:message}]}),'application/json')
 }
});
server.listen(0,'127.0.0.1',()=>{
 const addr=server.address();if(!addr||typeof addr==='string')throw Error('BIND');
 origin='http://127.0.0.1:'+addr.port;
 console.log('仅供本机测试。请在浏览器打开下行完整地址，请勿分享。按 Ctrl+C 停止。');
 console.log(origin+'/#'+key);
 console.log('数据库目录',base);
 if(process.platform==='win32'&&process.argv.includes('--open')){
  const cmd=join(process.env.SystemRoot||'C:/Windows','System32','cmd.exe');
  // 地址完全由进程生成，端口为数字，凭据为十六进制。
  spawn(cmd,['/d','/c','start','""',origin+'/#'+key],{stdio:'ignore',windowsHide:true,windowsVerbatimArguments:true})
   .on('error',()=>console.log('请在浏览器打开上方完整地址。'))
 }
});
