import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../apps/api/src/app.ts';
import {createPortableClient} from '../apps/web/src/mobile/PortableClient.ts';
import {BrowserStore,portableKey} from '../apps/web/src/mobile/BrowserStore.ts';
import type {AppState,Task} from '../packages/domain/src/index.ts';
async function seed(){const app=createApp({dbPath:':memory:',serveStatic:false});const state=(await app.inject('/api/state')).json<AppState>();await app.close();return state;}
const base=['reports','incidents','tasks','assets','events','cases','dependencies','observations','simulations','plans'] as const;
function v2(state:AppState){return JSON.stringify({version:2,rows:Object.fromEntries(base.map(table=>[table,Object.fromEntries(state[table].slice().reverse().map(row=>[row.id,row]))]))});}
test('portable v2 upgrades in place once, preserves all working records and survives a second client',async()=>{
 const initial=await seed();let saved=v2(initial);const storage={getItem:()=>saved,setItem:(_key:string,value:string)=>{saved=value}};
 const first=createPortableClient(initial,storage),upgraded=await first.request<AppState>('/state','resident');assert.equal(JSON.parse(saved).version,3);
 for(const table of base)assert.deepEqual(upgraded[table],initial[table]);assert.equal(upgraded.staff.length,15);
 const created=await first.request<{organization:{id:string}}>('/organizations','admin','POST',{name:'Учебная организация устройства'},'staff-demo-admin');
 const second=createPortableClient(initial,storage),again=await second.request<AppState>('/state','manager');
 assert.equal(again.organizations.some(o=>o.id===created.organization.id),true);assert.equal(again.staff.length,15);
 assert.equal(again.events.find(e=>e.entityId===created.organization.id)?.actorId,'staff-demo-admin');
});
test('portable migration quota and invalid directory failures never replace the old saved data',async()=>{
 const initial=await seed(),original=v2(initial);let saved=original;
 assert.throws(()=>new BrowserStore(initial,{getItem:()=>saved,setItem:()=>{throw new Error('quota')}}),/quota/);assert.equal(saved,original);
 const invalid=JSON.parse(original);invalid.rows.staff=[];saved=JSON.stringify(invalid);const invalidSaved=saved;
 assert.throws(()=>new BrowserStore(initial,{getItem:()=>saved,setItem:(_key,value)=>{saved=value}}),/прочитать/);assert.equal(saved,invalidSaved);
});
test('portable profile and assignment checks match HTTP permissions and persist changes',async()=>{
 const initial=await seed();let saved:string|null=null;const client=createPortableClient(initial,{getItem:()=>saved,setItem:(_key,value)=>{saved=value}});
 await assert.rejects(()=>client.request('/positions','manager','POST',{name:'Инспектор'},'staff-demo-manager'),/недоступно/);
 await assert.rejects(()=>client.request('/state','manager','GET',undefined,'staff-demo-dispatcher'),/Роль профиля/);
 await assert.rejects(()=>client.request('/staff/staff-demo-admin','admin','PATCH',{status:'inactive'},'staff-demo-admin'),/администратор/);
 const {task}=await client.request<{task:Task}>('/tasks','dispatcher','POST',{incidentId:'incident-1',title:'Учебное задание на вывоз',service:'waste',assigneeId:'staff-demo-waste'},'staff-demo-dispatcher');
 await assert.rejects(()=>client.request('/tasks/'+task.id,'crew','PATCH',{status:'in_progress'},'staff-demo-cleaning'),/другому/);
 await client.request('/tasks/'+task.id,'crew','PATCH',{status:'in_progress'},'staff-demo-waste');
 const state=await client.request<AppState>('/state','resident');assert.equal(state.tasks.find(t=>t.id===task.id)?.status,'in_progress');
 await assert.rejects(()=>client.request('/departments/department-demo-waste','admin','PATCH',{serviceIds:[]},'staff-demo-admin'),/открытого задания/);
 await client.request('/staff/staff-demo-transport','admin','PATCH',{status:'inactive'},'staff-demo-admin');
 await assert.rejects(()=>client.request('/state','crew','GET',undefined,'staff-demo-transport'),/недоступен/);
 const snapshot=saved;const missingStaff=JSON.parse(saved!);delete missingStaff.rows.staff;saved=JSON.stringify(missingStaff);
 await assert.rejects(()=>client.request('/state','resident'),/справочника/);assert.notEqual(saved,snapshot);
});
