import {readFileSync,writeFileSync} from 'node:fs';
import {open,createProject,decide} from './storage/store.ts';
import {snapshot,auto,restore,seal} from './storage/backup.ts';
import {createInterface} from 'node:readline/promises';
import {Writable} from 'node:stream';
async function prompt(){
  if(!process.stdin.isTTY) throw Error('LOCAL_TERMINAL_REQUIRED');
  process.stderr.write('导出口令（至少 12 字符，输入隐藏） ');
  const rl=createInterface({input:process.stdin,terminal:true,output:new Writable({write(_a,_b,cb){cb()}})});
  try{return await rl.question('')}finally{rl.close();process.stderr.write('\n')}
}
const [cmd,a,b,c,d,e]=process.argv.slice(2);
if(cmd==='restore'||cmd==='decrypt'){
  restore(a,b,cmd==='decrypt'?await prompt():undefined);
  console.log('已验证并恢复到新目录',b);
}else{
  const db=open();
  try{
    switch(cmd){
      case 'create': console.log(createProject(db,a));break;
      case 'projects':console.table(db.prepare('SELECT * FROM projects').all());break;
      case 'inspect': console.log(JSON.stringify(db.prepare('SELECT * FROM revisions WHERE project=? AND item=? AND rev=?').get(a,b,Number(c))??null,null,2));break;
      case 'decide':decide(db,a,b,Number(c),d,e); console.log('已记录',d);break;
      case 'backup':console.log(snapshot(db));break;
      case 'export':{
        const secret=await prompt();
        if(secret!==await prompt())throw Error('MISMATCH');
        const blob=seal(readFileSync(snapshot(db)),secret);
        writeFileSync(a,blob,{flag:'wx',mode:0o600,flush:true});console.log('已导出',a);break;
      }
      default: throw Error('用法见 README')
    }
    if(cmd==='create'||cmd==='decide')auto(db);
  }finally{db.close()}
}
