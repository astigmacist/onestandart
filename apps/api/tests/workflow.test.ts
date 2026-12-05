import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/app.ts';
import {triage} from '../src/triage.ts';
import type {Incident} from '../../../packages/domain/src/index.ts';
const base={title:'Не работает фонарь',description:'На учебном объекте не работает уличный фонарь.',address:'Учебный объект, Кызылорда',lat:44.85,lng:65.50,service:'lighting'};
const dispatcher={'x-demo-role':'dispatcher'},crew={'x-demo-role':'crew'};

test('persistent, multi-service workflow requires dispatcher verification and supports reopening',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'one-standart-test-')),dbPath=join(dir,'state.sqlite');
 let app=createApp({dbPath,seed:false,serveStatic:false});
 try {
  const submitted=await app.inject({method:'POST',url:'/api/reports',payload:base});
  assert.equal(submitted.statusCode,201);
  const report=submitted.json().report;assert.equal(report.analysis.provider,'rules');
  const denied=await app.inject({method:'POST',url:'/api/incidents',payload:{reportId:report.id}});assert.equal(denied.statusCode,403);
  const accepted=await app.inject({method:'POST',url:'/api/incidents',headers:dispatcher,payload:{reportId:report.id}});assert.equal(accepted.statusCode,201);
  const incident=accepted.json().incident;
  assert.equal((await app.inject({method:'POST',url:'/api/incidents',headers:dispatcher,payload:{reportId:report.id}})).statusCode,409);
  const tasks=[];
  for(const service of ['lighting','roads']){
   const r=await app.inject({method:'POST',url:'/api/tasks',headers:dispatcher,payload:{incidentId:incident.id,title:'Проверить учебный объект',service,assignee:'Учебная бригада'}});
   assert.equal(r.statusCode,201);tasks.push(r.json().task);
  }
  for(const [i,task] of tasks.entries()){
   const url=`/api/tasks/${task.id}`;
   assert.equal((await app.inject({method:'PATCH',url,headers:crew,payload:{status:'closed'}})).statusCode,409);
   assert.equal((await app.inject({method:'PATCH',url,headers:crew,payload:{status:'in_progress'}})).statusCode,200);
   assert.equal((await app.inject({method:'PATCH',url,headers:crew,payload:{status:'review',completionNote:'   '}})).statusCode,400);
   assert.equal((await app.inject({method:'PATCH',url,headers:crew,payload:{status:'review',completionNote:'Учебные работы выполнены и проверены бригадой.'}})).statusCode,200);
   let state=(await app.inject('/api/state')).json();assert.equal(state.incidents[0].status,'open','crew cannot resolve the incident');
   assert.equal((await app.inject({method:'PATCH',url,headers:dispatcher,payload:{status:'closed'}})).statusCode,200);
   state=(await app.inject('/api/state')).json();assert.equal(state.incidents[0].status,i===0?'open':'resolved','all child tasks must be verified');
  }
  await app.close();
  app=createApp({dbPath,seed:false,serveStatic:false});
  const saved=(await app.inject('/api/state')).json();assert.equal(saved.reports.length,1);assert.equal(saved.tasks.length,2);assert.equal(saved.incidents[0].status,'resolved');
  assert.equal(saved.events.filter((e:any)=>e.action==='incident.created').length,1);
  const url=`/api/tasks/${tasks[0].id}`;
  assert.equal((await app.inject({method:'PATCH',url,headers:dispatcher,payload:{status:'in_progress'}})).statusCode,400);
  assert.equal((await app.inject({method:'PATCH',url,headers:dispatcher,payload:{status:'in_progress',completionNote:'Повторное обращение: результат требует проверки.'}})).statusCode,200);
  assert.equal((await app.inject('/api/state')).json().incidents[0].status,'open');
 }finally{await app.close();rmSync(dir,{recursive:true,force:true});}
});

test('invalid payloads, unauthorized roles, unknown routes and failed writes do not alter state',async t=>{
 const app=createApp({dbPath:':memory:',seed:false,serveStatic:false});t.after(()=>app.close());
 for(const payload of [{...base,lat:55.7},{...base,lng:'65.5'},{...base,title:'   '},{...base,service:'police'},{...base,extra:'ignored?'}]){
  const r=await app.inject({method:'POST',url:'/api/reports',payload});assert.equal(r.statusCode,400,JSON.stringify(payload));
 }
 assert.equal((await app.inject({method:'POST',url:'/api/reports',headers:{'x-demo-role':'manager'},payload:base})).statusCode,403);
 assert.equal((await app.inject({url:'/api/state',headers:{'x-demo-role':'unknown'}})).statusCode,400);
 assert.equal((await app.inject('/api/missing')).statusCode,404);
 assert.equal((await app.inject('/api/state')).json().reports.length,0);
 const created=await app.inject({method:'POST',url:'/api/reports',payload:base});const report=created.json().report;
 assert.equal((await app.inject({method:'POST',url:'/api/incidents',headers:dispatcher,payload:{reportId:report.id,assetId:'missing-asset'}})).statusCode,404);
 const state=(await app.inject('/api/state')).json();assert.equal(state.reports[0].status,'new');assert.equal(state.incidents.length,0);
});

test('rule triage matches bilingual categories and excludes distant, different, old and closed incidents',()=>{
 const now=Date.now();
 const incident:Incident={id:'match',...base,service:'lighting',status:'open',priority:'normal',assetId:null,createdAt:new Date(now-3600000).toISOString(),updatedAt:new Date(now).toISOString()};
 const variants:Incident[]=[incident,{...incident,id:'far',lat:44.88},{...incident,id:'different',service:'water'},{...incident,id:'old',createdAt:new Date(now-80*3600000).toISOString()},{...incident,id:'closed',status:'resolved'}];
 const result=triage({...base,title:'Шамдар жанбай тұр',description:'Осы жерде кешке көше жарығы жоқ.',service:undefined},variants,now);
 assert.equal(result.service,'lighting');assert.equal(result.provider,'rules');assert.deepEqual(result.duplicates.map(d=>d.incidentId),['match']);
 assert.match(result.reason,/Демо-анализ/);
});

test('seed initializes once, contains all service families and asset state follows verified closure',async t=>{
 const app=createApp({dbPath:':memory:',serveStatic:false});t.after(()=>app.close());
 const state=(await app.inject('/api/state')).json();assert.equal(state.services.length,12);assert.equal(state.assets.length,12);assert.equal(state.incidents.length,8);
 const task=state.tasks.find((row:any)=>row.status==='review');
 assert.equal((await app.inject({method:'PATCH',url:`/api/tasks/${task.id}`,headers:dispatcher,payload:{status:'closed'}})).statusCode,200);
 const after=(await app.inject('/api/state')).json();const incident=after.incidents.find((row:any)=>row.id===task.incidentId);assert.equal(incident.status,'resolved');assert.equal(after.assets.find((row:any)=>row.id===incident.assetId).status,'normal');
});
