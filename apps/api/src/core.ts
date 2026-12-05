import type {FastifyInstance,FastifyRequest} from 'fastify';
import {services,type Role,type Report,type Incident,type Task,type Asset,type TaskStatus,type Priority,type ServiceId} from '../../../packages/domain/src/index.ts';
import type {Store} from './store.ts';
import {refreshTaskRelations} from './workflow.ts';
import {triage,type ReportInput} from './triage.ts';
import {actor,assignment,permit,auditIdentity} from './access.ts';
const randomUUID=()=>globalThis.crypto.randomUUID();
const serviceIds=services.map(s=>s.id);
const string=(minLength:number,maxLength:number)=>({type:'string',minLength,maxLength});
const id={type:'string',pattern:'^[A-Za-z0-9_-]{1,80}$'};
const taskDeadlineSchema={anyOf:[{type:'string',minLength:20,maxLength:35},{type:'null'}]};
const reportSchema={type:'object',additionalProperties:false,required:['title','description','address','lat','lng'],properties:{title:string(4,180),description:string(10,4000),address:string(4,240),lat:{type:'number',minimum:44.6,maximum:45.1},lng:{type:'number',minimum:65.2,maximum:65.8},service:{type:'string',enum:serviceIds}}};
function fail(statusCode:number,message:string):never {throw Object.assign(new Error(message),{statusCode});}
function role(request:FastifyRequest,store:Store):Role { return actor(request,store).role; }
function assertText(...values:string[]) {if(values.some(value=>!value.trim()))fail(400,'Текстовые поля не могут состоять только из пробелов.');}
/** Strict calendar validation before Date.parse, which otherwise normalizes impossible dates such as February 30. */
function taskDeadline(value:string|null):string|null {
 if(value===null)return null;
 const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
 if(!parts)fail(400,'Укажите дату и время срока с часовым поясом.');
 const [,yearPart,monthPart,dayPart,hourPart,minutePart,secondPart,,zone]=parts;
 const year=Number(yearPart),month=Number(monthPart),day=Number(dayPart),hour=Number(hourPart),minute=Number(minutePart),second=Number(secondPart);
 const leap=year%4===0&&(year%100!==0||year%400===0);
 const days=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31];
 if(year<1||month<1||month>12||day<1||day>days[month-1]||hour>23||minute>59||second>59)fail(400,'Укажите существующую дату и корректное время срока.');
 if(zone!=='Z'&&(Number(zone.slice(1,3))>23||Number(zone.slice(4,6))>59))fail(400,'Некорректный часовой пояс срока.');
 const timestamp=Date.parse(value);
 if(!Number.isFinite(timestamp))fail(400,'Укажите корректный срок задания.');
 const canonical=new Date(timestamp).toISOString();
 if(canonical.length!==24||canonical.startsWith('0000'))fail(400,'Дата срока выходит за допустимый календарный диапазон.');
 return canonical;
}


export function registerCoreRoutes(app:FastifyInstance,store:Store) {
 app.get('/api/health',async()=>({ok:true,name:'One Standart',mode:'demo',analysisProvider:'rules'}));
 app.get('/api/state',async()=>store.state());
 app.post<{Body:ReportInput}>('/api/triage',{schema:{body:reportSchema}},async request=>{
  permit(request,store,'reports.create');
  assertText(request.body.title,request.body.description,request.body.address);
  return triage(request.body,store.all<Incident>('incidents'));
 });
 app.post<{Body:ReportInput}>('/api/reports',{schema:{body:reportSchema}},async(request,reply)=>{
  permit(request,store,'reports.create');
  const body=request.body;assertText(body.title,body.description,body.address);
  const analysis=triage(body,store.all<Incident>('incidents'));
  const report:Report={...body,title:body.title.trim(),description:body.description.trim(),address:body.address.trim(),service:analysis.service,id:randomUUID(),status:'new',incidentId:null,createdAt:new Date().toISOString(),analysis};
  store.transaction(()=>{store.put('reports',report);store.event(report.id,'report.created',role(request,store),'Обращение зарегистрировано. Демо-анализ по правилам сохранён.');});
  reply.status(201);return{report,analysis};
 });
 app.post<{Body:{reportId:string;existingIncidentId?:string;priority?:Priority;assetId?:string}}>('/api/incidents',{schema:{body:{type:'object',additionalProperties:false,required:['reportId'],properties:{reportId:id,existingIncidentId:id,priority:{type:'string',enum:['normal','high','critical']},assetId:id}}}},async(request,reply)=>{
  permit(request,store,'incidents.manage');
  const body=request.body;
  const incident=store.transaction(()=>{
   const report=store.get<Report>('reports',body.reportId);
   if(!report)fail(404,'Обращение не найдено.');
   if(report.status==='linked')fail(409,'Обращение уже связано с инцидентом.');
   let result:Incident;
   if(body.existingIncidentId) {
    const existing=store.get<Incident>('incidents',body.existingIncidentId);
    if(!existing)fail(404,'Инцидент не найден.');
    if(existing.status!=='open')fail(409,'Нельзя привязать обращение к закрытому инциденту.');
    if(existing.service!==report.service)fail(409,'Категории обращения и инцидента отличаются. Создайте отдельный инцидент.');
    result={...existing,updatedAt:new Date().toISOString()};
   } else {
    if(body.assetId&&!store.get<Asset>('assets',body.assetId))fail(404,'Городской объект не найден.');
    result={id:randomUUID(),title:report.title,description:report.description,address:report.address,lat:report.lat,lng:report.lng,service:report.service,priority:body.priority||report.analysis.priority,status:'open',assetId:body.assetId||null,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
   }
   store.put('incidents',result);
   store.put('reports',{...report,status:'linked',incidentId:result.id});
   if(result.assetId){const asset=store.get<Asset>('assets',result.assetId)!;store.put('assets',{...asset,status:'attention',updatedAt:new Date().toISOString()});}
   store.event(result.id,body.existingIncidentId?'report.linked':'incident.created','dispatcher',`${body.existingIncidentId?'Обращение объединено оператором':'Создан инцидент'}: ${report.title}`);
   return result;
  });
  reply.status(request.body.existingIncidentId?200:201);return{incident};
 });
 app.post<{Body:{incidentId:string;title:string;service:ServiceId;assignee?:string;assigneeId?:string;dueAt?:string|null}}>('/api/tasks',{schema:{body:{type:'object',additionalProperties:false,required:['incidentId','title','service'],anyOf:[{required:['assigneeId']},{required:['assignee']}],properties:{incidentId:id,title:string(4,180),service:{type:'string',enum:serviceIds},assignee:string(2,160),assigneeId:id,dueAt:taskDeadlineSchema}}}},async(request,reply)=>{
  permit(request,store,'tasks.assign');
  const body=request.body;assertText(body.title);
  const task=store.transaction(()=>{
   const incident=store.get<Incident>('incidents',body.incidentId);
   if(!incident)fail(404,'Инцидент не найден.');
   if(incident.status!=='open')fail(409,'Инцидент закрыт. Сначала верните задание в работу.');
   const assigned=assignment(store,body.service,body,!!actor(request,store).staff);
   const result:Task={...body,...assigned,...(body.dueAt===undefined?{}:{dueAt:taskDeadline(body.dueAt)}),title:body.title.trim(),id:randomUUID(),status:'assigned',completionNote:'',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
   store.put('tasks',result);store.event(result.id,'task.assigned','dispatcher',`${result.title}. Исполнитель: ${result.assignee}${result.dueAt?`. Срок: ${result.dueAt}`:''}`,auditIdentity(request,store));
   return result;
  });
  reply.status(201);return{task};
 });
 app.patch<{Params:{id:string};Body:{assigneeId:string}}>('/api/tasks/:id/assignment',{schema:{params:{type:'object',required:['id'],properties:{id},additionalProperties:false},body:{type:'object',required:['assigneeId'],properties:{assigneeId:id},additionalProperties:false}}},async request=>{
  permit(request,store,'tasks.assign');
  const task=store.transaction(()=>{
   const current=store.get<Task>('tasks',request.params.id);if(!current)fail(404,'Задание не найдено.');
   if(!['assigned','in_progress'].includes(current.status))fail(409,'Исполнителя можно сменить в назначенном задании или задании в работе.');
   const assigned=assignment(store,current.service,request.body,true);
   const result:Task={...current,...assigned,updatedAt:new Date().toISOString()};store.put('tasks',result);
   store.event(result.id,'task.reassigned','dispatcher',`Исполнитель: ${current.assignee} → ${result.assignee}.`,auditIdentity(request,store));return result;
  });return{task};
 });
 app.patch<{Params:{id:string};Body:{dueAt:string|null;reason:string}}>('/api/tasks/:id/schedule',{schema:{params:{type:'object',required:['id'],properties:{id},additionalProperties:false},body:{type:'object',required:['dueAt','reason'],properties:{dueAt:taskDeadlineSchema,reason:string(10,2000)},additionalProperties:false}}},async request=>{
  permit(request,store,'tasks.assign');
  const dueAt=taskDeadline(request.body.dueAt),reason=request.body.reason.trim();
  if(reason.replace(/\s/g,'').length<10)fail(400,'Укажите основание изменения срока: минимум 10 непробельных символов.');
  const task=store.transaction(()=>{
   const current=store.get<Task>('tasks',request.params.id);if(!current)fail(404,'Задание не найдено.');
   if(current.status!=='assigned'&&current.status!=='in_progress')fail(409,'Срок можно изменить у назначенного задания или задания в работе.');
   const result:Task={...current,dueAt,updatedAt:new Date().toISOString()};store.put('tasks',result);
   store.event(result.id,'task.scheduled','dispatcher',`Срок: ${current.dueAt||'не указан'} → ${dueAt||'не указан'}. Основание: ${reason}`,auditIdentity(request,store));
   return result;
  });return{task};
 });
 app.patch<{Params:{id:string};Body:{status:TaskStatus;completionNote?:string}}>('/api/tasks/:id',{schema:{params:{type:'object',required:['id'],properties:{id}},body:{type:'object',additionalProperties:false,required:['status'],properties:{status:{type:'string',enum:['assigned','in_progress','review','closed']},completionNote:string(0,4000)}}}},async request=>{
  permit(request,store,'tasks.execute','tasks.review');
  const task=store.transaction(()=>{
   const current=store.get<Task>('tasks',request.params.id);
   if(!current)fail(404,'Задание не найдено.');
   const next=request.body.status,currentActor=actor(request,store),actorRole=currentActor.role;
   if(actorRole==='crew'&&currentActor.staff&&current.assigneeId!==currentActor.staff.id)fail(403,current.assigneeId?'Задание назначено другому сотруднику.':'Сначала назначьте исполнителя из команды.');
   if(actorRole==='crew'&&current.assigneeId)assignment(store,current.service,current,true);
   const allowed=actorRole==='crew'?((current.status==='assigned'&&next==='in_progress')||(current.status==='in_progress'&&next==='review')):((current.status==='review'&&next==='closed')||((current.status==='review'||current.status==='closed')&&next==='in_progress'));
   if(!allowed)fail(409,'Недопустимый переход статуса для выбранной роли.');
   const note=request.body.completionNote?.trim();
   if((next==='review'||(actorRole==='dispatcher'&&next==='in_progress'))&&(!note||note.length<10))fail(400,next==='review'?'Добавьте отчёт о выполнении: минимум 10 символов.':'Укажите причину возврата в работу: минимум 10 символов.');
   if(current.planId&&current.status==='closed'&&next==='in_progress'&&store.all<Task>('tasks').some(item=>item.planId===current.planId&&item.id!==current.id&&item.status!=='closed'))fail(409,'У плана уже есть открытый наряд. Завершите его перед возвратом предыдущего.');
   let result:Task={...current,status:next,updatedAt:new Date().toISOString()};
   if(actorRole==='crew'&&next==='review'){
    result.completionNote=note!;
    // A new report starts a new review round; previous decisions remain in the audit history.
    delete result.reviewNote;delete result.returnNote;
   }else if(actorRole==='dispatcher'&&next==='closed')result.reviewNote=note||'';
   else if(actorRole==='dispatcher'&&next==='in_progress')result.returnNote=note!;
   store.put('tasks',result);result=refreshTaskRelations(store,result);
   const labels:Record<TaskStatus,string>={assigned:'Назначено',in_progress:'В работе',review:'На проверке',closed:'Проверено и закрыто'};
   store.event(result.id,`task.${next}`,actorRole,`${labels[next]}${note?': '+note:''}`,auditIdentity(request,store));
   return result;
  });
  return{task};
 });
}
