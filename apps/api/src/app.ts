import Fastify, {type FastifyRequest, type FastifyError} from 'fastify';
import fastifyStatic from '@fastify/static';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {services,type Role,type Report,type Incident,type Task,type Asset,type TaskStatus,type Priority,type ServiceId} from '../../../packages/domain/src/index.ts';
import {Store} from './store.ts';
import {seed} from './seed.ts';
import {seedEcosystem,registerEcosystemRoutes} from './ecosystem.ts';
import {registerCoreRoutes} from './core.ts';
import {seedDirectory,registerDirectoryRoutes} from './directory.ts';
import {actor} from './access.ts';
import {seedWaste,registerWasteRoutes} from './waste.ts';
import {registerFinanceRoutes} from './finance.ts';

const root=fileURLToPath(new URL('../../../',import.meta.url));
function fail(statusCode:number,message:string):never {throw Object.assign(new Error(message),{statusCode});}
export interface AppOptions {dbPath?:string;seed?:boolean;serveStatic?:boolean}
export function createApp(options:AppOptions={}) {
 const app=Fastify({logger:false,bodyLimit:16384,ajv:{customOptions:{coerceTypes:false,removeAdditional:false}}});
 const store=new Store(options.dbPath||resolve(root,'data/one-standart.sqlite'));
 if(options.seed!==false){seed(store);seedEcosystem(store);seedDirectory(store);seedWaste(store);}
 app.addHook('onClose',async()=>store.close());
 app.addHook('onRequest',async(request,reply)=>{
  reply.header('Cache-Control','no-store');
  reply.header('X-Content-Type-Options','nosniff');
  actor(request,store);
 });
 app.setErrorHandler((caught,request,reply)=>{
  const error=caught as FastifyError;
  const status=typeof error.statusCode==='number'?error.statusCode:500;
  const message=error.validation?'Проверьте обязательные поля, координаты и допустимые значения.':status>=500?'Внутренняя ошибка. Изменение не сохранено.':error.message;
  reply.status(status).send({error:status>=500?'server_error':'request_error',message});
 });
 registerCoreRoutes(app,store);
 registerEcosystemRoutes(app,store);
 registerDirectoryRoutes(app,store);
 registerWasteRoutes(app,store);
 registerFinanceRoutes(app,store);
 const dist=resolve(root,'dist');
 if(options.serveStatic!==false&&existsSync(resolve(dist,'index.html'))) {
  app.register(fastifyStatic,{root:dist,prefix:'/',wildcard:false});
  app.setNotFoundHandler((request,reply)=>{
   if((request.url==='/api'||request.url.startsWith('/api/'))||request.method!=='GET'||request.url.split('?')[0].includes('.'))return reply.status(404).send({message:'Не найдено.'});
   return reply.sendFile('index.html');
  });
 } else app.setNotFoundHandler((request,reply)=>reply.status(404).send({message:'Не найдено.'}));
 return app;
}
