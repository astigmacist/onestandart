import type {FastifyRequest} from 'fastify';
import {hasPermission,isActiveStaff,roleLabels,type Permission,type Role,type ServiceId,type StaffMember,type Task} from '../../../packages/domain/src/index.ts';
import type {Store} from './store.ts';
export function fail(statusCode:number,message:string):never {throw Object.assign(new Error(message),{statusCode});}
type RequestHeaders={headers:FastifyRequest['headers']};
export function actor(request:RequestHeaders,store:Store):{role:Role;staff?:StaffMember}{
 const raw=request.headers['x-demo-role'],id=request.headers['x-demo-staff-id'];
 if(raw!==undefined&&(typeof raw!=='string'||!Object.hasOwn(roleLabels,raw)))fail(400,'Неизвестная демо-роль.');
 const role=(raw||'resident') as Role;
 if(id===undefined)return{role};
 if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(id))fail(400,'Некорректный профиль сотрудника.');
 const staff=store.get<StaffMember>('staff',id);
 if(!staff||!isActiveStaff(staff,store.state()))fail(403,'Профиль сотрудника недоступен. Выберите другой демо-профиль.');
 if(staff.role!==role)fail(403,'Роль профиля изменилась. Выберите профиль повторно.');
 return{role,staff};
}
export function permit(request:RequestHeaders,store:Store,...permissions:Permission[]){const current=actor(request,store);if(!permissions.some(permission=>hasPermission(current.role,permission)))fail(403,'Это действие недоступно для выбранной демо-роли.');return current;}
export function assignment(store:Store,service:ServiceId,body:{assigneeId?:string;assignee?:string},profileRequired=false):Pick<Task,'assignee'|'assigneeId'|'organizationId'|'departmentId'> {
 if(body.assigneeId){
  const member=store.get<StaffMember>('staff',body.assigneeId),state=store.state();
  if(!member||member.role!=='crew'||!isActiveStaff(member,state))fail(409,'Выберите действующего исполнителя из команды.');
  const department=state.departments.find(item=>item.id===member.departmentId)!;
  if(!department.serviceIds.includes(service))fail(409,'Подразделение исполнителя не обслуживает выбранное направление.');
  return {assigneeId:member.id,assignee:member.fullName,organizationId:member.organizationId,departmentId:member.departmentId};
 }
 if(profileRequired)fail(400,'Выберите исполнителя из команды.');
 if(!body.assignee||body.assignee.trim().length<2)fail(400,'Укажите исполнителя.');
 return {assignee:body.assignee.trim()};
}

export function auditIdentity(request:RequestHeaders,store:Store){const member=actor(request,store).staff;return member?{actorId:member.id,actorName:member.fullName}:{};}
