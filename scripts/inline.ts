import {readFileSync} from 'node:fs';
export function inline(){
 const engine=readFileSync(new URL('../src/intelligence.js',import.meta.url),'utf8').replace('export const smart=','const smart=');
 const demo=readFileSync(new URL('../ui/demo.js',import.meta.url),'utf8');
 return engine+'\n'+demo
}
