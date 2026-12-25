import type {DatabaseSync} from 'node:sqlite';
import {smart} from '../intelligence.js';
import {cosine,rrf} from './fusion.ts';

type Scope={filter:string;params:(string|number)[]};
type Hit={item:string;rev:number;title:string;offset:number;excerpt:string;match:string;score:number};
export function snapshotRead<T>(db:DatabaseSync,fn:()=>T):T{
 if(db.isTransaction)return fn();
 db.exec('BEGIN');
 try{const result=fn();db.exec('COMMIT');return result}
 catch(e){db.exec('ROLLBACK');throw e}
}
// before 指向当前章节（可以是草稿），严格排除该章、后文、人物档案和可能剧透的大纲。
function scope(db:DatabaseSync,p:string,before?:string):Scope{
 const filter="i.project=? AND i.branch='main' AND i.access='shared' AND i.kind IN ('chapter','world','person','outline')";
 if(!before)return {filter,params:[p]};
 const anchor=db.prepare("SELECT rowid AS n FROM items WHERE project=? AND item=? AND kind='chapter' AND branch='main' AND access='shared'").get(p,before);
 if(!anchor)throw Error('UNAVAILABLE');
 return {filter:filter+" AND i.kind='chapter' AND i.rowid<?",params:[p,Number(anchor.n)]}
}
const from=' FROM items i JOIN canon c USING(project,item) JOIN chunks k USING(project,item,rev) ';
export function hybrid(db:DatabaseSync,p:string,q:string,before?:string,exact=false){
 const {filter,params}=scope(db,p,before);
 const long=Array.from(q).length>=3;
 const keyword=db.prepare('SELECT k.id'+from+(long?' JOIN keywords ON keywords.rowid=k.id ':'')+' WHERE '+filter+
   (long?' AND keywords MATCH ? ORDER BY bm25(keywords),k.id':' AND instr(k.text,?)>0 ORDER BY k.id')+' LIMIT 40')
  .all(...params,long?'"'+q.replaceAll('"','""')+'"':q).map(x=>Number(x.id));
 const scores=new Map<number,number>();
 let mode=exact?'literal':'hybrid',reason='';
 if(!exact){
  const v=smart.vector(q);
  const scan=db.prepare('SELECT k.id,v.dim,v.embedding'+from+' LEFT JOIN vectors v ON v.chunk=k.id AND v.model=? WHERE '+filter);
  for(const x of scan.iterate(smart.model,...params)){
   if(x.dim!==smart.dim||!(x.embedding instanceof Uint8Array)||x.embedding.byteLength!==smart.dim*4){
    reason=x.dim===null?'INDEX_MISSING':'INDEX_INVALID';break
   }
   try{
    const y=new Float32Array(x.embedding.buffer.slice(x.embedding.byteOffset,x.embedding.byteOffset+x.embedding.byteLength));
    scores.set(Number(x.id),cosine(v,y))
   }catch{reason='INDEX_INVALID';break}
  }
  if(reason){scores.clear();mode='literal'}
 }
 const vector=[...scores.keys()].filter(k=>scores.get(k)!>0).sort((a,b)=>scores.get(b)!-scores.get(a)!||a-b).slice(0,40);
 const candidates=rrf(keyword,vector);
 const fetch=db.prepare('SELECT k.item,k.rev,r.title,k.text,k.pos'+from+' JOIN revisions r USING(project,item,rev) WHERE '+filter+' AND k.id=?');
 const hits:Hit[]=[];
 for(const id of candidates){
  const x=fetch.get(...params,id);if(!x)continue;
  const rank=smart.rank(q,String(x.text),scores.get(id)??0);
  if(!rank||(mode==='literal'&&rank.match!=='exact'))continue;
  const offset=Number(x.pos)+rank.at;
  if(hits.some(h=>h.item===x.item&&h.offset===offset))continue;
  hits.push({item:String(x.item),rev:Number(x.rev),title:String(x.title),offset,excerpt:rank.excerpt,match:rank.match,score:rank.score})
 }
 hits.sort((a,b)=>b.score-a.score);
 return {mode,reason,model:mode==='hybrid'?smart.model:null,scope:before?'prior_chapters':'all',hits:hits.slice(0,8)}
}
export function timeline(db:DatabaseSync,p:string,before?:string,cursor=0){
 const {filter,params}=scope(db,p,before);
 const pages=db.prepare("SELECT i.item,c.rev,r.title,m.summary,m.ending,m.open_threads FROM items i JOIN canon c USING(project,item) JOIN revisions r USING(project,item,rev) LEFT JOIN memories m USING(project,item,rev) WHERE "+filter+" AND i.kind='chapter' ORDER BY i.rowid DESC LIMIT 9 OFFSET ?").all(...params,cursor);
 const facts=db.prepare("SELECT f.subject,n.title AS name,f.predicate,f.evidence FROM facts f JOIN items i ON i.project=f.project AND i.item=f.subject JOIN canon c ON c.project=i.project AND c.item=i.item JOIN revisions n ON n.project=c.project AND n.item=c.item AND n.rev=c.rev WHERE f.project=? AND f.item=? AND f.rev=? AND f.visibility='reader' AND f.certainty='inference' AND f.fact LIKE 'auto:%' AND i.kind='person' AND i.access='shared' AND i.branch='main' AND instr(f.evidence,n.title)>0 ORDER BY f.rowid LIMIT 12");
 const chapters=pages.slice(0,8).map(x=>({
  item:x.item,title:x.title,rev:x.rev,ready:x.summary!==null,
  summary:x.summary,ending:x.ending,threads:JSON.parse(String(x.open_threads??'[]')),
  events:facts.all(p,x.item,x.rev).map(e=>({...e,certainty:'inference'}))
 }));
 return {chapters,next:pages.length>8?cursor+8:null,scope:before?'prior_chapters':'all'}
}
