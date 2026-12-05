import {services,type AppState,type Position,type ServiceId,type StaffMember} from '../../../packages/domain/src/index.ts';
/** Synthetic directory shared by SQLite and the on-device v2-to-v3 migration. */
export function directorySeed(now=new Date().toISOString()):Pick<AppState,'organizations'|'departments'|'positions'|'staff'>{
 const base={status:'active' as const,createdAt:now,updatedAt:now},organizationId='org-demo-city';
 const organizations=[{...base,id:organizationId,name:'Учебная городская служба'}];
 const departments=[{...base,id:'department-demo-coordination',organizationId,name:'Координация',serviceIds:[] as ServiceId[]},...services.map(service=>({...base,id:'department-demo-'+service.id,organizationId,name:service.name,serviceIds:[service.id]}))];
 const titles:Record<string,string>={dispatcher:'Диспетчер',manager:'Руководитель службы',admin:'Администратор системы',worker:'Рабочий городской службы',electrician:'Электромонтёр',driver:'Водитель',plumber:'Слесарь',landscaper:'Озеленитель',road:'Дорожный рабочий',technician:'Техник'};
 const positions:Position[]=Object.entries(titles).map(([id,name])=>({...base,id:'position-demo-'+id,name}));
 const special:Partial<Record<ServiceId,string>>={lighting:'electrician',traffic:'electrician',water:'plumber',drainage:'plumber',heating:'plumber',transport:'driver',greenery:'landscaper',roads:'road',housing:'technician'};
 const staff:StaffMember[]=[
  ...(['dispatcher','manager','admin'] as const).map(role=>({...base,id:'staff-demo-'+role,fullName:{dispatcher:'Диспетчер учебной службы',manager:'Руководитель учебной службы',admin:'Администратор учебной системы'}[role],organizationId,departmentId:'department-demo-coordination',positionId:'position-demo-'+role,role})),
  ...services.map(service=>({...base,id:'staff-demo-'+service.id,fullName:'Исполнитель · '+service.name.toLowerCase(),organizationId,departmentId:'department-demo-'+service.id,positionId:'position-demo-'+(special[service.id]||'worker'),role:'crew' as const}))
 ];
 return {organizations,departments,positions,staff};
}
