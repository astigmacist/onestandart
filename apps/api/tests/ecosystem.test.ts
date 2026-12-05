import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/app.ts';
import type {AppState,Task} from '../../../packages/domain/src/index.ts';

const dispatcher={'x-demo-role':'dispatcher'},crew={'x-demo-role':'crew'},manager={'x-demo-role':'manager'};
const state=async(app:ReturnType<typeof createApp>)=>(await app.inject('/api/state')).json<AppState>();
async function advance(app:ReturnType<typeof createApp>,taskId:string,status:string,headers=crew){
 const response=await app.inject({method:'PATCH',url:`/api/tasks/${taskId}`,headers,payload:{status,completionNote:'Учебная проверка: работа выполнена и результат осмотрен.'}});
 assert.equal(response.statusCode,200,response.body);return response.json().task as Task;
}
async function closeTask(app:ReturnType<typeof createApp>,taskId:string){await advance(app,taskId,'in_progress');await advance(app,taskId,'review');return advance(app,taskId,'closed',dispatcher);}

test('three modules share incidents, verify all tasks, reopen together and persist across restart',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'one-ecosystem-')),dbPath=join(dir,'state.sqlite');
 let app=createApp({dbPath,serveStatic:false});
 try{
  const before=await state(app);assert.equal(before.cases.length,3);assert.equal(before.plans.length,1);
  const linked=before.cases.filter(item=>item.incidentId==='incident-8');assert.equal(linked.length,2);
  const created=await app.inject({method:'POST',url:'/api/cases',headers:dispatcher,payload:{module:'construction',title:'Восстановить покрытие перехода',description:'Учебная связанная работа после очистки водоотведения.',assetId:'asset-8',incidentId:'incident-8'}});
  assert.equal(created.statusCode,201,created.body);assert.equal(created.json().case.incidentId,'incident-8');
  assert.equal((await state(app)).incidents.length,before.incidents.length,'linking module must not duplicate incident');
  const premature=await app.inject({method:'PATCH',url:`/api/cases/${created.json().case.id}`,headers:dispatcher,payload:{status:'resolved',note:'Попытка завершения до проверки заданий.'}});assert.equal(premature.statusCode,409);
  const tasks:Task[]=[];
  for(const service of ['drainage','roads']){
   const response=await app.inject({method:'POST',url:'/api/tasks',headers:dispatcher,payload:{incidentId:'incident-8',title:'Выполнить связанную учебную работу',service,assignee:'Учебная бригада'}});assert.equal(response.statusCode,201);tasks.push(response.json().task);
  }
  await closeTask(app,tasks[0].id);assert.equal((await state(app)).cases.filter(item=>item.incidentId==='incident-8'&&item.status==='resolved').length,0);
  await closeTask(app,tasks[1].id);
  let after=await state(app);assert.equal(after.cases.filter(item=>item.incidentId==='incident-8'&&item.status==='resolved').length,3);
  assert.equal(after.assets.find(item=>item.id==='asset-8')?.status,'normal');
  const future=await app.inject({method:'POST',url:'/api/cases',headers:dispatcher,payload:{module:'order',title:'Новая проверка безопасного места',description:'Учебная проверка после завершения общего инцидента.',assetId:'asset-8',incidentId:'incident-8'}});assert.equal(future.statusCode,409);
  await advance(app,tasks[0].id,'in_progress',dispatcher);after=await state(app);
  assert.equal(after.cases.filter(item=>item.incidentId==='incident-8'&&item.status==='active').length,3);assert.equal(after.assets.find(item=>item.id==='asset-8')?.status,'attention');
  await app.close();app=createApp({dbPath,serveStatic:false});
  const reloaded=await state(app);assert.equal(reloaded.cases.length,4);assert.equal(reloaded.dependencies.length,3);assert.equal(reloaded.plans.length,1);assert.equal(reloaded.tasks.find(item=>item.id===tasks[0].id)?.status,'in_progress');
 }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});

test('case creation validates roles and object identity, creates one shared incident atomically',async t=>{
 const app=createApp({dbPath:':memory:',serveStatic:false});t.after(()=>app.close());
 const base={module:'construction',title:'Осмотр учебного объекта',description:'Нужно проверить состояние учебного объекта и оформить работу.',assetId:'asset-9',priority:'high'};
 const before=await state(app);
 for(const [headers,payload,code] of [[manager,base,403],[dispatcher,{...base,assetId:'missing'},404],[dispatcher,{...base,title:'     '},400],[dispatcher,{...base,incidentId:'incident-8'},409],[dispatcher,{...base,priority:'urgent'},400]] as const){
  const r=await app.inject({method:'POST',url:'/api/cases',headers,payload});assert.equal(r.statusCode,code,r.body);
 }
 const invalid=await state(app);assert.equal(invalid.cases.length,before.cases.length);assert.equal(invalid.incidents.length,before.incidents.length);assert.equal(invalid.events.length,before.events.length);
 const created=await app.inject({method:'POST',url:'/api/cases',headers:dispatcher,payload:base});assert.equal(created.statusCode,201,created.body);
 const record=created.json().case,after=await state(app),incident=after.incidents.find(item=>item.id===record.incidentId)!;
 assert.equal(incident.assetId,'asset-9');assert.equal(incident.priority,'high');assert.equal(incident.service,'heating');assert.equal(after.reports.length,before.reports.length,'inspection does not fabricate a resident report');
 assert.equal((await app.inject({method:'POST',url:'/api/cases',headers:dispatcher,payload:{...base,incidentId:record.incidentId}})).statusCode,409);
 const active=await app.inject({method:'PATCH',url:`/api/cases/${record.id}`,headers:dispatcher,payload:{status:'active',note:'Факты осмотра проверены учебным диспетчером.'}});assert.equal(active.statusCode,200);assert.equal(active.json().case.status,'active');
});

test('asset observations preserve sources and graph simulations never mutate live asset states or work',async t=>{
 const app=createApp({dbPath:':memory:',serveStatic:false});t.after(()=>app.close());
 const observed=await app.inject({method:'POST',url:'/api/assets/asset-9/observations',headers:dispatcher,payload:{status:'maintenance',note:'Учебный плановый осмотр обнаружил необходимость обслуживания.',source:'Учебный обход бригады'}});
 assert.equal(observed.statusCode,201,observed.body);assert.equal(observed.json().asset.status,'maintenance');assert.equal(observed.json().observation.source,'Учебный обход бригады');
 const conflict=await app.inject({method:'POST',url:'/api/assets/asset-8/observations',headers:dispatcher,payload:{status:'normal',note:'Неподтверждённое наблюдение не отменяет открытый инцидент.',source:'Учебный осмотр'}});
 assert.equal(conflict.statusCode,201);assert.equal(conflict.json().observation.status,'normal');assert.equal(conflict.json().asset.status,'attention');
 const before=await state(app);
 const simulation=await app.inject({method:'POST',url:'/api/simulations',headers:manager,payload:{assetId:'asset-8',scenario:'outage'}});assert.equal(simulation.statusCode,201,simulation.body);
 assert.deepEqual(simulation.json().simulation.affectedAssetIds,['asset-4','asset-11']);assert.equal(simulation.json().simulation.assumptions.length,3);
 const after=await state(app);assert.deepEqual(after.assets,before.assets);assert.deepEqual(after.tasks,before.tasks);assert.deepEqual(after.incidents,before.incidents);assert.equal(after.simulations.length,1);
 const common={relation:'access',note:'Учебная зависимость доступности.'};
 for(const [fields,status] of [[{fromAssetId:'asset-11',toAssetId:'asset-8'},409],[{fromAssetId:'asset-8',toAssetId:'asset-8'},400],[{fromAssetId:'missing',toAssetId:'asset-8'},404],[{fromAssetId:'asset-8',toAssetId:'asset-4'},409]] as const){
  const r=await app.inject({method:'POST',url:'/api/dependencies',headers:dispatcher,payload:{...common,...fields}});assert.equal(r.statusCode,status,r.body);
 }
 assert.equal((await state(app)).dependencies.length,before.dependencies.length);
 const created=await app.inject({method:'POST',url:'/api/dependencies',headers:dispatcher,payload:{...common,fromAssetId:'asset-11',toAssetId:'asset-12'}});assert.equal(created.statusCode,201);
 const removal=await app.inject({method:'DELETE',url:`/api/dependencies/${created.json().dependency.id}`,headers:dispatcher});assert.equal(removal.statusCode,200);assert.equal((await state(app)).dependencies.length,3);
});

test('maintenance is independent of incidents, duplicate-safe, paused safely and reschedules once after verification',async t=>{
 const app=createApp({dbPath:':memory:',serveStatic:false});t.after(()=>app.close());
 const before=await state(app),plan=before.plans[0];
 const [first,duplicate]=await Promise.all([app.inject({method:'POST',url:`/api/plans/${plan.id}/run`,headers:dispatcher}),app.inject({method:'POST',url:`/api/plans/${plan.id}/run`,headers:dispatcher})]);
 assert.deepEqual([first.statusCode,duplicate.statusCode].sort(),[201,409]);
 const task=(first.statusCode===201?first:duplicate).json().task as Task;
 assert.equal(task.incidentId,null);assert.equal(task.planId,plan.id);assert.equal(task.assetId,plan.assetId);
 let current=await state(app);assert.equal(current.incidents.length,before.incidents.length);assert.equal(current.reports.length,before.reports.length);assert.equal(current.assets.find(item=>item.id===plan.assetId)?.status,'maintenance');
 await app.inject({method:'PATCH',url:`/api/plans/${plan.id}`,headers:dispatcher,payload:{status:'paused'}});
 assert.equal((await app.inject({method:'POST',url:`/api/plans/${plan.id}/run`,headers:dispatcher})).statusCode,409);
 await advance(app,task.id,'in_progress');await advance(app,task.id,'review');
 assert.equal((await state(app)).plans[0].dueAt,plan.dueAt,'crew report must not advance schedule');
 const accepted=await advance(app,task.id,'closed',dispatcher);assert.ok(accepted.scheduleAdvancedAt);
 current=await state(app);const next=current.plans[0].dueAt;assert.ok(Date.parse(next)>Date.now());assert.equal(current.plans[0].status,'paused');assert.equal(current.assets.find(item=>item.id===plan.assetId)?.status,'normal');
 await advance(app,task.id,'in_progress',dispatcher);await advance(app,task.id,'review');await advance(app,task.id,'closed',dispatcher);
 assert.equal((await state(app)).plans[0].dueAt,next,'rechecking same work must not advance schedule twice');
 await app.inject({method:'PATCH',url:`/api/plans/${plan.id}`,headers:dispatcher,payload:{status:'active'}});
 assert.equal((await app.inject({method:'POST',url:`/api/plans/${plan.id}/run`,headers:dispatcher})).statusCode,409,'next occurrence cannot start early');
});

test('new schedules validate dates, intervals and roles without partial writes',async t=>{
 const app=createApp({dbPath:':memory:',serveStatic:false});t.after(()=>app.close());
 const base={title:'Проверка учебного светофора',assetId:'asset-12',service:'traffic',assignee:'Учебная бригада',dueAt:new Date(Date.now()-60000).toISOString(),intervalDays:3};
 for(const [headers,payload,status] of [[manager,base,403],[dispatcher,{...base,dueAt:'not-a-date'},400],[dispatcher,{...base,intervalDays:0},400],[dispatcher,{...base,assetId:'missing'},404],[dispatcher,{...base,assignee:'    '},400]] as const){
  const r=await app.inject({method:'POST',url:'/api/plans',headers,payload});assert.equal(r.statusCode,status,r.body);
 }
 assert.equal((await state(app)).plans.length,1);
 const created=await app.inject({method:'POST',url:'/api/plans',headers:dispatcher,payload:base});assert.equal(created.statusCode,201,created.body);assert.equal(created.json().plan.lastTaskId,null);
 const run=await app.inject({method:'POST',url:`/api/plans/${created.json().plan.id}/run`,headers:dispatcher});assert.equal(run.statusCode,201,run.body);assert.equal((await state(app)).plans.find(item=>item.id===created.json().plan.id)?.lastTaskId,run.json().task.id);
});
