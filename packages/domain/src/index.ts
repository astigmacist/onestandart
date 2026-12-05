export type Role = 'resident' | 'dispatcher' | 'crew' | 'manager' | 'admin';
export const services = [
 {id:'waste',name:'Вывоз мусора',group:'Благоустройство'}, {id:'cleaning',name:'Уборка улиц',group:'Благоустройство'},
 {id:'lighting',name:'Уличное освещение',group:'Инфраструктура'}, {id:'roads',name:'Дороги и тротуары',group:'Инфраструктура'},
 {id:'greenery',name:'Озеленение',group:'Благоустройство'}, {id:'amenities',name:'Дворы и парки',group:'Благоустройство'},
 {id:'water',name:'Водоснабжение и канализация',group:'Инфраструктура'}, {id:'drainage',name:'Арыки и водоотведение',group:'Инфраструктура'},
 {id:'heating',name:'Тепловые сети',group:'Инфраструктура'}, {id:'housing',name:'Содержание домов',group:'Инфраструктура'},
 {id:'transport',name:'Общественный транспорт',group:'Мобильность'}, {id:'traffic',name:'Светофоры и знаки',group:'Мобильность'}
] as const;
export type ServiceId = typeof services[number]['id'];
export type Priority = 'normal' | 'high' | 'critical';
export type TaskStatus = 'assigned' | 'in_progress' | 'review' | 'closed';
export interface Analysis {provider:'rules';service:ServiceId;priority:Priority;reason:string;duplicates:{incidentId:string;score:number;reason:string}[]}
export interface Report {id:string;title:string;description:string;address:string;lat:number;lng:number;service:ServiceId;status:'new'|'linked';incidentId:string|null;createdAt:string;analysis:Analysis}
export interface Incident {id:string;title:string;description:string;address:string;lat:number;lng:number;service:ServiceId;priority:Priority;status:'open'|'resolved';assetId:string|null;createdAt:string;updatedAt:string}
export interface Task {id:string;incidentId:string|null;planId?:string;assetId?:string;scheduledFor?:string;scheduleAdvancedAt?:string;title:string;service:ServiceId;assignee:string;assigneeId?:string;organizationId?:string;departmentId?:string;status:TaskStatus;completionNote:string;reviewNote?:string;returnNote?:string;dueAt?:string|null;createdAt:string;updatedAt:string}
export interface Asset {id:string;name:string;service:ServiceId;address:string;lat:number;lng:number;status:'normal'|'attention'|'maintenance';updatedAt:string}
export interface AuditEvent {id:string;entityId:string;action:string;actor:Role;actorId?:string;actorName?:string;details:string;createdAt:string}
export interface AppState {mode:'demo';reports:Report[];incidents:Incident[];tasks:Task[];assets:Asset[];events:AuditEvent[];services:typeof services;cases:ModuleCase[];dependencies:AssetDependency[];observations:AssetObservation[];simulations:Simulation[];plans:MaintenancePlan[];organizations:Organization[];departments:Department[];positions:Position[];staff:StaffMember[]}

export type ModuleId = 'order' | 'emergencies' | 'construction';
export interface ModuleCase {
 id:string;module:ModuleId;title:string;description:string;assetId:string;incidentId:string;
 status:'open'|'active'|'resolved';priority:Priority;createdAt:string;updatedAt:string;
}
export interface AssetDependency {
 id:string;fromAssetId:string;toAssetId:string;relation:'supplies'|'drains'|'access';note:string;createdAt:string;
}
export interface AssetObservation {
 id:string;assetId:string;status:Asset['status'];note:string;source:string;actor:Role;createdAt:string;
}
export interface Simulation {
 id:string;assetId:string;scenario:'outage';affectedAssetIds:string[];dependencyIds:string[];
 assumptions:string[];createdAt:string;actor:Role;
}
export interface MaintenancePlan {
 id:string;title:string;assetId:string;service:ServiceId;assignee:string;assigneeId?:string;organizationId?:string;departmentId?:string;dueAt:string;intervalDays:number;
 status:'active'|'paused';lastTaskId:string|null;createdAt:string;updatedAt:string;
}

export type StaffRole = Exclude<Role,'resident'>;
export type DirectoryStatus = 'active'|'inactive';
interface DirectoryRecord {id:string;status:DirectoryStatus;createdAt:string;updatedAt:string}
export interface Organization extends DirectoryRecord {name:string}
export interface Department extends DirectoryRecord {organizationId:string;name:string;serviceIds:ServiceId[]}
export interface Position extends DirectoryRecord {name:string}
export interface StaffMember extends DirectoryRecord {fullName:string;organizationId:string;departmentId:string;positionId:string;role:StaffRole}
export const roleLabels:Record<Role,string>={resident:'Житель',dispatcher:'Диспетчер',crew:'Исполнитель',manager:'Руководитель',admin:'Администратор'};
export const permissionLabels={
 'reports.create':'Создание обращений','incidents.manage':'Обработка инцидентов',
 'tasks.assign':'Назначение заданий','tasks.execute':'Выполнение назначенных заданий','tasks.review':'Приёмка и возврат заданий',
 'cases.manage':'Ведение карточек модулей','assets.observe':'Наблюдения объектов','dependencies.manage':'Изменение связей объектов',
 'simulations.run':'Учебные сценарии','plans.manage':'Плановое обслуживание','directory.read':'Просмотр команды','directory.manage':'Изменение команды и структуры'
} as const;
export type Permission = keyof typeof permissionLabels;
export const rolePermissions:Record<Role,readonly Permission[]>={
 resident:['reports.create'],
 dispatcher:['reports.create','incidents.manage','tasks.assign','tasks.review','cases.manage','assets.observe','dependencies.manage','simulations.run','plans.manage','directory.read'],
 crew:['tasks.execute','directory.read'],
 manager:['simulations.run','directory.read'],
 admin:['directory.read','directory.manage']
};
export function hasPermission(role:Role,permission:Permission):boolean{return Object.hasOwn(rolePermissions,role)&&rolePermissions[role].includes(permission);}
export function isActiveStaff(member:StaffMember,state:Pick<AppState,'organizations'|'departments'|'positions'>):boolean {
 return member.status==='active'&&state.organizations.some(x=>x.id===member.organizationId&&x.status==='active')&&state.departments.some(x=>x.id===member.departmentId&&x.organizationId===member.organizationId&&x.status==='active')&&state.positions.some(x=>x.id===member.positionId&&x.status==='active');
}
export function eligibleAssignees(state:Pick<AppState,'staff'|'organizations'|'departments'|'positions'>,service:ServiceId):StaffMember[]{return state.staff.filter(member=>member.role==='crew'&&isActiveStaff(member,state)&&state.departments.some(x=>x.id===member.departmentId&&x.serviceIds.includes(service)));}
