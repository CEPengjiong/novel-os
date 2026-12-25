import "./build.ts";
import {inline} from "./inline.ts";
import {readFileSync,writeFileSync} from 'node:fs';
const page=readFileSync(new URL('../ui/editor.html',import.meta.url),'utf8');
const demo=inline();
if(!page.includes('const preview=null;'))throw Error('Missing driver slot');
const out=page.replace('const preview=null;',()=>demo);
writeFileSync(process.argv[2]||'NOVEL_OS_Workbench_0.6.0.html',out)
