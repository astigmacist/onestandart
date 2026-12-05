import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../apps/api/src/app.ts';
import {createPortableClient} from '../apps/web/src/mobile/PortableClient.ts';
import {BrowserStore,portableKey} from '../apps/web/src/mobile/BrowserStore.ts';
import type {AppState,Task,Incident,ModuleCase} from '../packages/domain/src/index.ts';
function memory(){const map=new Map<string,string>();return{getItem:(key:string)=>map.get(key)||null,setItem:(key:string,value:string)=>{map.set(key,value)}};}
async function seed(){const app=createApp({dbPath:':memory:',serveStatic:false});const state=(await app.inject('/api/state')).json<AppState>();await app.close();return state;}
test('portable workflow uses shared server handlers, persists cross-module closure and survives reload',async()=>{
 const initial=await seed(),storage=memory(),client=createPortableClient(initial,storage);
 const record=await client.request<{case:ModuleCase}>('/cases','dispatcher','POST',{module:'order',title:'Учебная проверка прохода',description:'Проверка связанного сценария на устройстве без сервера.',assetId:'asset-5'});
 const second=await client.request<{case:ModuleCase}>('/cases','dispatcher','POST',{module:'construction',title:'Учебный ремонт прохода',description:'Осмотр и восстановление прохода на том же объекте.',assetId:'asset-5',incidentId:record.case.incidentId});
 const {task}=await client.request<{task:Task}>('/tasks','dispatcher','POST',{incidentId:record.case.incidentId,title:'Проверить и восстановить проход',service:'roads',assignee:'Учебная бригада'});
 await client.request('/tasks/'+task.id,'crew','PATCH',{status:'in_progress'});
 await client.request('/tasks/'+task.id,'crew','PATCH',{status:'review',completionNote:'Учебная работа выполнена, результат готов к проверке.'});
 await client.request('/tasks/'+task.id,'dispatcher','PATCH',{status:'closed'});
 const reopened=createPortableClient(initial,storage);const state=await reopened.request<AppState>('/state','manager');
 assert.equal(state.tasks.find(t=>t.id===task.id)?.status,'closed');
 assert.equal(state.incidents.find(i=>i.id===record.case.incidentId)?.status,'resolved');
 assert.equal(state.cases.find(c=>c.id===second.case.id)?.status,'resolved');
 await assert.rejects(()=>client.request('/tasks/'+task.id,'resident','PATCH',{status:'in_progress'}),/недоступно/);
 await assert.rejects(()=>client.request('/reports','resident','POST',{title:'bad'}),/Проверьте/);
 const server=createApp({dbPath:':memory:',serveStatic:false});assert.equal((await server.inject('/api/state')).json<AppState>().tasks.some(t=>t.id===task.id),false);await server.close();
});
test('portable plan and simulation preserve independent origins and model-only effects',async()=>{
 const initial=await seed(),client=createPortableClient(initial,memory());
 const before=await client.request<AppState>('/state','dispatcher');
 const {task}=await client.request<{task:Task}>('/plans/plan-demo-heating/run','dispatcher','POST');
 assert.equal(task.incidentId,null);assert.equal(task.planId,'plan-demo-heating');
 await assert.rejects(()=>client.request('/plans/plan-demo-heating/run','dispatcher','POST'),/открытый наряд/);
 const assets=(await client.request<AppState>('/state','dispatcher')).assets;
 await client.request('/simulations','manager','POST',{assetId:'asset-8',scenario:'outage'});
 const after=await client.request<AppState>('/state','manager');
 assert.deepEqual(after.assets,assets);assert.equal(after.incidents.length,before.incidents.length);assert.equal(after.simulations[0].affectedAssetIds.includes('asset-11'),true);
});
test('device storage failure rolls back writes and does not replace valid data silently',async()=>{
 const initial=await seed(),backing=memory();let full=false;
 const storage={getItem:backing.getItem,setItem:(key:string,value:string)=>{if(full)throw new Error('Storage quota exceeded');backing.setItem(key,value);}};
 const store=new BrowserStore(initial,storage),before=store.state();full=true;
 assert.throws(()=>store.transaction(()=>store.event('test','test','dispatcher','test')),/quota/);
 assert.deepEqual(store.state(),before);
 const invalid={getItem:()=>'{bad',setItem:()=>{throw new Error('must not overwrite')}};
 assert.throws(()=>new BrowserStore(initial,invalid),/прочитать/);
});

test('portable lookup rejects inherited object property IDs without mutation',async()=>{
 const initial=await seed(),client=createPortableClient(initial,memory());
 const before=await client.request<AppState>('/state','manager');
 for(const assetId of ['__proto__','constructor','toString']){
  await assert.rejects(()=>client.request('/cases','dispatcher','POST',{module:'order',title:'Учебная карточка',description:'Проверка некорректного идентификатора объекта.',assetId}),/не найден/);
 }
 assert.deepEqual(await client.request<AppState>('/state','manager'),before);
});

test('cleared device storage is not silently resurrected by an already open tab',async()=>{
 const initial=await seed(),backing=memory();let cleared=false;
 const storage={getItem:(key:string)=>cleared?null:backing.getItem(key),setItem:backing.setItem};
 const client=createPortableClient(initial,storage);cleared=true;
 await assert.rejects(()=>client.request('/simulations','manager','POST',{assetId:'asset-8',scenario:'outage'}),/очищены/);
});
