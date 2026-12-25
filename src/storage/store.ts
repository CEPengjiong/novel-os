import {finishCopy} from './recovery.ts';
import {storyEngine} from '../story.js';
import {derive} from "./derive.ts";
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {homedir} from 'node:os';
import {createHash,randomUUID} from 'node:crypto';

export function root(){
  return resolve(process.env.NOVEL_HOME || join(process.env.LOCALAPPDATA || homedir(),'.novel-os-dev'));
}
export function tx<T>(db:DatabaseSync,fn:()=>T):T{
  db.exec('BEGIN IMMEDIATE');
  try{const out=fn();db.exec('COMMIT');return out}
  catch(error){db.exec('ROLLBACK');throw error}
}
export function open(home=root()){
  mkdirSync(home,{recursive:true,mode:0o700});
  const db=new DatabaseSync(join(home,'novel.sqlite'));
  try{
  db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
  if([1,2].includes(Number(db.prepare('PRAGMA user_version').get()?.user_version))){
    db.prepare('VACUUM INTO ?').run(join(home,'pre-v3-'+randomUUID()+'.sqlite'));
  }
  tx(db,()=>{
    const version=db.prepare('PRAGMA user_version').get()!.user_version;
    if(version===0) db.exec(readFileSync(new URL('../../db/001.sql', import.meta.url),'utf8'));
    if(version===0||version===1)db.exec(readFileSync(new URL('../../db/002.sql',import.meta.url),'utf8'));
    if([0,1,2].includes(Number(version)))db.exec(readFileSync(new URL('../../db/003.sql',import.meta.url),'utf8'));
    else if(version!==3) throw Error('SCHEMA_MISMATCH');
  });
  return db
  }catch(e){db.close();throw e}
}
export function createProject(db:DatabaseSync,name:string){
  const project=randomUUID();
  db.prepare('INSERT INTO projects(project,name) VALUES (?,?)').run(project,name);
  return project
}
export type Draft={request:string;item?:string;kind:string;expected:number;title:string;body:string;story?:string;slot?:string;seq?:number};
export function save(db:DatabaseSync,project:string,d:Draft,access:'private'|'shared'='private'):{item:string;rev:number}{
  return tx(db,()=>{
    if((d.slot===undefined)!==(d.seq===undefined))throw Error('INVALID');
    if(d.story!==undefined&&d.kind!=='chapter')throw Error('INVALID');
    let story=d.story===undefined?'{}':JSON.stringify(storyEngine.parse(d.story));
    const fingerprint=createHash('sha256').update(JSON.stringify([d.item??null,d.kind,d.expected,d.title,d.body,access,...(d.story===undefined?[]:[story]),...(d.slot?[d.slot,d.seq]:[])])).digest('hex');
    const old=db.prepare('SELECT * FROM receipts WHERE project=? AND request=?').get(project,d.request);
    if(old){
      if(old.fingerprint!==fingerprint)throw Error('REQUEST_REUSED');
      return JSON.parse(String(old.response));
    }
    const item=d.item??randomUUID();
    if(!d.item){
      if(d.expected!==0)throw Error('CONFLICT');
      db.prepare('INSERT INTO items(project,item,kind,access) VALUES (?,?,?,?)').run(project,item,d.kind,access);
    }else{
      const head=db.prepare(`SELECT max(rev) AS rev FROM revisions JOIN items USING(project,item)
        WHERE project=? AND item=? AND kind=? AND branch='main' AND access=?`).get(project,item,d.kind,access);
      if(head?.rev!==d.expected)throw Error('CONFLICT');
      if(d.story===undefined)story=String(db.prepare('SELECT story FROM revisions WHERE project=? AND item=? AND rev=?').get(project,item,d.expected)!.story);
    }
    const rev=d.expected+1;
    db.prepare("INSERT INTO revisions(project,item,rev,base,title,body,origin,story) VALUES (?,?,?,?,?,?,'draft',?)").run(project,item,rev,d.expected||null,d.title,d.body,story);
    if(d.slot)finishCopy(db,project,d.slot,d.seq!);
    const out={item,rev};
    db.prepare("INSERT INTO receipts VALUES (?,?,?,?)").run(project,d.request,fingerprint,JSON.stringify(out));
    return out
  })
}
export function decide(db:DatabaseSync,project:string,item:string,rev:number,result:string,note:string){
  return tx(db,()=>{
    const row=db.prepare('SELECT rev,title,body FROM revisions WHERE project=? AND item=? ORDER BY rev DESC LIMIT 1').get(project,item);
    if(!row||row.rev!==rev)throw Error('CONFLICT');
    const prev=db.prepare('SELECT seq,result FROM decisions WHERE project=? AND item=? AND rev=? ORDER BY seq DESC LIMIT 1').get(project,item,rev);
    if(prev && prev.result!=='defer') throw Error('CLOSED');
    const seq=Number(prev?.seq??0)+1;
    if(!note.trim())throw Error('NEED_NOTE');
    db.prepare("INSERT INTO decisions(project,item,rev,seq,result,note,actor) VALUES (?,?,?,?,?,?,'author')").run(project,item,rev,seq,result,note);
    if(result!=='approve')return;
    db.prepare(`INSERT INTO canon(project,item,rev,seq) VALUES (?,?,?,?)
      ON CONFLICT(project,item) DO UPDATE SET rev=excluded.rev,seq=excluded.seq`).run(project,item,rev,seq);
    db.prepare("UPDATE jobs SET state='stale' WHERE project=? AND item=? AND rev<>?").run(project,item,rev);
    db.prepare("DELETE FROM chunks WHERE project=? AND item=?").run(project,item);
    const chars=Array.from(String(row.title)+'\n'+String(row.body));
    const insert=db.prepare("INSERT INTO chunks(project,item,rev,pos,text) VALUES (?,?,?,?,?)");
    for(let pos=0;pos<chars.length;pos+=768){
      insert.run(project,item,rev,pos,chars.slice(pos,pos+896).join(''));
      if(pos+896>=chars.length)break;
    }
    db.prepare(`INSERT INTO jobs SELECT project,item,?,'memory','queued',NULL FROM items
      WHERE project=? AND item=? AND kind='chapter'`).run(rev,project,item);
    db.prepare("INSERT INTO jobs VALUES (?,?,?,'embed','queued',NULL)").run(project,item,rev);
    derive(db,project,item,rev)
  })
}
export function search(db:DatabaseSync,project:string,q:string){
  const long=Array.from(q).length>=3;
  const sql=`SELECT c.item,c.rev,c.pos,r.title,c.text,instr(c.text,?) AS hit FROM chunks c
    JOIN canon USING(project,item,rev) JOIN items i USING(project,item)
    JOIN revisions r USING(project,item,rev)
    ${long?'JOIN keywords ON keywords.rowid=c.id':''}
    WHERE c.project=? AND i.access='shared' AND i.branch='main'
    AND ${long?'keywords MATCH ?':'instr(c.text,?)>0'}
    ORDER BY ${long?'bm25(keywords),':''} c.item,c.pos LIMIT 24`;
  const seen=new Set<string>();
  return db.prepare(sql).all(q,project,long?'"'+q.replaceAll('"','""')+'"':q).flatMap(h=>{
    const at=Number(h.hit)-1,offset=Number(h.pos)+at,key=h.item+'/'+offset;
    if(seen.has(key))return [];
    seen.add(key);
    return [{item:h.item,rev:h.rev,title:h.title,offset,excerpt:Array.from(String(h.text)).slice(Math.max(0,at-48),at+Array.from(q).length+48).join('')}]
  }).slice(0,8)
}
