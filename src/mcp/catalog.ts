import {tools} from './tools.ts';
import {writeFileSync} from 'node:fs';
writeFileSync(new URL('../../docs/tools.json',import.meta.url),JSON.stringify(tools,null,2)+'\n')
