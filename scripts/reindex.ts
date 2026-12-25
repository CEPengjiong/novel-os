import {homedir} from 'node:os';
import {join} from 'node:path';
import {open,tx} from '../src/storage/store.ts';
import {snapshot} from '../src/storage/backup.ts';
import {rebuild} from '../src/storage/derive.ts';
process.env.NOVEL_HOME=join(process.env.LOCALAPPDATA||homedir(),'NovelOS-Lab-06');
const db=open();
try{
 const row=db.prepare("SELECT project FROM projects WHERE name='写作台测试' AND archived=0 ORDER BY rowid LIMIT 1").get();
 if(!row)console.log('尚未创建本地测试作品。');
 else{
  snapshot(db);
  console.log('当前正式资料重建完成，共',tx(db,()=>rebuild(db,String(row.project))),'项。请刷新工作台。')
 }
}finally{db.close()}
