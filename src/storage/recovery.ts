import type {DatabaseSync} from 'node:sqlite';
import {storyEngine} from '../story.js';
const visible=" FROM recovery r LEFT JOIN items i ON i.project=r.project AND i.item=r.item WHERE r.project=? AND r.closed=0 AND (r.item IS NULL OR (i.access='shared' AND i.branch='main' AND i.kind=r.kind))";
export function pending(db:DatabaseSync,p:string,cursor=0){
 const rows=db.prepare('SELECT r.slot,r.seq,r.item,r.base,r.kind,r.title,r.updated,length(r.body) AS size'+visible+' ORDER BY r.updated DESC,r.slot LIMIT 21 OFFSET ?').all(p,cursor);
 return {rows:rows.slice(0,20),next:rows.length>20?cursor+20:null}
}
export function readCopy(db:DatabaseSync,p:string,slot:string){
 const row=db.prepare('SELECT r.slot,r.seq,r.item,r.base,r.kind,r.title,r.body,r.story,r.updated'+visible+' AND r.slot=?').get(p,slot);
 if(!row)throw Error('UNAVAILABLE');return row
}
export function putCopy(db:DatabaseSync,p:string,a:Record<string,unknown>){
 const slot=String(a.slot),seq=Number(a.seq),item=a.item?String(a.item):null,base=Number(a.expected),kind=String(a.kind);
 if(item){
  const ok=db.prepare("SELECT 1 FROM items JOIN revisions USING(project,item) WHERE project=? AND item=? AND rev=? AND kind=? AND access='shared' AND branch='main'").get(p,item,base,kind);
  if(!ok)throw Error('UNAVAILABLE')
 }else if(base!==0)throw Error('INVALID');
 if(kind!=='chapter'&&a.story!==undefined)throw Error('INVALID');
 const story=kind==='chapter'?JSON.stringify(storyEngine.parse(a.story as string|undefined)):null;
 const title=String(a.title),body=String(a.body),now=Date.now();
 const old=db.prepare('SELECT * FROM recovery WHERE project=? AND slot=?').get(p,slot);
 if(old){
  if(old.closed||old.item!==item||old.base!==base||old.kind!==kind||Number(old.seq)>seq)throw Error('CONFLICT');
  if(old.seq===seq){
   if(old.title!==title||old.body!==body||old.story!==story)throw Error('CONFLICT');
   return {slot,seq,updated:old.updated}
  }
 }
 db.prepare('INSERT INTO recovery(project,slot,seq,item,base,kind,title,body,story,updated) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(project,slot) DO UPDATE SET seq=excluded.seq,title=excluded.title,body=excluded.body,story=excluded.story,updated=excluded.updated').run(p,slot,seq,item,base,kind,title,body,story,now);
 return {slot,seq,updated:now}
}
// 由调用方在事务中完成。有新内容时拒绝清理，不静默丢失其他窗口修改。
export function finishCopy(db:DatabaseSync,p:string,slot:string,seq:number){
 const row=db.prepare('SELECT closed,seq FROM recovery WHERE project=? AND slot=?').get(p,slot);
 if(row&&!row.closed){
  if(Number(row.seq)>seq)throw Error('CONFLICT');
  readCopy(db,p,slot)
 }
 if(row?.closed)return {closed:true};
 db.prepare('INSERT INTO recovery(project,slot,seq,updated,closed) VALUES(?,?,?,?,1) ON CONFLICT(project,slot) DO UPDATE SET closed=1,seq=excluded.seq,updated=excluded.updated,item=NULL,base=NULL,kind=NULL,title=NULL,body=NULL,story=NULL').run(p,slot,seq,Date.now());
 return {closed:true}
}
