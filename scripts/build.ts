import {readFileSync,writeFileSync} from 'node:fs';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const engine=read('src/story.js').replace('export const storyEngine','const storyEngine');
const page=read('ui/template.html').replace('/*RECOVERY*/',()=>read('ui/recovery.js')).replace('/*STORY_ENGINE*/',()=>engine).replace('/*STORY_UI*/',()=>read('ui/studio.js'));
writeFileSync(new URL('../ui/editor.html',import.meta.url),page)
