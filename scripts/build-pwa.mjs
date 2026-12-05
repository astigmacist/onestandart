import {readFile,writeFile,readdir,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,process.argv[2]||'../dist');
const html=await readFile(resolve(root,'index.html'),'utf8');
for(const path of ['app','demo']){await mkdir(resolve(root,path),{recursive:true});await writeFile(resolve(root,path,'index.html'),html);}
const assets=(await readdir(resolve(root,'assets'))).filter(x=>/\.(js|css)$/.test(x)).map(x=>'/assets/'+x);
const fonts=(await readdir(resolve(root,'fonts'))).map(x=>'/fonts/'+x);
const version='one-standart-'+createHash('sha256').update(html+assets.join('\n')).digest('hex').slice(0,20);
const shell=['/','/app','/demo','/manifest.webmanifest','/icon.svg','/icons/icon-192.png','/icons/icon-512.png',...assets,...fonts];
const script=`const CACHE=${JSON.stringify(version)},SHELL=${JSON.stringify(shell)};
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL))));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('one-standart-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{const req=event.request,url=new URL(req.url);if(req.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/downloads/'))return;if(req.mode==='navigate'){event.respondWith(fetch(req).catch(()=>caches.match('/').then(res=>res||Response.error())));return;}event.respondWith(caches.match(req).then(hit=>hit||fetch(req)));});`;
await writeFile(resolve(root,'sw.js'),script);
console.log('PWA shell prepared:',shell.length,'local assets. API and external map tiles are not cached.');
