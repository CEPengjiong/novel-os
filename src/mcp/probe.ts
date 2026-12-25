// 只读联调。忽略本机作品目录、项目 ID、写开关。所有测试数据随进程退出消失。
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {createProject,decide,save} from '../storage/store.ts';
import {serve} from './server.ts';
const db=new DatabaseSync(':memory:');
try{
 db.exec('PRAGMA foreign_keys=ON;');
 db.exec(readFileSync(new URL('../../db/001.sql',import.meta.url),'utf8'));
 db.exec(readFileSync(new URL('../../db/002.sql',import.meta.url),'utf8'));
 db.exec(readFileSync(new URL('../../db/003.sql',import.meta.url),'utf8'));
 const project=createProject(db,'NOVEL OS 只读联调');
 const row=save(db,project,{kind:'chapter',title:'连接检查',body:'只读样本。检索校验词为银色纸签。此进程不读取作品库。',request:randomUUID(),expected:0},'shared');
 decide(db,project,row.item,1,'approve','自动构造的固定测试记录');
 save(db,project,{kind:'chapter',title:'只读测试章',body:'用于核验前文检索。只有上一章获得批准。',request:randomUUID(),expected:0},'shared');
 await serve(db,project,false,false)
}finally{db.close()}
