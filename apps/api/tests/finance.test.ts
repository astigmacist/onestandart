import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../src/app.ts';
import {budgetTotals,type AppState,type Budget,type Role,type Task,type WorkExpense} from '../../../packages/domain/src/index.ts';

const manager='staff-demo-manager',dispatcher='staff-demo-dispatcher',crew='staff-demo-waste';
function requests(app:ReturnType<typeof createApp>){return (path:string,role:Role='manager',method:'GET'|'POST'|'PATCH'='GET',payload?:unknown,staffId?:string)=>app.inject({method,url:'/api'+path,headers:{'x-demo-role':role,...(staffId?{'x-demo-staff-id':staffId}:{})},...(payload===undefined?{}:{payload:payload as object})});}
type Req=ReturnType<typeof requests>;
async function setup(req:Req,allocatedKzt=1000){
 const budget=(await req('/finance/budgets','manager','POST',{service:'waste',year:2026,allocatedKzt},manager)).json().budget as Budget;
 const task=(await req('/tasks','dispatcher','POST',{incidentId:'incident-1',title:'Учебный вывоз отходов',service:'waste',assigneeId:crew},dispatcher)).json().task as Task;
 return {budget,task};
}
async function draft(req:Req,budget:Budget,task:Task,amountKzt:number,byCrew=false){
 const response=await req('/finance/expenses',byCrew?'crew':'dispatcher','POST',{budgetId:budget.id,taskId:task.id,category:'fuel',description:'Топливо для учебного задания',reference:'Учебный документ',amountKzt},byCrew?crew:dispatcher);
 assert.equal(response.statusCode,201,response.body);return response.json().expense as WorkExpense;
}
async function closeTask(req:Req,task:Task){
 assert.equal((await req('/tasks/'+task.id,'crew','PATCH',{status:'in_progress'},crew)).statusCode,200);
 assert.equal((await req('/tasks/'+task.id,'crew','PATCH',{status:'review',completionNote:'Работа выполнена, результат готов к проверке.'},crew)).statusCode,200);
 assert.equal((await req('/tasks/'+task.id,'dispatcher','PATCH',{status:'closed'},dispatcher)).statusCode,200);
}

test('finance starts empty, validates whole KZT, enforces active profiles and links costs to the task service',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const initial=(await req('/state')).json<AppState>();assert.deepEqual(initial.budgets,[]);assert.deepEqual(initial.expenses,[]);
  const input={service:'waste',year:2026,allocatedKzt:1000};
  assert.equal((await req('/finance/budgets','manager','POST',input)).statusCode,403);
  for(const role of ['resident','crew','dispatcher','admin'] as const)assert.equal((await req('/finance/budgets',role,'POST',input)).statusCode,403);
  for(const allocatedKzt of [0,-1,0.5,100.1,1_000_000_000_001,Number.MAX_SAFE_INTEGER])assert.equal((await req('/finance/budgets','manager','POST',{...input,allocatedKzt},manager)).statusCode,400);
  const {budget,task}=await setup(req);
  assert.equal((await req('/finance/budgets','manager','POST',input,manager)).statusCode,409);
  const payload={budgetId:budget.id,taskId:task.id,category:'materials',description:'Учебные расходные материалы',amountKzt:100};
  assert.equal((await req('/finance/expenses','crew','POST',payload,'staff-demo-roads')).statusCode,403);
  assert.equal((await req('/finance/expenses','dispatcher','POST',payload)).statusCode,403);
  for(const amountKzt of [0,0.5,1_000_000_000_001])assert.equal((await req('/finance/expenses','dispatcher','POST',{...payload,amountKzt},dispatcher)).statusCode,400);
  assert.equal((await req('/finance/expenses','dispatcher','POST',{...payload,taskId:'task-2'},dispatcher)).statusCode,409);
  const expense=await draft(req,budget,task,100,true);
  assert.equal(expense.createdById,crew);assert.equal(expense.service,'waste');assert.equal(expense.taskTitle,task.title);
  assert.equal((await req('/finance/expenses/'+expense.id,'dispatcher','PATCH',{amountKzt:200},dispatcher)).statusCode,403);
  assert.equal((await req('/finance/expenses/'+expense.id+'/submit','dispatcher','POST',{},dispatcher)).statusCode,403);
  assert.equal(budgetTotals((await req('/state')).json<AppState>(),budget.id).availableKzt,1000);
 }finally{await app.close();}
});

test('submission reserves budget atomically, rejection releases it, and revision/resubmission never overspends',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const {budget,task}=await setup(req),one=await draft(req,budget,task,600),two=await draft(req,budget,task,500);
  const results=await Promise.all([one,two].map(expense=>req('/finance/expenses/'+expense.id+'/submit','dispatcher','POST',{},dispatcher)));
  assert.deepEqual(results.map(result=>result.statusCode).sort(),[200,409]);
  let state=(await req('/state')).json<AppState>();const submitted=state.expenses.find(expense=>expense.status==='submitted')!,waiting=state.expenses.find(expense=>expense.status==='draft')!;
  const totals=budgetTotals(state,budget.id);assert.equal(totals.submittedKzt,submitted.amountKzt);assert.equal(totals.approvedKzt,0);
  const before=state;
  assert.equal((await req('/finance/budgets/'+budget.id,'manager','PATCH',{allocatedKzt:submitted.amountKzt-1,reason:'Уменьшение учебного лимита'},manager)).statusCode,409);
  assert.equal((await req('/finance/expenses/'+submitted.id,'dispatcher','PATCH',{amountKzt:1},dispatcher)).statusCode,409);
  assert.equal((await req('/finance/expenses/'+submitted.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:submitted.submissionId},manager)).statusCode,409);
  assert.equal((await req('/finance/expenses/'+submitted.id+'/review','manager','POST',{decision:'rejected',note:' ',submissionId:submitted.submissionId},manager)).statusCode,400);
  assert.deepEqual((await req('/state')).json<AppState>(),before);
  const rejected=await req('/finance/expenses/'+submitted.id+'/review','manager','POST',{decision:'rejected',note:'Уточните стоимость топлива в документе.',submissionId:submitted.submissionId},manager);assert.equal(rejected.statusCode,200);
  state=(await req('/state')).json<AppState>();assert.equal(budgetTotals(state,budget.id).availableKzt,1000);
  assert.equal((await req('/finance/expenses/'+waiting.id+'/submit','dispatcher','POST',{},dispatcher)).statusCode,200);
  const revised=await req('/finance/expenses/'+submitted.id,'dispatcher','PATCH',{amountKzt:100,description:'Уточнённая стоимость топлива'},dispatcher);assert.equal(revised.statusCode,200);assert.equal(revised.json().expense.status,'draft');
  assert.equal((await req('/finance/expenses/'+submitted.id+'/submit','dispatcher','POST',{},dispatcher)).statusCode,200);
  state=(await req('/state')).json<AppState>();assert.equal(budgetTotals(state,budget.id).submittedKzt,waiting.amountKzt+100);
  const events=state.events.filter(event=>event.entityId===submitted.id);assert.ok(events.some(event=>event.action==='finance.expense.rejected'&&event.details.includes('Уточните стоимость')));assert.ok(events.some(event=>event.action==='finance.expense.revised'&&event.details.includes('100 ₸')));
 }finally{await app.close();}
});

test('only an independent manager can approve accepted work; approved cost and identity snapshots remain immutable',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'one-finance-')),path=join(folder,'state.sqlite');let app=createApp({dbPath:path,serveStatic:false}),req=requests(app);
 try{
  const {budget,task}=await setup(req,1_000_000_000_000),expense=await draft(req,budget,task,999_999_999_999,true);
  const submitted=(await req('/finance/expenses/'+expense.id+'/submit','crew','POST',{},crew)).json().expense as WorkExpense;await closeTask(req,task);
  const response=await req('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:'Проверено по учебному документу.',submissionId:submitted.submissionId},manager);assert.equal(response.statusCode,200,response.body);const approved=response.json().expense as WorkExpense;
  assert.equal(approved.reviewedById,manager);assert.equal(approved.status,'approved');
  const state=(await req('/state')).json<AppState>();assert.deepEqual(budgetTotals(state,budget.id),{allocatedKzt:1_000_000_000_000,submittedKzt:0,approvedKzt:999_999_999_999,availableKzt:1});
  assert.equal((await req('/finance/expenses/'+expense.id,'crew','PATCH',{amountKzt:1},crew)).statusCode,409);
  assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'rejected',note:'Попытка изменить уже согласованную запись',submissionId:submitted.submissionId},manager)).statusCode,409);
  assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:'Проверено по учебному документу.',submissionId:submitted.submissionId},manager)).statusCode,200);
  assert.deepEqual((await req('/state')).json<AppState>(),state);
  await req('/staff/'+manager,'admin','PATCH',{fullName:'Обновлённое имя руководителя'},'staff-demo-admin');
  assert.deepEqual((await req('/state')).json<AppState>().expenses.find(item=>item.id===expense.id),approved);
  const own=await draft(req,budget,task,1),ownSubmitted=(await req('/finance/expenses/'+own.id+'/submit','dispatcher','POST',{},dispatcher)).json().expense as WorkExpense;
  assert.equal((await req('/staff/'+dispatcher,'admin','PATCH',{role:'manager'},'staff-demo-admin')).statusCode,200);
  assert.equal((await req('/finance/expenses/'+own.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:ownSubmitted.submissionId},dispatcher)).statusCode,403);
  assert.equal((await req('/finance/expenses/'+own.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:ownSubmitted.submissionId},manager)).statusCode,200);
  const complete=(await req('/state')).json<AppState>();assert.equal(budgetTotals(complete,budget.id).availableKzt,0);
  await app.close();app=createApp({dbPath:path,serveStatic:false});req=requests(app);assert.deepEqual((await req('/state')).json<AppState>(),complete);
 }finally{await app.close();rmSync(folder,{recursive:true,force:true});}
});

test('SQLite finance tables are added empty without replacing operational records',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'one-finance-migration-')),path=join(folder,'state.sqlite');let app=createApp({dbPath:path,serveStatic:false});
 try{
  const before=(await app.inject('/api/state')).json<AppState>();await app.close();
  const db=new DatabaseSync(path);db.exec('DROP TABLE budgets; DROP TABLE expenses;');db.close();
  app=createApp({dbPath:path,serveStatic:false});assert.deepEqual((await app.inject('/api/state')).json<AppState>(),before);
 }finally{await app.close();rmSync(folder,{recursive:true,force:true});}
});

test('review is bound to a unique submission and stale decisions never approve or reject a revised amount',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const {budget,task}=await setup(req),expense=await draft(req,budget,task,100);await closeTask(req,task);
  const first=(await req('/finance/expenses/'+expense.id+'/submit','dispatcher','POST',{},dispatcher)).json().expense as WorkExpense;
  assert.ok(first.submissionId);assert.equal((await req('/finance/expenses/'+expense.id+'/submit','dispatcher','POST',{},dispatcher)).json().expense.submissionId,first.submissionId);
  const oldApproval={decision:'approved',note:'',submissionId:first.submissionId},oldReturn={decision:'rejected',note:'Уточните стоимость по первичному документу.',submissionId:first.submissionId};
  assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',oldReturn,manager)).statusCode,200);
  assert.equal((await req('/finance/expenses/'+expense.id,'dispatcher','PATCH',{amountKzt:900},dispatcher)).statusCode,200);
  const second=(await req('/finance/expenses/'+expense.id+'/submit','dispatcher','POST',{},dispatcher)).json().expense as WorkExpense;
  assert.notEqual(second.submissionId,first.submissionId);
  const before=(await req('/state')).json<AppState>();
  for(const stale of [oldApproval,oldReturn])assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',stale,manager)).statusCode,409);
  assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:''},manager)).statusCode,400);
  assert.deepEqual((await req('/state')).json<AppState>(),before);
  const currentApproval={...oldApproval,submissionId:second.submissionId};
  assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',currentApproval,manager)).statusCode,200);
  const approved=(await req('/state')).json<AppState>();assert.equal(approved.expenses.find(item=>item.id===expense.id)?.amountKzt,900);
  assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',oldApproval,manager)).statusCode,409);
  assert.equal((await req('/finance/expenses/'+expense.id+'/review','manager','POST',currentApproval,manager)).statusCode,200);
  assert.deepEqual((await req('/state')).json<AppState>(),approved);
 }finally{await app.close();}
});
