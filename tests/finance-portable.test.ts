import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../apps/api/src/app.ts';
import {createPortableClient} from '../apps/web/src/mobile/PortableClient.ts';
import {BrowserStore} from '../apps/web/src/mobile/BrowserStore.ts';
import {budgetTotals,type AppState,type Budget,type Task,type WorkExpense} from '../packages/domain/src/index.ts';
async function seed(){const app=createApp({dbPath:':memory:',serveStatic:false});const state=(await app.inject('/api/state')).json<AppState>();await app.close();return state;}
const manager='staff-demo-manager',dispatcher='staff-demo-dispatcher',crew='staff-demo-waste';

test('portable v4 finance upgrade creates empty ledger, retains old records and does not replace data on failure',async()=>{
 const initial=await seed();let saved:string|null=null;const storage={getItem:()=>saved,setItem:(_key:string,value:string)=>{saved=value;}};
 new BrowserStore(initial,storage);const v4=JSON.parse(saved!);v4.version=4;delete v4.rows.budgets;delete v4.rows.expenses;saved=JSON.stringify(v4);const original=saved;
 assert.throws(()=>new BrowserStore(initial,{getItem:()=>saved,setItem:()=>{throw new Error('quota');}}),/quota/);assert.equal(saved,original);
 const store=new BrowserStore(initial,storage);assert.equal(JSON.parse(saved).version,5);assert.deepEqual(store.state().budgets,[]);assert.deepEqual(store.state().expenses,[]);
 for(const table of Object.keys(v4.rows))assert.deepEqual(JSON.parse(saved).rows[table],v4.rows[table]);
 const corrupt=JSON.parse(saved);delete corrupt.rows.expenses;saved=JSON.stringify(corrupt);const bad=saved;
 assert.throws(()=>new BrowserStore(initial,storage),/прочитать/);assert.equal(saved,bad);
});

test('portable finance applies the shared approval and reservation rules with atomic failure and reload',async()=>{
 const initial=await seed();let saved:string|null=null,full=false;const storage={getItem:()=>saved,setItem:(_key:string,value:string)=>{if(full)throw new Error('quota');saved=value;}};
 const client=createPortableClient(initial,storage);
 await assert.rejects(()=>client.request('/finance/budgets','dispatcher','POST',{service:'waste',year:2026,allocatedKzt:100},dispatcher),/недоступно/);
 await assert.rejects(()=>client.request('/finance/budgets','manager','POST',{service:'waste',year:2026,allocatedKzt:100.5},manager),/Проверьте/);
 const {budget}=await client.request<{budget:Budget}>('/finance/budgets','manager','POST',{service:'waste',year:2026,allocatedKzt:100},manager);
 const {task}=await client.request<{task:Task}>('/tasks','dispatcher','POST',{incidentId:'incident-1',title:'Учебный вывоз с площадки',service:'waste',assigneeId:crew},dispatcher);
 const {expense}=await client.request<{expense:WorkExpense}>('/finance/expenses','crew','POST',{budgetId:budget.id,taskId:task.id,category:'fuel',description:'Топливо для учебного задания',amountKzt:100},crew);
 const before=saved;full=true;await assert.rejects(()=>client.request('/finance/expenses/'+expense.id+'/submit','crew','POST',{},crew),/quota/);assert.equal(saved,before);full=false;
 const {expense:submitted}=await client.request<{expense:WorkExpense}>('/finance/expenses/'+expense.id+'/submit','crew','POST',{},crew);
 assert.equal(budgetTotals(await client.request<AppState>('/state','manager'),budget.id).availableKzt,0);
 await assert.rejects(()=>client.request('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:submitted.submissionId},manager),/после приёмки/);
 await client.request('/tasks/'+task.id,'crew','PATCH',{status:'in_progress'},crew);
 await client.request('/tasks/'+task.id,'crew','PATCH',{status:'review',completionNote:'Учебная работа завершена, результат подготовлен.'},crew);
 await client.request('/tasks/'+task.id,'dispatcher','PATCH',{status:'closed'},dispatcher);
 await client.request('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:submitted.submissionId},manager);
 const reopened=createPortableClient(initial,storage),state=await reopened.request<AppState>('/state','manager');
 assert.equal(state.expenses[0].status,'approved');assert.deepEqual(budgetTotals(state,budget.id),{allocatedKzt:100,submittedKzt:0,approvedKzt:100,availableKzt:0});
 await assert.rejects(()=>reopened.request('/finance/expenses/'+expense.id,'crew','PATCH',{amountKzt:1},crew),/недоступны/);
 assert.equal(state.events.find(event=>event.entityId===expense.id&&event.action==='finance.expense.approved')?.actorId,manager);
});

test('portable stale review tokens reject after revision and old records need explicit creator resubmission',async()=>{
 const initial=await seed();let saved:string|null=null;const storage={getItem:()=>saved,setItem:(_key:string,value:string)=>{saved=value;}};
 const firstClient=createPortableClient(initial,storage),secondClient=createPortableClient(initial,storage);
 const {budget}=await firstClient.request<{budget:Budget}>('/finance/budgets','manager','POST',{service:'waste',year:2026,allocatedKzt:1000},manager);
 const {task}=await firstClient.request<{task:Task}>('/tasks','dispatcher','POST',{incidentId:'incident-1',title:'Учебный вывоз с площадки',service:'waste',assigneeId:crew},dispatcher);
 await firstClient.request('/tasks/'+task.id,'crew','PATCH',{status:'in_progress'},crew);
 await firstClient.request('/tasks/'+task.id,'crew','PATCH',{status:'review',completionNote:'Учебная работа завершена, результат подготовлен.'},crew);
 await firstClient.request('/tasks/'+task.id,'dispatcher','PATCH',{status:'closed'},dispatcher);
 const {expense}=await firstClient.request<{expense:WorkExpense}>('/finance/expenses','crew','POST',{budgetId:budget.id,taskId:task.id,category:'fuel',description:'Топливо для учебного задания',amountKzt:100},crew);
 const {expense:first}=await firstClient.request<{expense:WorkExpense}>('/finance/expenses/'+expense.id+'/submit','crew','POST',{},crew);
 const oldReturn={decision:'rejected',note:'Уточните стоимость по первичному документу.',submissionId:first.submissionId};
 await secondClient.request('/finance/expenses/'+expense.id+'/review','manager','POST',oldReturn,manager);
 await secondClient.request('/finance/expenses/'+expense.id,'crew','PATCH',{amountKzt:900},crew);
 const {expense:second}=await secondClient.request<{expense:WorkExpense}>('/finance/expenses/'+expense.id+'/submit','crew','POST',{},crew);
 assert.notEqual(second.submissionId,first.submissionId);const before=saved;
 await assert.rejects(()=>firstClient.request('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:first.submissionId},manager),/повторно/);
 await assert.rejects(()=>firstClient.request('/finance/expenses/'+expense.id+'/review','manager','POST',oldReturn,manager),/повторно/);assert.equal(saved,before);
 // A pre-fix local prototype record has no token. Reading it must not make it approvable.
 const legacy=JSON.parse(saved!);delete legacy.rows.expenses[expense.id].submissionId;saved=JSON.stringify(legacy);
 await assert.rejects(()=>firstClient.request('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:second.submissionId},manager),/повторно/);
 const {expense:reissued}=await firstClient.request<{expense:WorkExpense}>('/finance/expenses/'+expense.id+'/submit','crew','POST',{},crew);assert.ok(reissued.submissionId);assert.notEqual(reissued.submissionId,second.submissionId);
 assert.equal(budgetTotals(await firstClient.request<AppState>('/state','manager'),budget.id).submittedKzt,900);
 await firstClient.request('/finance/expenses/'+expense.id+'/review','manager','POST',{decision:'approved',note:'',submissionId:reissued.submissionId},manager);
 assert.equal(budgetTotals(await firstClient.request<AppState>('/state','manager'),budget.id).approvedKzt,900);
});
