import type {FastifyInstance,FastifyRequest} from 'fastify';
import {expenseCategoryLabels,services,type Budget,type Permission,type StaffMember,type Task,type WorkExpense} from '../../../packages/domain/src/index.ts';
import type {Store} from './store.ts';
import {assignment,fail,permit} from './access.ts';

const id={type:'string',pattern:'^[A-Za-z0-9_-]{1,80}$'};
const params={type:'object',additionalProperties:false,required:['id'],properties:{id}};
// Whole KZT only. The ceiling stays well inside Number.MAX_SAFE_INTEGER; reservation sums use BigInt.
const money={type:'integer',minimum:1,maximum:1_000_000_000_000};
const text=(minLength:number,maxLength:number)=>({type:'string',minLength,maxLength});
const category={type:'string',enum:Object.keys(expenseCategoryLabels)};
const empty={type:'object',additionalProperties:false,properties:{}};
const uid=()=>globalThis.crypto.randomUUID(),now=()=>new Date().toISOString();
const clean=(value:string,min:number)=>{const result=value.trim();if(result.replace(/\s/g,'').length<min)fail(400,'Заполните текстовое поле содержательным текстом.');return result;};

function financeActor(request:FastifyRequest,store:Store,permission:Permission):StaffMember{
 const current=permit(request,store,permission);
 if(!current.staff)fail(403,'Выберите действующий профиль сотрудника.');
 return current.staff;
}
function taskForCreator(store:Store,taskId:string,member:StaffMember):Task{
 const task=store.get<Task>('tasks',taskId);if(!task)fail(404,'Задание не найдено.');
 if(member.role==='crew'){
  if(task.assigneeId!==member.id)fail(403,'Затраты можно внести только в своё задание.');
  assignment(store,task.service,{assigneeId:member.id},true);
 }
 return task;
}
function matchingBudget(store:Store,budgetId:string,task:Task):Budget{
 const budget=store.get<Budget>('budgets',budgetId);if(!budget)fail(404,'Лимит финансирования не найден.');
 if(budget.service!==task.service)fail(409,'Направление финансирования должно совпадать со службой задания.');
 return budget;
}
function committed(store:Store,budgetId:string):bigint{
 return store.all<WorkExpense>('expenses').filter(item=>item.budgetId===budgetId&&(item.status==='submitted'||item.status==='approved')).reduce((sum,item)=>sum+BigInt(item.amountKzt),0n);
}
function identity(member:StaffMember){return {actorId:member.id,actorName:member.fullName};}
function expenseSummary(expense:WorkExpense){return `${expense.taskTitle}: ${expenseCategoryLabels[expense.category]}, ${expense.amountKzt} ₸. ${expense.description}${expense.reference?` Документ: ${expense.reference}.`:''}`;}
function ownExpense(store:Store,expenseId:string,member:StaffMember):WorkExpense{
 const expense=store.get<WorkExpense>('expenses',expenseId);if(!expense)fail(404,'Запись затрат не найдена.');
 if(expense.createdById!==member.id)fail(403,'Изменить и отправить запись может только её автор.');
 if(expense.status!=='draft'&&expense.status!=='rejected')fail(409,'Запись уже отправлена на согласование. Изменения недоступны.');
 taskForCreator(store,expense.taskId,member);
 return expense;
}
type ExpenseInput={taskId:string;budgetId:string;category:WorkExpense['category'];description:string;reference?:string;amountKzt:number};

export function registerFinanceRoutes(app:FastifyInstance,store:Store){
 app.post<{Body:{service:Budget['service'];year:number;allocatedKzt:number}}>('/api/finance/budgets',{schema:{body:{type:'object',additionalProperties:false,required:['service','year','allocatedKzt'],properties:{service:{type:'string',enum:services.map(item=>item.id)},year:{type:'integer',minimum:2020,maximum:2100},allocatedKzt:money}}}},async(request,reply)=>{
  const member=financeActor(request,store,'finance.manage');
  const budget=store.transaction(()=>{
   const {service,year,allocatedKzt}=request.body;
   if(store.all<Budget>('budgets').some(item=>item.service===service&&item.year===year))fail(409,'Лимит для этой службы и года уже создан. Измените его сумму.');
   const stamp=now(),result:Budget={id:uid(),service,year,allocatedKzt,createdById:member.id,createdByName:member.fullName,createdAt:stamp,updatedAt:stamp};
   store.put('budgets',result);store.event(result.id,'finance.budget.created',member.role,`${services.find(item=>item.id===service)!.name}, ${year}: выделено ${allocatedKzt} ₸.`,identity(member));return result;
  });reply.status(201);return {budget};
 });
 app.patch<{Params:{id:string};Body:{allocatedKzt:number;reason:string}}>('/api/finance/budgets/:id',{schema:{params,body:{type:'object',additionalProperties:false,required:['allocatedKzt','reason'],properties:{allocatedKzt:money,reason:text(10,2000)}}}},async request=>{
  const member=financeActor(request,store,'finance.manage'),reason=clean(request.body.reason,10);
  const budget=store.transaction(()=>{
   const current=store.get<Budget>('budgets',request.params.id);if(!current)fail(404,'Лимит финансирования не найден.');
   if(BigInt(request.body.allocatedKzt)<committed(store,current.id))fail(409,'Лимит не может быть меньше суммы согласованных и отправленных на согласование затрат.');
   const updated:Budget={...current,allocatedKzt:request.body.allocatedKzt,updatedAt:now()};store.put('budgets',updated);
   store.event(current.id,'finance.budget.adjusted',member.role,`${current.allocatedKzt} → ${updated.allocatedKzt} ₸. Основание: ${reason}`,identity(member));return updated;
  });return {budget};
 });
 app.post<{Body:ExpenseInput}>('/api/finance/expenses',{schema:{body:{type:'object',additionalProperties:false,required:['taskId','budgetId','category','description','amountKzt'],properties:{taskId:id,budgetId:id,category,description:text(4,2000),reference:text(0,160),amountKzt:money}}}},async(request,reply)=>{
  const member=financeActor(request,store,'finance.record'),description=clean(request.body.description,4);
  const expense=store.transaction(()=>{
   const body=request.body,task=taskForCreator(store,body.taskId,member);matchingBudget(store,body.budgetId,task);
   const stamp=now(),result:WorkExpense={id:uid(),taskId:task.id,taskTitle:task.title,service:task.service,budgetId:body.budgetId,category:body.category,description,reference:body.reference?.trim()||'',amountKzt:body.amountKzt,status:'draft',createdById:member.id,createdByName:member.fullName,createdAt:stamp,updatedAt:stamp};
   store.put('expenses',result);store.event(result.id,'finance.expense.created',member.role,expenseSummary(result),identity(member));return result;
  });reply.status(201);return {expense};
 });
 app.patch<{Params:{id:string};Body:Partial<Omit<ExpenseInput,'taskId'>>}>('/api/finance/expenses/:id',{schema:{params,body:{type:'object',additionalProperties:false,minProperties:1,properties:{budgetId:id,category,description:text(4,2000),reference:text(0,160),amountKzt:money}}}},async request=>{
  const member=financeActor(request,store,'finance.record');
  const expense=store.transaction(()=>{
   const current=ownExpense(store,request.params.id,member),body=request.body;
   const task=taskForCreator(store,current.taskId,member);matchingBudget(store,body.budgetId||current.budgetId,task);
   const updated:WorkExpense={...current,...body,description:body.description===undefined?current.description:clean(body.description,4),reference:body.reference===undefined?current.reference:body.reference.trim(),status:'draft',updatedAt:now()};
   store.put('expenses',updated);
   store.event(current.id,'finance.expense.revised',member.role,`Было: ${expenseSummary(current)} Лимит: ${current.budgetId}. Стало: ${expenseSummary(updated)} Лимит: ${updated.budgetId}.`,identity(member));return updated;
  });return {expense};
 });
 app.post<{Params:{id:string};Body:Record<string,never>}>('/api/finance/expenses/:id/submit',{schema:{params,body:empty}},async request=>{
  const member=financeActor(request,store,'finance.record');
  const expense=store.transaction(()=>{
   const existing=store.get<WorkExpense>('expenses',request.params.id);
   if(existing?.createdById===member.id&&existing.status==='submitted'){
    const task=taskForCreator(store,existing.taskId,member);
    if(existing.submissionId)return existing;
    // Explicit creator retry upgrades a pre-revision prototype record; its amount is already reserved.
    const budget=matchingBudget(store,existing.budgetId,task);
    if(committed(store,budget.id)>BigInt(budget.allocatedKzt))fail(409,'Сумма затрат превышает лимит финансирования.');
    const stamp=now(),reissued:WorkExpense={...existing,submissionId:uid(),submittedAt:stamp,updatedAt:stamp};
    store.put('expenses',reissued);store.event(existing.id,'finance.expense.resubmitted',member.role,`Обновлена отправка записи прежней версии. ${expenseSummary(reissued)}`,identity(member));return reissued;
   }
   const current=ownExpense(store,request.params.id,member),task=taskForCreator(store,current.taskId,member),budget=matchingBudget(store,current.budgetId,task);
   if(committed(store,budget.id)+BigInt(current.amountKzt)>BigInt(budget.allocatedKzt))fail(409,'Недостаточно свободного лимита. Учтены согласованные затраты и заявки на согласовании.');
   const stamp=now(),updated:WorkExpense={...current,status:'submitted',submissionId:uid(),submittedAt:stamp,updatedAt:stamp};
   delete updated.reviewedAt;delete updated.reviewedById;delete updated.reviewedByName;delete updated.reviewNote;
   store.put('expenses',updated);store.event(current.id,'finance.expense.submitted',member.role,expenseSummary(updated),identity(member));return updated;
  });return {expense};
 });
 app.post<{Params:{id:string};Body:{decision:'approved'|'rejected';note:string;submissionId:string}}>('/api/finance/expenses/:id/review',{schema:{params,body:{type:'object',additionalProperties:false,required:['decision','note','submissionId'],properties:{decision:{type:'string',enum:['approved','rejected']},note:text(0,2000),submissionId:id}}}},async request=>{
  const member=financeActor(request,store,'finance.manage'),decision=request.body.decision,note=decision==='rejected'?clean(request.body.note,10):request.body.note.trim();
  const expense=store.transaction(()=>{
   const current=store.get<WorkExpense>('expenses',request.params.id);if(!current)fail(404,'Запись затрат не найдена.');
   if(current.createdById===member.id)fail(403,'Автор записи не может согласовать или вернуть собственные затраты.');
   // A decision is tied to the exact submission the reviewer saw, including idempotent retries.
   if(!current.submissionId||current.submissionId!==request.body.submissionId)fail(409,'Запись отправлена на согласование повторно. Обновите карточку и проверьте актуальные данные.');
   if(current.status===decision&&current.reviewedById===member.id&&current.reviewNote===note)return current;
   if(current.status!=='submitted')fail(409,'На согласование можно принять только отправленную запись.');
   const task=store.get<Task>('tasks',current.taskId);if(!task)fail(409,'Задание затрат недоступно.');
   const budget=matchingBudget(store,current.budgetId,task);
   if(decision==='approved'){
    if(task.status!=='closed')fail(409,'Согласовать затраты можно после приёмки и закрытия задания диспетчером.');
    if(committed(store,budget.id)>BigInt(budget.allocatedKzt))fail(409,'Сумма затрат превышает лимит финансирования.');
   }
   const stamp=now(),updated:WorkExpense={...current,status:decision,reviewedAt:stamp,reviewedById:member.id,reviewedByName:member.fullName,reviewNote:note,updatedAt:stamp};
   store.put('expenses',updated);store.event(current.id,`finance.expense.${decision}`,member.role,`${expenseSummary(updated)} Решение: ${decision==='approved'?'согласовано':'возвращено'}.${note?' '+note:''}`,identity(member));return updated;
  });return {expense};
 });
}
