import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,writeFileSync,rmSync,renameSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID,randomBytes,scryptSync,createCipheriv,createDecipheriv} from 'node:crypto';
import {root} from './store.ts';
const magic=Buffer.from('NOS1');
const key=(secret:string,salt:Buffer)=>scryptSync(secret,salt,32,{N:131072,r:8,p:1,maxmem:256*1024*1024});
export function seal(data:Buffer,secret:string){
  if(Array.from(secret).length<12)throw Error('SHORT_PASSWORD');
  const salt=randomBytes(16),iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key(secret,salt),iv);
  cipher.setAAD(magic);
  return Buffer.concat([magic,salt,iv,cipher.update(data),cipher.final(),cipher.getAuthTag()])
}
export function unseal(data:Buffer,secret:string){
  if(data.length<48||!data.subarray(0,4).equals(magic))throw Error('FORMAT');
  const cipher=createDecipheriv('aes-256-gcm',key(secret,data.subarray(4,20)),data.subarray(20,32),{authTagLength:16});
  cipher.setAAD(magic);cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([cipher.update(data.subarray(32,-16)),cipher.final()])
}
function verify(path:string){
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
    const v=Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if(![1,2,3].includes(v)||(v===3&&!db.prepare("SELECT 1 FROM sqlite_schema WHERE name='recovery' AND type='table'").get())||(v>=2&&!db.prepare("SELECT 1 FROM pragma_table_info('revisions') WHERE name='story'").get()) ||
       db.prepare('PRAGMA integrity_check').get()?.integrity_check!=='ok' ||
       db.prepare('PRAGMA foreign_key_check').all().length ||
       db.prepare("SELECT count(*) n FROM sqlite_schema WHERE type='table' AND name IN ('projects','items','revisions','canon','decisions','receipts','facts','memories','jobs','chunks','keywords','vectors')").get()?.n!==12)throw Error('CORRUPT')
  }finally{db.close()}
}
export function snapshot(db:DatabaseSync,home=root()){
  const dir=join(home,'snapshots');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const file=join(dir,Date.now()+'-'+randomUUID()+'.sqlite');
  const tmp=file+'.partial';
  try{
    db.prepare('VACUUM INTO ?').run(tmp);
    verify(tmp);
    renameSync(tmp,file);
    return file
  }finally{rmSync(tmp,{force:true})}
}
export function auto(db:DatabaseSync,home=root(),now=Date.now()){
  const dir=join(home,'snapshots');
  mkdirSync(dir,{recursive:true,mode:0o700});
  const files=readdirSync(dir).filter(p=>/^\d{13}-[0-9a-f-]{36}\.sqlite$/.test(p)).sort().reverse();
  if(files.length && now-statSync(join(dir,files[0])).mtimeMs < 86400000)return;
  const out=snapshot(db,home);
  for(const old of files.slice(13))rmSync(join(dir,old),{force:true});
  return out
}
export function restore(input:string,target:string,password?:string){
  const data=readFileSync(input);
  const bytes=password===undefined?data:unseal(data,password);
  mkdirSync(target,{mode:0o700}); // 仅新目录，绝不覆盖。
  const tmp=join(target,'restore.partial');
  try{
    writeFileSync(tmp,bytes,{flag:'wx',mode:0o600,flush:true});
    verify(tmp);
    renameSync(tmp,join(target,'novel.sqlite'))
  }finally{rmSync(tmp,{force:true})}
}
