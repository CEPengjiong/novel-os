import type {DatabaseSync} from 'node:sqlite';
import {storyEngine} from '../story.js';
export function previous(db:DatabaseSync,project:string,before?:string){
 const filter="i.project=? AND i.access='shared' AND i.kind='chapter' AND i.branch='main'";
 const row=before?db.prepare('SELECT i.rowid AS n FROM items i WHERE '+filter+' AND i.item=?').get(project,before):null;
 if(before&&!row)throw Error('UNAVAILABLE');
 const chapters=db.prepare('SELECT i.item,r.title,r.rev,r.story FROM items i LEFT JOIN canon c USING(project,item) LEFT JOIN revisions r USING(project,item,rev) WHERE '+filter+' AND i.rowid<? ORDER BY i.rowid').all(project,row?.n??Number.MAX_SAFE_INTEGER);
 const rows=chapters.map((r,i)=>({item:r.item,title:r.title,rev:r.rev,story:r.story,no:i+1})).filter(r=>r.rev!==null&&r.story!=='{}');
 return {...storyEngine.fold(rows),no:chapters.length+1}
}
