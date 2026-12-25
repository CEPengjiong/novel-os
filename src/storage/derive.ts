import type {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {smart} from '../intelligence.js';

// 调用者持有批准或重建事务。版本、正式指针、检索块、记忆与任务同时提交。
export function derive(db:DatabaseSync,project:string,item:string,rev:number){
 const row=db.prepare("SELECT i.kind,i.access,i.branch,r.body,c.seq FROM canon c JOIN revisions r USING(project,item,rev) JOIN items i USING(project,item) WHERE c.project=? AND c.item=? AND c.rev=?").get(project,item,rev);
 if(!row)throw Error('STALE');
 const insert=db.prepare('INSERT OR REPLACE INTO vectors(chunk,model,dim,embedding) VALUES(?,?,?,?)');
 for(const c of db.prepare('SELECT id,text FROM chunks WHERE project=? AND item=? AND rev=?').iterate(project,item,rev)){
  const v=smart.vector(String(c.text));insert.run(c.id,smart.model,smart.dim,new Uint8Array(v.buffer))
 }
 if(row.kind==='chapter'){
  const names=db.prepare("SELECT i.item,r.title AS name FROM items i JOIN canon c USING(project,item) JOIN revisions r USING(project,item,rev) WHERE i.project=? AND i.kind='person' AND i.branch='main' AND i.access='shared' ORDER BY i.rowid").all(project) as {item:string;name:string}[];
  const m=smart.extract(String(row.body),names);
  db.prepare('INSERT OR IGNORE INTO memories(project,item,rev,seq,summary,ending,open_threads) VALUES(?,?,?,?,?,?,?)').run(project,item,rev,row.seq,m.summary,m.ending,JSON.stringify(m.threads));
  // 重建只替换本程序的候选，保留作者单独维护的事实。
  db.prepare("DELETE FROM facts WHERE project=? AND item=? AND rev=? AND fact LIKE 'auto:%' AND certainty='inference'").run(project,item,rev);
  const fact=db.prepare("INSERT INTO facts(project,fact,item,rev,subject,predicate,after_value,evidence,visibility,certainty) VALUES(?,?,?,?,?,?,?,?,'reader','inference')");
  for(const e of m.events)fact.run(project,'auto:'+randomUUID(),item,rev,e.subject,e.predicate,e.evidence,e.evidence)
 }
 db.prepare("UPDATE jobs SET state='done',last_error=NULL WHERE project=? AND item=? AND rev=? AND job IN ('memory','embed')").run(project,item,rev)
}

// 调用者持有写事务。限定主线共享正式版本。保留其他项目、草稿、人物私密记录和历史。
export function rebuild(db:DatabaseSync,project:string){
 const rows=db.prepare("SELECT c.item,c.rev FROM canon c JOIN items i USING(project,item) JOIN projects p USING(project) WHERE c.project=? AND p.archived=0 AND i.access='shared' AND i.branch='main' AND i.kind IN ('chapter','world','person','outline') ORDER BY i.rowid").all(project);
 for(const row of rows)derive(db,project,String(row.item),Number(row.rev));
 return rows.length
}
