import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../src/app.ts';
import {Store} from '../src/store.ts';
import {seed} from '../src/seed.ts';
import {seedEcosystem} from '../src/ecosystem.ts';
import {hasPermission,type AppState,type Role,type StaffMember,type Task} from '../../../packages/domain/src/index.ts';
function requests(app:ReturnType<typeof createApp>){return async(role:Role,path:string,method:'GET'|'POST'|'PATCH'='GET',body?:unknown,staffId?:string)=>app.inject({method,url:'/api'+path,headers:{'x-demo-role':role,...(staffId?{'x-demo-staff-id':staffId}:{})},...(body!==undefined?{payload:body as object}:{})});}
const admin='staff-demo-admin',dispatcher='staff-demo-dispatcher';
test('directory permissions, references, active parent dependencies and last administrator are enforced transactionally',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  assert.equal(hasPermission('admin','directory.manage'),true);assert.equal(hasPermission('admin','tasks.assign'),false);assert.equal(hasPermission('manager','directory.manage'),false);
  const initial=(await req('admin','/state')).json<AppState>();assert.equal(initial.staff.length,15);
  assert.equal((await req('dispatcher','/organizations','POST',{name:'Новая служба'},dispatcher)).statusCode,403);
  assert.equal((await req('admin','/organizations','POST',{name:'  Учебная   городская служба '},admin)).statusCode,409);
  const created=await req('admin','/organizations','POST',{name:'Учебная служба района'},admin);assert.equal(created.statusCode,201);const org=created.json().organization;
  const department=(await req('admin','/departments','POST',{name:'Координация района',organizationId:org.id,serviceIds:[]},admin)).json().department;
  assert.equal((await req('admin','/departments','POST',{name:'Координация района',organizationId:org.id,serviceIds:[]},admin)).statusCode,409);
  assert.equal((await req('admin','/organizations/'+org.id,'PATCH',{status:'inactive'},admin)).statusCode,409);
  const bad=await req('admin','/staff','POST',{fullName:'Учебный сотрудник',organizationId:org.id,departmentId:'department-demo-coordination',positionId:'position-demo-dispatcher',role:'dispatcher'},admin);assert.equal(bad.statusCode,400);
  assert.equal((await req('admin','/staff/'+admin,'PATCH',{status:'inactive'},admin)).statusCode,409);
  assert.equal((await req('admin','/staff/'+admin,'PATCH',{role:'manager'},admin)).statusCode,409);
  for(const [path,id] of [['organizations','org-demo-city'],['departments','department-demo-coordination'],['positions','position-demo-admin']])assert.equal((await req('admin','/'+path+'/'+id,'PATCH',{status:'inactive'},admin)).statusCode,409);
  assert.equal((await req('admin','/departments/department-demo-coordination','PATCH',{organizationId:org.id},admin)).statusCode,409);
  const audit=(await req('admin','/state')).json<AppState>().events.find(e=>e.entityId===org.id)!;assert.equal(audit.actorId,admin);assert.equal(audit.actorName,'Администратор учебной системы');
  assert.equal((await req('admin','/departments/'+department.id,'PATCH',{status:'inactive'},admin)).statusCode,200);
  assert.equal((await req('admin','/organizations/'+org.id,'PATCH',{status:'inactive'},admin)).statusCode,200);
  assert.equal((await req('admin','/departments/'+department.id,'PATCH',{status:'active'},admin)).statusCode,409);
 }finally{await app.close();}
});
test('profile-aware assignments enforce active qualified staff, ownership, reassignment and preserved audit identity',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const request={incidentId:'incident-1',title:'Учебная уборка площадки',service:'waste'};
  assert.equal((await req('dispatcher','/tasks','POST',{...request,assignee:'Произвольное имя'},dispatcher)).statusCode,400);
  assert.equal((await req('dispatcher','/tasks','POST',{...request,assigneeId:'staff-demo-roads'},dispatcher)).statusCode,409);
  const result=await req('dispatcher','/tasks','POST',{...request,assigneeId:'staff-demo-waste'},dispatcher);assert.equal(result.statusCode,201,result.body);const task=result.json().task as Task;
  assert.equal(task.assigneeId,'staff-demo-waste');assert.equal(task.organizationId,'org-demo-city');assert.equal(task.departmentId,'department-demo-waste');
  assert.equal((await req('crew','/tasks/'+task.id,'PATCH',{status:'in_progress'},'staff-demo-cleaning')).statusCode,403);
  assert.equal((await req('crew','/tasks/task-1','PATCH',{status:'in_progress'},'staff-demo-waste')).statusCode,403);
  assert.equal((await req('dispatcher','/tasks/task-1/assignment','PATCH',{assigneeId:'staff-demo-waste'},dispatcher)).statusCode,200);
  assert.equal((await req('crew','/tasks/'+task.id,'PATCH',{status:'in_progress'},'staff-demo-waste')).statusCode,200);
  assert.equal((await req('admin','/staff/staff-demo-waste','PATCH',{status:'inactive'},admin)).statusCode,409);
  assert.equal((await req('admin','/departments/department-demo-waste','PATCH',{serviceIds:[]},admin)).statusCode,409);
  assert.equal((await req('admin','/staff/staff-demo-waste','PATCH',{departmentId:'department-demo-cleaning'},admin)).statusCode,409);
  assert.equal((await req('crew','/tasks/'+task.id,'PATCH',{status:'review',completionNote:'Площадка очищена, учебный результат подготовлен.'},'staff-demo-waste')).statusCode,200);
  assert.equal((await req('dispatcher','/tasks/'+task.id+'/assignment','PATCH',{assigneeId:'staff-demo-waste'},dispatcher)).statusCode,409);
  assert.equal((await req('dispatcher','/tasks/'+task.id,'PATCH',{status:'closed'},dispatcher)).statusCode,200);
  const state=(await req('dispatcher','/state')).json<AppState>();assert.equal(state.events.find(e=>e.entityId===task.id&&e.action==='task.in_progress')?.actorId,'staff-demo-waste');
  assert.equal((await req('manager','/state','GET',undefined,dispatcher)).statusCode,403);
  assert.equal((await req('admin','/staff/staff-demo-transport','PATCH',{status:'inactive'},admin)).statusCode,200);
  assert.equal((await req('crew','/state','GET',undefined,'staff-demo-transport')).statusCode,403);
 }finally{await app.close();}
});
test('plans validate directory assignments at configuration and execution without replacing existing task ownership',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  assert.equal((await req('dispatcher','/plans/plan-demo-heating/run','POST',{},dispatcher)).statusCode,400);
  assert.equal((await req('dispatcher','/plans/plan-demo-heating','PATCH',{assigneeId:'staff-demo-heating'},dispatcher)).statusCode,200);
  const run=await req('dispatcher','/plans/plan-demo-heating/run','POST',{},dispatcher);assert.equal(run.statusCode,201);const task=run.json().task as Task;
  assert.equal(task.assigneeId,'staff-demo-heating');assert.equal(task.incidentId,null);
  assert.equal((await req('admin','/staff/staff-demo-heating','PATCH',{status:'inactive'},admin)).statusCode,409);
  assert.equal((await req('dispatcher','/plans/plan-demo-heating','PATCH',{status:'paused'},dispatcher)).statusCode,200);
  await req('crew','/tasks/'+task.id,'PATCH',{status:'in_progress'},'staff-demo-heating');
  await req('crew','/tasks/'+task.id,'PATCH',{status:'review',completionNote:'Учебный осмотр завершён, узел исправен.'},'staff-demo-heating');
  assert.equal((await req('dispatcher','/tasks/'+task.id,'PATCH',{status:'closed'},dispatcher)).statusCode,200);
  assert.equal((await req('admin','/staff/staff-demo-heating','PATCH',{status:'inactive'},admin)).statusCode,200);
  assert.equal((await req('dispatcher','/plans/plan-demo-heating','PATCH',{status:'active'},dispatcher)).statusCode,409);
  const state=(await req('dispatcher','/state')).json<AppState>();assert.equal(state.plans[0].status,'paused');assert.equal(state.tasks.find(t=>t.id===task.id)?.assigneeId,'staff-demo-heating');
 }finally{await app.close();}
});
test('SQLite directory migration preserves v0.2 working records and is idempotent across restart',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'one-standart-foundation-')),path=join(folder,'data.sqlite');
 try{
  const old=new Store(path);seed(old);seedEcosystem(old);const before=old.state();old.close();
  const db=new DatabaseSync(path);for(const name of ['organizations','departments','positions','staff'])db.exec('DROP TABLE '+name);db.close();
  let app=createApp({dbPath:path,serveStatic:false});const state=(await app.inject('/api/state')).json<AppState>();await app.close();
  for(const field of ['reports','incidents','tasks','assets','events','cases','dependencies','observations','simulations','plans'] as const)assert.deepEqual(state[field],before[field],field);
  assert.equal(state.staff.length,15);assert.equal(state.positions.length,10);
  app=createApp({dbPath:path,serveStatic:false});assert.deepEqual((await app.inject('/api/state')).json<AppState>(),state);await app.close();
 }finally{rmSync(folder,{recursive:true,force:true});}
});
test('reopened work with an inactive assignee can be repaired by creating and assigning a replacement',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const {task}=(await req('dispatcher','/tasks','POST',{incidentId:'incident-1',title:'Осмотр узла в учебном сценарии',service:'heating',assigneeId:'staff-demo-heating'},dispatcher)).json();
  await req('crew','/tasks/'+task.id,'PATCH',{status:'in_progress'},'staff-demo-heating');
  await req('crew','/tasks/'+task.id,'PATCH',{status:'review',completionNote:'Первичный осмотр завершён, результат передан.'},'staff-demo-heating');
  await req('dispatcher','/tasks/'+task.id,'PATCH',{status:'closed'},dispatcher);
  assert.equal((await req('admin','/staff/staff-demo-heating','PATCH',{status:'inactive'},admin)).statusCode,200);
  assert.equal((await req('dispatcher','/tasks/'+task.id,'PATCH',{status:'in_progress',completionNote:'Требуется повторная проверка после обращения.'},dispatcher)).statusCode,200);
  const replacement=await req('admin','/staff','POST',{fullName:'Учебный сменный исполнитель',organizationId:'org-demo-city',departmentId:'department-demo-heating',positionId:'position-demo-plumber',role:'crew'},admin);
  assert.equal(replacement.statusCode,201,replacement.body);const member=replacement.json().staffMember as StaffMember;
  assert.equal((await req('dispatcher','/tasks/'+task.id+'/assignment','PATCH',{assigneeId:member.id},dispatcher)).statusCode,200);
  assert.equal((await req('crew','/tasks/'+task.id,'PATCH',{status:'review',completionNote:'Повторная проверка завершена новым сотрудником.'},member.id)).statusCode,200);
 }finally{await app.close();}
});
