import type {Asset, AssetObservation, Incident, MaintenancePlan, ModuleCase, Task} from '../../../packages/domain/src/index.ts';
import type {Store} from './store.ts';

export function refreshAsset(store:Store, assetId:string) {
 const asset=store.get<Asset>('assets',assetId);
 if(!asset)return;
 const openIncident=store.all<Incident>('incidents').some(item=>item.assetId===assetId&&item.status==='open');
 const activeWork=store.all<Task>('tasks').some(item=>item.assetId===assetId&&item.planId&&item.status!=='closed');
 const observation=store.all<AssetObservation>('observations').find(item=>item.assetId===assetId);
 const status:Asset['status']=openIncident?'attention':activeWork?'maintenance':observation?.status||'normal';
 store.put('assets',{...asset,status,updatedAt:new Date().toISOString()});
}

export function refreshIncident(store:Store, incidentId:string) {
 const incident=store.get<Incident>('incidents',incidentId);
 if(!incident)return;
 const tasks=store.all<Task>('tasks').filter(task=>task.incidentId===incidentId);
 const status:Incident['status']=tasks.length>0&&tasks.every(task=>task.status==='closed')?'resolved':'open';
 const now=new Date().toISOString();
 store.put('incidents',{...incident,status,updatedAt:now});
 for(const record of store.all<ModuleCase>('cases').filter(record=>record.incidentId===incidentId)) {
  const next:ModuleCase['status']=status==='resolved'?'resolved':record.status==='resolved'?'active':record.status;
  if(next!==record.status){store.put('cases',{...record,status:next,updatedAt:now});store.event(record.id,'case.synchronized','dispatcher',`Состояние обновлено по связанным заданиям: ${next==='resolved'?'работы приняты':'работа возобновлена'}.`);}
 }
 if(incident.assetId)refreshAsset(store,incident.assetId);
}

export function refreshTaskRelations(store:Store, task:Task):Task {
 if(task.incidentId)refreshIncident(store,task.incidentId);
 if(task.planId) {
  const plan=store.get<MaintenancePlan>('plans',task.planId);
  if(plan&&task.status==='closed'&&!task.scheduleAdvancedAt) {
   const interval=plan.intervalDays*86400000;
   let next=Date.parse(task.scheduledFor||plan.dueAt)+interval;
   if(next<=Date.now())next+=Math.floor((Date.now()-next)/interval+1)*interval;
   store.put('plans',{...plan,dueAt:new Date(next).toISOString(),updatedAt:new Date().toISOString()});
   task={...task,scheduleAdvancedAt:new Date().toISOString()};
   store.put('tasks',task);
   store.event(plan.id,'plan.rescheduled','dispatcher',`Плановая работа принята. Следующий срок: ${new Date(next).toISOString()}.`);
  }
  if(task.assetId)refreshAsset(store,task.assetId);
 }
 return task;
}
