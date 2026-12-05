import {cp,rm,readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..');
const output=resolve(root,'dist-mobile');
await rm(output,{recursive:true,force:true});
await cp(resolve(root,'dist-portable'),output,{recursive:true});
// A native install opens the product, while the web build opens the presentation.
let html=await readFile(resolve(output,'index.html'),'utf8');
html=html.replace('<head>','<head><script>if(location.pathname==="/")history.replaceState(null,"","/app");</script>');
await writeFile(resolve(output,'index.html'),html);
await mkdir(resolve(output,'downloads'),{recursive:true});
console.log('Native web assets prepared:',output);
