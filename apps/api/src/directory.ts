import type {FastifyInstance} from 'fastify';
import {isActiveStaff,services,type Department,type MaintenancePlan,type Organization,type Position,type StaffMember,type Task} from '../../../packages/domain/src/index.ts';
import type {Store,Table} from './store.ts';
import {assignment,fail,permit} from './access.ts';
import {directorySeed} from './directory-seed.ts';
const id={type:'string',pattern:'^[A-Za-z0-9_-]{1,80}$'},name={type:'string',minLength:2,maxLength:160},status={type:'string',enum:['active','inactive']};
const params={type:'object',required:['id'],properties:{id},additionalProperties:false};
const schemas={
 organizations:{name,status},
 departments:{name,organizationId:id,serviceIds:{type:'array',uniqueItems:true,items:{type:'string',enum:services.map(s=>s.id)},maxItems:12},status},
 positions:{name,status},
 staff:{fullName:name,organizationId:id,departmentId:id,positionId:id,role:{type:'string',enum:['dispatcher','crew','manager','admin']},status}
};
const required={organizations:['name'],departments:['name','organizationId','serviceIds'],positions:['name'],staff:['fullName','organizationId','departmentId','positionId','role']};
type DirectoryTable=keyof typeof schemas;
type DirectoryEntry=Organization|Department|Position|StaffMember;
const singular={organizations:'organization',departments:'department',positions:'position',staff:'staffMember'};
const labels={organizations:'Организация',departments:'Подразделение',positions:'Должность',staff:'Сотрудник'};
const normalized=(text:string)=>text.trim().replace(/\s+/g,' ').toLocaleLowerCase('ru');
function validate(store:Store,table:DirectoryTable,item:DirectoryEntry,previous?:DirectoryEntry){
 const state=store.state();
 const row=item as DirectoryEntry&Partial<StaffMember>&Partial<Department>;
 const display='fullName'in item?item.fullName:item.name;
 if(display.trim().length<2)fail(400,'Введите название или имя: минимум 2 символа.');
 const existing=store.all<DirectoryEntry>(table);
 if(table!=='staff'&&existing.some(other=>other.id!==item.id&&'name'in other&&normalized(other.name)===normalized(display)&&(table!=='departments'||(other as Department).organizationId===row.organizationId)))fail(409,'Запись с таким названием уже существует.');
 if(table==='departments'){
  const organization=state.organizations.find(o=>o.id===row.organizationId);
  if(!organization)fail(400,'Организация не найдена.');
  if(item.status==='active'&&organization.status!=='active')fail(409,'Организация неактивна.');
  if(previous&&(previous as Department).organizationId!==row.organizationId&&state.staff.some(member=>member.departmentId===item.id))fail(409,'Нельзя переместить подразделение с сотрудниками в другую организацию.');
 }
 if(table==='staff'){
  const org=state.organizations.find(o=>o.id===row.organizationId),department=state.departments.find(d=>d.id===row.departmentId),position=state.positions.find(p=>p.id===row.positionId);
  if(!org||!department||!position)fail(400,'Проверьте организацию, подразделение и должность сотрудника.');
  if(department.organizationId!==org.id)fail(400,'Подразделение относится к другой организации.');
  if(item.status==='active'&&(org.status!=='active'||department.status!=='active'||position.status!=='active'))fail(409,'Для активного сотрудника выберите действующие организацию, подразделение и должность.');
  if(previous&&((previous as StaffMember).organizationId!==row.organizationId||(previous as StaffMember).departmentId!==row.departmentId)&&(state.tasks.some(t=>t.assigneeId===item.id&&t.status!=='closed')||state.plans.some(p=>p.assigneeId===item.id&&p.status==='active')))fail(409,'Сначала переназначьте открытые задания и действующие планы сотрудника.');
 }
 if(item.status==='inactive'){
  if(table==='organizations'&&(state.departments.some(d=>d.organizationId===item.id&&d.status==='active')||state.staff.some(s=>s.organizationId===item.id&&s.status==='active')))fail(409,'Сначала перенесите или отключите активные подразделения и сотрудников.');
  if(table==='departments'&&state.staff.some(s=>s.departmentId===item.id&&s.status==='active'))fail(409,'В подразделении есть активные сотрудники.');
  if(table==='positions'&&state.staff.some(s=>s.positionId===item.id&&s.status==='active'))fail(409,'Эта должность используется активными сотрудниками.');
 }
}
function invalidAssignments(store:Store){
 const invalid=new Map<string,'task'|'plan'>();
 for(const task of store.all<Task>('tasks').filter(task=>task.status!=='closed'&&task.assigneeId)){
  try{assignment(store,task.service,task,true);}catch{invalid.set('task:'+task.id,'task');}
 }
 for(const plan of store.all<MaintenancePlan>('plans').filter(plan=>plan.status==='active'&&plan.assigneeId)){
  try{assignment(store,plan.service,plan,true);}catch{invalid.set('plan:'+plan.id,'plan');}
 }
 return invalid;
}
function ensureAssignments(store:Store,before:Map<string,'task'|'plan'>){
 // Existing invalid assignments may result from reopening archived work. Do not block creation of a replacement employee.
 for(const [id,kind]of invalidAssignments(store))if(!before.has(id))fail(409,kind==='task'?'Изменение затронет исполнителя открытого задания. Сначала переназначьте работу.':'Изменение затронет действующий план. Сначала смените исполнителя или приостановите план.');
}
export function registerDirectoryRoutes(app:FastifyInstance,store:Store){
 for(const table of Object.keys(schemas) as DirectoryTable[]){
  const createSchema={type:'object',additionalProperties:false,required:required[table],properties:schemas[table]};
  const updateSchema={type:'object',additionalProperties:false,minProperties:1,properties:schemas[table]};
  const save=(body:Record<string,unknown>,recordId?:string,actorStaff?:StaffMember)=>store.transaction(()=>{
   const previous=recordId?store.get<DirectoryEntry>(table,recordId):undefined;
   if(recordId&&!previous)fail(404,'Запись справочника не найдена.');
   const assignmentsBefore=invalidAssignments(store);
   const stateBefore=store.state(),hadAdmin=stateBefore.staff.some(member=>member.role==='admin'&&isActiveStaff(member,stateBefore));
   const now=new Date().toISOString();
   const item={...(previous||{id:crypto.randomUUID(),createdAt:now,status:'active'}),...body,updatedAt:now} as DirectoryEntry;
   if('name'in item)item.name=item.name.trim().replace(/\s+/g,' ');
   if('fullName'in item)item.fullName=item.fullName.trim().replace(/\s+/g,' ');
   validate(store,table,item,previous);
   store.put(table,item);
   const updated=store.state();
   if(hadAdmin&&!updated.staff.some(member=>member.role==='admin'&&isActiveStaff(member,updated)))fail(409,'В системе должен оставаться хотя бы один активный администратор.');
   ensureAssignments(store,assignmentsBefore);
   store.event(item.id,`${table}.${previous?'updated':'created'}`,'admin',`${labels[table]}: ${'fullName'in item?item.fullName:item.name}. ${previous?'Запись изменена.':'Запись создана.'}`,actorStaff?{actorId:actorStaff.id,actorName:actorStaff.fullName}:undefined);
   return{[singular[table]]:item};
  });
  app.post<{Body:Record<string,unknown>}>(`/api/${table}`,{schema:{body:createSchema}},async(request,reply)=>{const current=permit(request,store,'directory.manage');const result=save(request.body,undefined,current.staff);reply.status(201);return result;});
  app.patch<{Body:Record<string,unknown>;Params:{id:string}}>(`/api/${table}/:id`,{schema:{params,body:updateSchema}},async request=>{const current=permit(request,store,'directory.manage');return save(request.body,request.params.id,current.staff);});
 }
}
export function seedDirectory(store:Store){
 if(store.db.prepare("SELECT value FROM metadata WHERE key='directory-seed-version'").get())return;
 store.transaction(()=>{
  for(const [table,rows]of Object.entries(directorySeed()))for(const row of rows)if(!store.get(table as Table,row.id))store.put(table as Table,row);
  store.db.prepare("INSERT INTO metadata(key,value) VALUES('directory-seed-version','3')").run();
 });
}
