import {portable} from './mobile/mode';
import { services,roleLabels, type Role, type TaskStatus, type Priority, type ServiceId } from '../../../packages/domain/src/index';
export { services };
export const roleNames=roleLabels;
export const statusNames:Record<TaskStatus,string>={assigned:'Назначено',in_progress:'В работе',review:'На проверке',closed:'Выполнено'};
export const priorityNames:Record<Priority,string>={normal:'Обычный',high:'Высокий',critical:'Критический'};
export const serviceName=(id:ServiceId|string)=>services.find(s=>s.id===id)?.name||id;
export const formatDate=(value:string)=>new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Qyzylorda'}).format(new Date(value));
export const shortId=(id:string)=>id.length>12?id.slice(0,8).toUpperCase():id.toUpperCase();
export async function api<T>(path:string,role:Role,method='GET',body?:unknown,staffId?:string):Promise<T>{
 if(portable){const {portableRequest}=await import('./mobile/portable-api');return portableRequest<T>(path,role,method,body,staffId);}
 const headers:Record<string,string>={'Content-Type':'application/json','x-demo-role':role};
 if(staffId)headers['x-demo-staff-id']=staffId;
 const response=await fetch('/api'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json().catch(()=>({message:'Сервер вернул неожиданный ответ'}));
 if(!response.ok)throw Object.assign(new Error(data.message||data.error||'Не удалось выполнить действие'),{statusCode:response.status});
 return data as T;
}
