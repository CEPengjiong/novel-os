import {serve} from './server.ts';
import {open} from '../storage/store.ts';
const project=process.env.NOVEL_PROJECT;
if(!project)throw Error('请先指定测试作品 NOVEL_PROJECT');
const db=open(),write=process.env.NOVEL_DEMO_WRITE==='1';
try{await serve(db,project,write)}finally{db.close()}
