import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/app.ts';
import type {AppState,Task} from '../../../packages/domain/src/index.ts';
const dispatcher={'x-demo-role':'dispatcher','x-demo-staff-id':'staff-demo-dispatcher'};
const crew={'x-demo-role':'crew','x-demo-staff-id':'staff-demo-waste'};
const payload={incidentId:'incident-1',title:'Осмотреть учебную контейнерную площадку',service:'waste',assigneeId:'staff-demo-waste'};
async function taskState(app:ReturnType<typeof createApp>){return(await app.inject('/api/state')).json<AppState>();}
async function change(app:ReturnType<typeof createApp>,id:string,status:Task['status'],headers:Record<string,string>,completionNote?:string){const result=await app.inject({method:'PATCH',url:'/api/tasks/'+id,headers,payload:{status,completionNote}});assert.equal(result.statusCode,200,result.body);return result.json().task as Task;}

test('crew reports remain separate from acceptance and return notes across rounds and SQLite restart',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'one-standart-operations-')),dbPath=join(folder,'state.sqlite');let app=createApp({dbPath,serveStatic:false});
 try{
  const result=await app.inject({method:'POST',url:'/api/tasks',headers:dispatcher,payload:{...payload,dueAt:'2026-12-05T13:30:00+05:00'}});assert.equal(result.statusCode,201);const created=result.json().task as Task;
  assert.equal(created.dueAt,'2026-12-05T08:30:00.000Z');
  await change(app,created.id,'in_progress',crew);
  const firstReport='Первый отчёт: контейнерная площадка очищена.';
  let task=await change(app,created.id,'review',crew,firstReport);assert.equal(task.completionNote,firstReport);
  const accepted='Первый результат осмотрен диспетчером.';
  task=await change(app,created.id,'closed',dispatcher,accepted);assert.equal(task.completionNote,firstReport);assert.equal(task.reviewNote,accepted);
  const returned='Возврат: обнаружены отходы возле ограждения.';
  task=await change(app,created.id,'in_progress',dispatcher,returned);assert.equal(task.completionNote,firstReport);assert.equal(task.returnNote,returned);assert.equal(task.reviewNote,accepted);
  const secondReport='Повторный отчёт: отходы возле ограждения убраны.';
  task=await change(app,created.id,'review',crew,secondReport);assert.equal(task.completionNote,secondReport);assert.equal(task.returnNote,undefined);assert.equal(task.reviewNote,undefined);
  task=await change(app,created.id,'closed',dispatcher);assert.equal(task.completionNote,secondReport);assert.equal(task.reviewNote,'');assert.equal(task.dueAt,created.dueAt);
  const state=await taskState(app),history=state.events.filter(event=>event.entityId===task.id);
  for(const text of [firstReport,accepted,returned,secondReport])assert.equal(history.some(event=>event.details.includes(text)),true,text);
  assert.equal(history.filter(event=>event.action==='task.review').every(event=>event.actorId==='staff-demo-waste'),true);
  assert.equal(history.filter(event=>event.action==='task.closed').every(event=>event.actorId==='staff-demo-dispatcher'),true);
  await app.close();app=createApp({dbPath,serveStatic:false});const reopened=await taskState(app);assert.deepEqual(reopened.tasks.find(item=>item.id===task.id),task);assert.deepEqual(reopened.events.filter(event=>event.entityId===task.id),history);
 }finally{await app.close();rmSync(folder,{recursive:true,force:true});}
});

test('manual task deadlines enforce rights, status, calendar validity and atomic failure without adding default deadlines',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false});
 try{
  const initial=await taskState(app);assert.equal(initial.tasks.every(task=>task.dueAt===undefined),true);
  const created=await app.inject({method:'POST',url:'/api/tasks',headers:dispatcher,payload});assert.equal(created.statusCode,201);const task=created.json().task as Task;assert.equal(Object.hasOwn(task,'dueAt'),false);
  const url='/api/tasks/'+task.id+'/schedule',reason='Срок согласован диспетчером после осмотра.';
  const untouched=await taskState(app);
  for(const role of ['resident','manager','admin','crew']){
   const result=await app.inject({method:'PATCH',url,headers:{'x-demo-role':role},payload:{dueAt:'2026-12-05T10:00:00Z',reason}});assert.equal(result.statusCode,403,role);
  }
  const invalidDates=['2026-02-30T10:00:00Z','2026-02-29T10:00:00Z','2026-04-31T10:00:00Z','2026-00-15T10:00:00Z','2026-13-15T10:00:00Z','2026-12-05T24:00:00Z','2026-12-05T10:60:00Z','2026-12-05T10:00:60Z','2026-12-05T10:00:00','2026-12-05T10:00:00+25:00','2026-12-05T10:00:00+05:99','2026-12-05 10:00:00Z','0000-12-05T10:00:00Z',' 2026-12-05T10:00:00Z',123,true];
  for(const dueAt of invalidDates){
   const scheduled=await app.inject({method:'PATCH',url,headers:dispatcher,payload:{dueAt,reason}});assert.equal(scheduled.statusCode,400,String(dueAt));
   const create=await app.inject({method:'POST',url:'/api/tasks',headers:dispatcher,payload:{...payload,dueAt}});assert.equal(create.statusCode,400,String(dueAt));
  }
  for(const bad of [{dueAt:null},{dueAt:null,reason:'           '},{dueAt:null,reason:'1          2'},{reason},{dueAt:null,reason,extra:true}])assert.equal((await app.inject({method:'PATCH',url,headers:dispatcher,payload:bad})).statusCode,400);
  assert.deepEqual(await taskState(app),untouched);
  let response=await app.inject({method:'PATCH',url,headers:dispatcher,payload:{dueAt:'2020-02-29T18:30:00.1+05:00',reason}});assert.equal(response.statusCode,200);assert.equal(response.json().task.dueAt,'2020-02-29T13:30:00.100Z');
  const audit=(await taskState(app)).events.find(event=>event.entityId===task.id&&event.action==='task.scheduled')!;assert.equal(audit.actorId,'staff-demo-dispatcher');assert.match(audit.details,/2020-02-29T13:30:00.100Z/);assert.match(audit.details,/Срок согласован/);
  await change(app,task.id,'in_progress',crew);
  response=await app.inject({method:'PATCH',url,headers:dispatcher,payload:{dueAt:null,reason:'Срок снят до уточнения объёма работ.'}});assert.equal(response.statusCode,200);assert.equal(response.json().task.dueAt,null);
  await change(app,task.id,'review',crew,'Площадка очищена, результат передан на проверку.');
  const inReview=await taskState(app);assert.equal((await app.inject({method:'PATCH',url,headers:dispatcher,payload:{dueAt:'2028-02-29T10:00:00Z',reason}})).statusCode,409);assert.deepEqual(await taskState(app),inReview);
  await change(app,task.id,'closed',dispatcher,'Приёмка завершена после осмотра.');
  const closed=await taskState(app);assert.equal((await app.inject({method:'PATCH',url,headers:dispatcher,payload:{dueAt:null,reason}})).statusCode,409);assert.deepEqual(await taskState(app),closed);
 }finally{await app.close();}
});

test('deadline changes persist canonically while legacy report-only records remain intact',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'one-standart-schedule-')),dbPath=join(folder,'state.sqlite');let app=createApp({dbPath,serveStatic:false});
 try{
  const before=await taskState(app),legacy=before.tasks.find(task=>task.id==='task-1')!;
  const response=await app.inject({method:'PATCH',url:'/api/tasks/task-1/schedule',headers:dispatcher,payload:{dueAt:'2026-12-04T20:15:00-03:00',reason:'Ручной срок установлен по учебному заданию.'}});assert.equal(response.statusCode,200);
  const scheduled=response.json().task as Task;assert.equal(scheduled.dueAt,'2026-12-04T23:15:00.000Z');assert.equal(scheduled.completionNote,legacy.completionNote);assert.equal(scheduled.assignee,legacy.assignee);assert.equal(scheduled.assigneeId,undefined);
  await app.close();app=createApp({dbPath,serveStatic:false});const after=await taskState(app);assert.deepEqual(after.tasks.find(task=>task.id==='task-1'),scheduled);
  for(const task of before.tasks.filter(task=>task.id!=='task-1'))assert.deepEqual(after.tasks.find(item=>item.id===task.id),task);
 }finally{await app.close();rmSync(folder,{recursive:true,force:true});}
});
