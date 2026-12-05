import {services,type AppState,type Asset,type AuditEvent,type Role} from '../../../../packages/domain/src/index.ts';
import type {Table} from '../../../api/src/store.ts';
import {directorySeed} from '../../../api/src/directory-seed.ts';
import {wasteSeed} from '../../../api/src/waste-seed.ts';
// Keep the original key: upgrading the schema must not create a second empty demo.
export const portableKey='one-standart-portable-v2';
export interface StoragePort {getItem(key:string):string|null;setItem(key:string,value:string):void}
type Entry={id:string};
type Rows=Record<Table,Record<string,Entry>>;
const baseTables:Table[]=['reports','incidents','tasks','assets','events','cases','dependencies','observations','simulations','plans'];
const directoryTables:Table[]=['organizations','departments','positions','staff'];
const wasteTables:Table[]=['wastePoints','wasteVehicles','wasteCollections','vehicleLocations'];
const financeTables:Table[]=['budgets','expenses'];
const tables=[...baseTables,...directoryTables,...wasteTables,...financeTables];
function safeRows(rows:Rows):Rows{return Object.fromEntries(tables.map(table=>[table,Object.assign(Object.create(null),rows[table])])) as Rows;}
function validTable(value:unknown):value is Record<string,Entry>{return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,row])=>!!row&&typeof row==='object'&&!Array.isArray(row)&&(row as Entry).id===key);}
/** Independent on-device data. Migrations append missing tables without replacing working records. */
export class BrowserStore {
 private rows:Rows;
 private inTransaction=false;
 private directory:Pick<AppState,'organizations'|'departments'|'positions'|'staff'>;
 constructor(seed:AppState,private storage:StoragePort) {
  const fallback=directorySeed();
  this.directory=Object.fromEntries(directoryTables.map(table=>[table,seed[table]??fallback[table as keyof typeof fallback]])) as typeof fallback;
  const saved=storage.getItem(portableKey);
  if(saved){
   let decoded:{rows:Rows;migrate:boolean};
   try{decoded=this.decode(saved);}catch{throw new Error('Не удалось прочитать данные устройства. Экспортируйте или очистите данные One Standart в настройках браузера.');}
   this.rows=decoded.rows;
   // StoragePort.setItem is atomic. If quota is exhausted, leave the v2 string intact and fail initialization.
   if(decoded.migrate)this.persist();
  } else {
   const waste=wasteSeed(seed.assets);
   this.rows=safeRows(Object.fromEntries(tables.map(name=>[name,this.toRows((seed[name]??this.directory[name as keyof typeof this.directory]??waste[name as keyof typeof waste]??[]) as Entry[])])) as Rows);
   this.persist();
  }
 }
 private toRows(entries:Entry[]){return Object.fromEntries(entries.slice().reverse().map(item=>[item.id,structuredClone(item)]));}
 private decode(saved:string):{rows:Rows;migrate:boolean}{
  const parsed=JSON.parse(saved);
  if(![2,3,4,5].includes(parsed.version)||!parsed.rows||!baseTables.every(name=>validTable(parsed.rows[name])))throw new Error('Неверный формат локальных данных.');
  for(const table of directoryTables){
   if(parsed.rows[table]===undefined&&parsed.version===2)parsed.rows[table]=this.toRows(this.directory[table as keyof typeof this.directory]);
   if(!validTable(parsed.rows[table]))throw new Error('Неверный формат справочника.');
  }
  const waste=wasteSeed(Object.values(parsed.rows.assets) as Asset[]);
  for(const table of wasteTables){
   if(parsed.rows[table]===undefined&&parsed.version<4)parsed.rows[table]=this.toRows(waste[table as keyof typeof waste]);
   if(!validTable(parsed.rows[table]))throw new Error('Неверный формат журнала вывоза.');
  }
  for(const table of financeTables){
   if(parsed.rows[table]===undefined&&parsed.version<5)parsed.rows[table]={};
   if(!validTable(parsed.rows[table]))throw new Error('Неверный формат финансовых записей.');
  }
  return{rows:safeRows(parsed.rows),migrate:parsed.version<5};
 }
 reload(){
  const saved=this.storage.getItem(portableKey);if(!saved)throw new Error('Данные устройства были очищены. Перезагрузите приложение, чтобы начать новое демо.');
  const previous=this.rows,decoded=this.decode(saved);
  try{this.rows=decoded.rows;if(decoded.migrate)this.persist();}catch(error){this.rows=previous;throw error;}
 }
 all<T>(table:Table):T[]{return structuredClone(Object.values(this.rows[table]).reverse()) as T[];}
 get<T>(table:Table,id:string):T|undefined {if(!Object.hasOwn(this.rows[table],id))return undefined;const item=this.rows[table][id];return item?structuredClone(item) as T:undefined;}
 put<T extends Entry>(table:Table,item:T):T{Object.defineProperty(this.rows[table],item.id,{value:structuredClone(item),writable:true,enumerable:true,configurable:true});return item;}
 remove(table:Table,id:string){delete this.rows[table][id];}
 transaction<T>(action:()=>T):T {
  if(this.inTransaction)throw new Error('Вложенная транзакция не поддерживается.');
  const previous=structuredClone(this.rows);this.inTransaction=true;
  try{const result=action();this.persist();return result;}catch(error){this.rows=safeRows(previous);throw error;}finally{this.inTransaction=false;}
 }
 event(entityId:string,action:string,actor:Role,details:string,identity?:Pick<AuditEvent,'actorId'|'actorName'>):AuditEvent{return this.put('events',{id:crypto.randomUUID(),entityId,action,actor,details,...identity,createdAt:new Date().toISOString()});}
 state():AppState{return {mode:'demo',services,...Object.fromEntries(tables.map(name=>[name,this.all(name)]))} as AppState;}
 private persist(){this.storage.setItem(portableKey,JSON.stringify({version:5,rows:this.rows}));}
}
