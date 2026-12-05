import Ajv,{type ValidateFunction} from 'ajv';
import addFormats from 'ajv-formats';
import type {FastifyInstance} from 'fastify';
import type {Store} from '../../../api/src/store.ts';
import {registerCoreRoutes} from '../../../api/src/core.ts';
import {registerEcosystemRoutes} from '../../../api/src/ecosystem.ts';
import {registerDirectoryRoutes} from '../../../api/src/directory.ts';
import {registerWasteRoutes} from '../../../api/src/waste.ts';
import {registerFinanceRoutes} from '../../../api/src/finance.ts';
import {actor} from '../../../api/src/access.ts';
import type {AppState,Role} from '../../../../packages/domain/src/index.ts';
import {BrowserStore,type StoragePort} from './BrowserStore.ts';

type Handler=(request:{body:unknown;params:Record<string,string>;headers:Record<string,string>},reply:{status(code:number):unknown})=>unknown;
type Route={method:string;parts:string[];handler:Handler;body?:ValidateFunction;params?:ValidateFunction};
const fail=(statusCode:number,message:string):never=>{throw Object.assign(new Error(message),{statusCode});};
/** Both transports register the same handlers and JSON schemas. Only storage changes. */
export function createPortableClient(seed:AppState,storage:StoragePort){
 const store=new BrowserStore(seed,storage),routes:Route[]=[];
 const ajv=new Ajv({strict:false,coerceTypes:false,removeAdditional:false});addFormats(ajv);
 const register=(method:string)=>(path:string,options:unknown,callback?:Handler)=>{
  const schema=(options as {schema?:{body?:object;params?:object}})?.schema;
  routes.push({method,parts:path.split('/').filter(Boolean),handler:(callback||options) as Handler,body:schema?.body?ajv.compile(schema.body):undefined,params:schema?.params?ajv.compile(schema.params):undefined});
 };
 const facade={get:register('GET'),post:register('POST'),patch:register('PATCH'),delete:register('DELETE')};
 registerCoreRoutes(facade as unknown as FastifyInstance,store as unknown as Store);
 registerEcosystemRoutes(facade as unknown as FastifyInstance,store as unknown as Store);
 registerDirectoryRoutes(facade as unknown as FastifyInstance,store as unknown as Store);
 registerWasteRoutes(facade as unknown as FastifyInstance,store as unknown as Store);
 registerFinanceRoutes(facade as unknown as FastifyInstance,store as unknown as Store);
 return {
  async request<T>(path:string,role:Role,method='GET',body?:unknown,staffId?:string):Promise<T>{
   store.reload();
   const headers:Record<string,string>={'x-demo-role':role,...(staffId!==undefined?{'x-demo-staff-id':staffId}:{})};
   actor({headers},store as unknown as Store);
   // Mimic the HTTP JSON boundary, including removal of undefined optional fields.
   const payload=body===undefined?undefined:JSON.parse(JSON.stringify(body));
   if(payload!==undefined&&new TextEncoder().encode(JSON.stringify(payload)).length>16384)fail(413,'Слишком большой запрос.');
   const parts=('/api'+path.split('?')[0]).split('/').filter(Boolean);
   const route=routes.find(item=>item.method===method&&item.parts.length===parts.length&&item.parts.every((piece,index)=>piece.startsWith(':')||piece===parts[index]));
   if(!route)return fail(404,'Не найдено.');
   const params=Object.fromEntries(route.parts.flatMap((piece,index)=>piece.startsWith(':')?[[piece.slice(1),parts[index]]]:[]));
   if((route.body&&!route.body(payload))||(route.params&&!route.params(params)))fail(400,'Проверьте обязательные поля, координаты и допустимые значения.');
   const reply={status(_code:number){return reply;}};
   const result=await route.handler({body:payload,params,headers},reply);
   return structuredClone(result) as T;
  }
 };
}
