import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {homedir,freemem} from 'node:os';
import {spawnSync} from 'node:child_process';
process.chdir(fileURLToPath(new URL('..',import.meta.url)));
const [major,minor]=process.versions.node.split('.').map(Number);
const mode=process.argv[2]||'start';
function stop(text){console.error(text);process.exit(1)}
if(major!==24||minor<24)stop('需要 Node.js 24.24.x 或更新的 24.x 版本。当前 '+process.version);
if(!['start','check','review','ollama','model-check'].includes(mode))stop('未知启动选项。');
for(const f of ['ui/editor.html','src/lab.ts','db/003.sql','src/mcp/probe.ts']){
 if(!existsSync(f))stop('缺少 '+f+'，请完整解压工程目录。')
}
const {DatabaseSync}=await import('node:sqlite');
const root=process.env.LOCALAPPDATA||homedir();
let temp;
try{
 temp=mkdtempSync(join(root,'nos-check-'));
 const db=new DatabaseSync(join(temp,'scratch.sqlite'));
 try{
  db.exec("CREATE VIRTUAL TABLE words USING fts5(text,tokenize='trigram');INSERT INTO words VALUES('临时检查')");
  if(!db.prepare("SELECT 1 FROM words WHERE words MATCH '临时检'").get())throw Error('FTS5');
  console.log('✓ '+process.version+' · SQLite '+db.prepare('SELECT sqlite_version() AS v').get().v+' · FTS5 · 用户目录可写');
 }finally{db.close()}
} catch{stop('本机 SQLite 或用户目录写入检查失败，请检查 Node 版本和目录权限。')}
finally{if(temp)rmSync(temp,{recursive:true,force:true})}
console.log('当前可用系统内存约 '+(freemem()/1073741824).toFixed(1)+' GiB');
process.env.NOVEL_OLLAMA=mode==='ollama'?'1':'0';
if(mode==='check'){
 const r=spawnSync(process.execPath,['--test','--test-name-pattern=MCP','test/editor.test.ts'],{stdio:'inherit',timeout:25000});
 if(r.status!==0)stop('本机 MCP 自检未通过。');
 console.log('✓ 只读服务与模拟宿主通过。账户权限、ChatGPT 渲染、私有隧道和远程写入均未验证。');
 console.log('用于只读联调的本机命令',JSON.stringify({command:process.execPath,args:[join(process.cwd(),'src','mcp','probe.ts')]}))
}else if(mode==='model-check'){
 const {enhance}=await import('../src/search/local.ts');
 const out=await enhance({mode:'hybrid',hits:[{score:1,match:'concept',excerpt:'列车停在月台。'},{score:1,match:'concept',excerpt:'清晨的港湾。'}]},'车站');
 if(out.neural!=='active')stop('本机 bge-m3:latest 未在 6 秒内返回有效向量。可使用 Start.cmd 继续。');
 console.log('✓ 合成短句已获得有效本机向量。未访问项目数据库。')
}else if(mode==='review'){
 await import('./lab-review.ts')
}else{
 console.log(mode==='ollama'?'已选择本机 Ollama 重排。仅用于可信的本机 bge-m3:latest，不下载模型。':'已选择内置轻量检索。');
 if(!process.argv.includes('--headless'))process.argv.push('--open');await import('../src/lab.ts')
}
