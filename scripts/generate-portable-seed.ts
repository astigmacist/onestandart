import {writeFile} from 'node:fs/promises';
import {createApp} from '../apps/api/src/app.ts';
// Always build from a NEW in-memory database; never package the user's saved records.
const app=createApp({dbPath:':memory:',serveStatic:false});
const result=await app.inject('/api/state');
if(result.statusCode!==200)throw new Error('Seed generation failed');
await writeFile(new URL('../apps/web/src/mobile/seed.json',import.meta.url),JSON.stringify(result.json(),null,2));
await app.close();
console.log('Synthetic portable seed generated.');
