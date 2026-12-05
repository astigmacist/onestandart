import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({root:fileURLToPath(new URL('.',import.meta.url)),server:{host:'127.0.0.1',port:4310,strictPort:true,proxy:{'/api':'http://127.0.0.1:4311'}},build:{outDir:'../../dist',emptyOutDir:true}});
