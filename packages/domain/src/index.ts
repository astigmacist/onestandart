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
export interface AppState {mode:'demo';reports:Report[];incidents:Incident[];tasks:Task[];assets:Asset[];events:AuditEvent[];services:typeof services;cases:ModuleCase[];dependencies:AssetDependency[];observations:AssetObservation[];simulations:Simulation[];plans:MaintenancePlan[];organizations:Organization[];departments:Department[];positions:Position[];staff:StaffMember[];wastePoints:WastePoint[];wasteVehicles:WasteVehicle[];wasteCollections:WasteCollection[];vehicleLocations:VehicleLocation[];budgets:Budget[];expenses:WorkExpense[]}

export interface GpsFix {lat:number;lng:number;accuracy:number;capturedAt:string}
export interface WastePoint {id:string;assetId:string;code:string;qrToken:string;kind:'containers'|'dump';containerCount:number;scheduleNote:string;status:'active'|'inactive';createdAt:string;updatedAt:string}
export interface WasteVehicle {id:string;name:string;plate:string;status:'active'|'inactive';createdAt:string;updatedAt:string}
/** A receipt records what a crew reported; acceptance of a related task stays a dispatcher action. */
export interface WasteCollection {id:string;requestId:string;pointId:string;vehicleId:string;actorId:string;pointName:string;pointCode:string;address:string;vehicleName:string;vehiclePlate:string;actorName:string;outcome:'collected'|'partial'|'blocked';note:string;taskId:string|null;createdAt:string;gps?:GpsFix;gpsMissingReason?:string;distanceMeters?:number}
export interface VehicleLocation {id:string;vehicleId:string;actorId:string;actorName:string;vehicleName:string;vehiclePlate:string;gps:GpsFix;createdAt:string;collectionId?:string}

/** Monetary amounts are integer whole Kazakhstan tenge; this is approval accounting, not bank payment data. */
export interface Budget {id:string;service:ServiceId;year:number;allocatedKzt:number;createdById:string;createdByName:string;createdAt:string;updatedAt:string}
export const expenseCategoryLabels={labor:'Работа сотрудников',materials:'Материалы',fuel:'Топливо',contractor:'Подрядчик',other:'Прочие затраты'} as const;
export const expenseStatusLabels={draft:'Черновик',submitted:'На согласовании',approved:'Согласовано',rejected:'Возвращено'} as const;
export interface WorkExpense {id:string;taskId:string;budgetId:string;service:ServiceId;taskTitle:string;category:keyof typeof expenseCategoryLabels;description:string;reference:string;amountKzt:number;status:keyof typeof expenseStatusLabels;createdById:string;createdByName:string;createdAt:string;updatedAt:string;submittedAt?:string;submissionId?:string;reviewedAt?:string;reviewedById?:string;reviewedByName?:string;reviewNote?:string}
export function budgetTotals(state:Pick<AppState,'budgets'|'expenses'>,budgetId:string){
 const allocatedKzt=state.budgets.find(item=>item.id===budgetId)?.allocatedKzt||0;
 const expenses=state.expenses.filter(item=>item.budgetId===budgetId);
 const submittedKzt=expenses.filter(item=>item.status==='submitted').reduce((sum,item)=>sum+item.amountKzt,0);
 const approvedKzt=expenses.filter(item=>item.status==='approved').reduce((sum,item)=>sum+item.amountKzt,0);
 return {allocatedKzt,submittedKzt,approvedKzt,availableKzt:allocatedKzt-submittedKzt-approvedKzt};
}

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
 'simulations.run':'Учебные сценарии','plans.manage':'Плановое обслуживание','directory.read':'Просмотр команды','directory.manage':'Изменение команды и структуры',
 'waste.manage':'Контейнерные площадки и мусоровозы','waste.collect':'Подтверждение вывоза и координаты мусоровоза',
 'finance.manage':'Лимиты и согласование затрат','finance.record':'Подготовка затрат по заданиям'
} as const;
export type Permission = keyof typeof permissionLabels;
export const rolePermissions:Record<Role,readonly Permission[]>={
 resident:['reports.create'],
 dispatcher:['reports.create','incidents.manage','tasks.assign','tasks.review','cases.manage','assets.observe','dependencies.manage','simulations.run','plans.manage','directory.read','waste.manage','finance.record'],
 crew:['tasks.execute','directory.read','waste.collect','finance.record'],
 manager:['simulations.run','directory.read','finance.manage'],
 admin:['directory.read','directory.manage']
};
export function hasPermission(role:Role,permission:Permission):boolean{return Object.hasOwn(rolePermissions,role)&&rolePermissions[role].includes(permission);}
export function isActiveStaff(member:StaffMember,state:Pick<AppState,'organizations'|'departments'|'positions'>):boolean {
 return member.status==='active'&&state.organizations.some(x=>x.id===member.organizationId&&x.status==='active')&&state.departments.some(x=>x.id===member.departmentId&&x.organizationId===member.organizationId&&x.status==='active')&&state.positions.some(x=>x.id===member.positionId&&x.status==='active');
}
export function eligibleAssignees(state:Pick<AppState,'staff'|'organizations'|'departments'|'positions'>,service:ServiceId):StaffMember[]{return state.staff.filter(member=>member.role==='crew'&&isActiveStaff(member,state)&&state.departments.some(x=>x.id===member.departmentId&&x.serviceIds.includes(service)));}
