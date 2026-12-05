import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp} from './app.ts';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const host=process.env.ONE_STANDART_HOST||'127.0.0.1';
if(!['127.0.0.1','localhost','::1'].includes(host)||process.env.NODE_ENV==='production') {
 console.error('One Standart 0.5 — локальный демо-сервер. Публичный запуск требует настоящей аутентификации и настройки доступа.');
 process.exit(1);
}
const port=Number(process.env.ONE_STANDART_PORT||4311);
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid PORT');
const app=createApp({dbPath:resolve(root,process.env.ONE_STANDART_DB||'data/one-standart.sqlite')});
await app.listen({host,port});
console.log(`One Standart API: http://${host}:${port}`);
for(const signal of ['SIGINT','SIGTERM'] as const) process.once(signal,async()=>{await app.close();process.exit(0);});
