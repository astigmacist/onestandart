import type {FastifyInstance,FastifyRequest} from 'fastify';
const randomUUID=()=>globalThis.crypto.randomUUID();
import {services,type Asset,type AssetDependency,type AssetObservation,type Incident,type MaintenancePlan,type ModuleCase,type ModuleId,type Priority,type Role,type ServiceId,type Simulation,type Task} from '../../../packages/domain/src/index.ts';
import type {Store} from './store.ts';
import {refreshAsset} from './workflow.ts';
import {actor as resolveActor,assignment,permit,auditIdentity} from './access.ts';

const id={type:'string',pattern:'^[A-Za-z0-9_-]{1,80}$'};
const text=(minLength:number,maxLength:number)=>({type:'string',minLength,maxLength});
const params={type:'object',required:['id'],properties:{id}};
const moduleIds=['order','emergencies','construction'];
const priority={type:'string',enum:['normal','high','critical']};
const assetStatus={type:'string',enum:['normal','attention','maintenance']};
function fail(statusCode:number,message:string):never {throw Object.assign(new Error(message),{statusCode});}
const actor=(request:FastifyRequest,store:Store):Role=>resolveActor(request,store).role;
function clean(value:string,label:string,min=1){const result=value.trim();if(result.length<min)fail(400,`${label}: недостаточно содержательного текста.`);return result;}
function assetOrFail(store:Store,assetId:string):Asset {const asset=store.get<Asset>('assets',assetId);if(!asset)fail(404,'Городской объект не найден.');return asset;}
const objectSchema=(required:string[],properties:Record<string,unknown>)=>({type:'object',additionalProperties:false,required,properties});

/** Directed dependencies describe an explicit, manually entered model, not a hydraulic or safety forecast. */
export function traverseDependencies(sourceId:string,dependencies:AssetDependency[]) {
 const visited=new Set([sourceId]), affected:string[]=[], edges=new Set<string>(),queue=[sourceId];
 while(queue.length){
  const current=queue.shift()!;
  for(const dependency of dependencies.filter(link=>link.fromAssetId===current)) {
   edges.add(dependency.id);
   if(!visited.has(dependency.toAssetId)){visited.add(dependency.toAssetId);affected.push(dependency.toAssetId);queue.push(dependency.toAssetId);}
  }
 }
 return {affectedAssetIds:affected,dependencyIds:[...edges]};
}

export function registerEcosystemRoutes(app:FastifyInstance,store:Store) {
 app.post<{Body:{module:ModuleId;title:string;description:string;assetId:string;incidentId?:string;priority?:Priority}}>('/api/cases',{schema:{body:objectSchema(['module','title','description','assetId'],{module:{type:'string',enum:moduleIds},title:text(4,180),description:text(10,4000),assetId:id,incidentId:id,priority})}},async(request,reply)=>{
  permit(request,store,'cases.manage');
  const body=request.body,title=clean(body.title,'Название',4),description=clean(body.description,'Описание',10);
  const result=store.transaction(()=>{
   const asset=assetOrFail(store,body.assetId),now=new Date().toISOString();
   let incident:Incident;
   if(body.incidentId){
    const existing=store.get<Incident>('incidents',body.incidentId);
    if(!existing)fail(404,'Инцидент не найден.');
    if(existing.status!=='open')fail(409,'Выберите открытый инцидент.');
    if(existing.assetId&&existing.assetId!==asset.id)fail(409,'Инцидент относится к другому объекту.');
    if(store.all<ModuleCase>('cases').some(item=>item.incidentId===existing.id&&item.module===body.module))fail(409,'В этом модуле уже есть карточка данного инцидента.');
    incident={...existing,assetId:asset.id,updatedAt:now};
   }else{
    incident={id:randomUUID(),title,description,assetId:asset.id,service:asset.service,address:asset.address,lat:asset.lat,lng:asset.lng,priority:body.priority||'normal',status:'open',createdAt:now,updatedAt:now};
    store.event(incident.id,'incident.created','dispatcher',`Инцидент создан из модуля ${body.module}: ${title}`);
   }
   store.put('incidents',incident);
   const record:ModuleCase={id:randomUUID(),module:body.module,title,description,assetId:asset.id,incidentId:incident.id,status:'open',priority:body.priority||incident.priority,createdAt:now,updatedAt:now};
   store.put('cases',record);refreshAsset(store,asset.id);
   store.event(record.id,'case.created','dispatcher',`Создана карточка модуля. Общий инцидент: ${incident.id}. ${title}`);
   return record;
  });
  reply.status(201);return{case:result};
 });
 app.patch<{Params:{id:string};Body:{status:'active'|'resolved';note:string}}>('/api/cases/:id',{schema:{params,body:objectSchema(['status','note'],{status:{type:'string',enum:['active','resolved']},note:text(10,2000)})}},async request=>{
  permit(request,store,'cases.manage');const note=clean(request.body.note,'Основание решения',10);
  const result=store.transaction(()=>{
   const current=store.get<ModuleCase>('cases',request.params.id);if(!current)fail(404,'Карточка модуля не найдена.');
   const incident=store.get<Incident>('incidents',current.incidentId)!;
   if(request.body.status==='resolved'&&incident.status!=='resolved')fail(409,'Сначала выполните и примите все задания связанного инцидента.');
   if(request.body.status==='active'&&incident.status==='resolved')fail(409,'Для возобновления верните связанное задание в работу.');
   if(current.status===request.body.status)return current;
   const updated={...current,status:request.body.status,updatedAt:new Date().toISOString()};store.put('cases',updated);
   store.event(current.id,`case.${updated.status}`,'dispatcher',note);return updated;
  });return{case:result};
 });
 app.post<{Params:{id:string};Body:{status:Asset['status'];note:string;source:string}}>('/api/assets/:id/observations',{schema:{params,body:objectSchema(['status','note','source'],{status:assetStatus,note:text(10,2000),source:text(3,240)})}},async(request,reply)=>{
  permit(request,store,'assets.observe');const note=clean(request.body.note,'Наблюдение',10),source=clean(request.body.source,'Источник',3);
  const result=store.transaction(()=>{
   const asset=assetOrFail(store,request.params.id);
   const observation:AssetObservation={id:randomUUID(),assetId:asset.id,status:request.body.status,note,source,actor:actor(request,store),createdAt:new Date().toISOString()};
   store.put('observations',observation);refreshAsset(store,asset.id);
   store.event(asset.id,'asset.observed',actor(request,store),`${source}: ${note}`);
   return{observation,asset:store.get<Asset>('assets',asset.id)!};
  });reply.status(201);return result;
 });
 app.post<{Body:{fromAssetId:string;toAssetId:string;relation:AssetDependency['relation'];note:string}}>('/api/dependencies',{schema:{body:objectSchema(['fromAssetId','toAssetId','relation','note'],{fromAssetId:id,toAssetId:id,relation:{type:'string',enum:['supplies','drains','access']},note:text(4,500)})}},async(request,reply)=>{
  permit(request,store,'dependencies.manage');const body=request.body,note=clean(body.note,'Обоснование связи',4);
  const dependency=store.transaction(()=>{
   assetOrFail(store,body.fromAssetId);assetOrFail(store,body.toAssetId);
   if(body.fromAssetId===body.toAssetId)fail(400,'Объект нельзя связать с самим собой.');
   const existing=store.all<AssetDependency>('dependencies');
   if(existing.some(item=>item.fromAssetId===body.fromAssetId&&item.toAssetId===body.toAssetId))fail(409,'Такая направленная связь уже существует.');
   if(traverseDependencies(body.toAssetId,existing).affectedAssetIds.includes(body.fromAssetId))fail(409,'Связь образует цикл. В учебной модели допускаются только направленные цепочки.');
   const result:AssetDependency={...body,note,id:randomUUID(),createdAt:new Date().toISOString()};store.put('dependencies',result);
   store.event(body.fromAssetId,'dependency.created','dispatcher',`${body.relation}: ${body.toAssetId}. ${note}`);return result;
  });reply.status(201);return{dependency};
 });
 app.delete<{Params:{id:string}}>('/api/dependencies/:id',{schema:{params}},async request=>{
  permit(request,store,'dependencies.manage');
  store.transaction(()=>{const dependency=store.get<AssetDependency>('dependencies',request.params.id);if(!dependency)fail(404,'Связь не найдена.');store.remove('dependencies',dependency.id);store.event(dependency.fromAssetId,'dependency.removed','dispatcher',`Удалена связь с ${dependency.toAssetId}. ${dependency.note}`);});
  return{ok:true};
 });
 app.post<{Body:{assetId:string;scenario:'outage'}}>('/api/simulations',{schema:{body:objectSchema(['assetId','scenario'],{assetId:id,scenario:{type:'string',enum:['outage']}})}},async(request,reply)=>{
  permit(request,store,'simulations.run');
  const simulation=store.transaction(()=>{
   const asset=assetOrFail(store,request.body.assetId);
   const graph=traverseDependencies(asset.id,store.all<AssetDependency>('dependencies'));
   const result:Simulation={id:randomUUID(),assetId:asset.id,scenario:'outage',...graph,actor:actor(request,store),createdAt:new Date().toISOString(),assumptions:['Учебная проверка направленных зависимостей, внесённых вручную.','Показаны потенциально связанные объекты; вероятность, сила и время последствий не рассчитываются.','Состояние объектов и действующие задания не изменены. Это не прогноз ЧС и не команда городским службам.']};
   store.put('simulations',result);store.event(asset.id,'simulation.created',actor(request,store),`Учебный сценарий недоступности: ${graph.affectedAssetIds.length} связанных объектов.`);return result;
  });reply.status(201);return{simulation};
 });
 app.post<{Body:{title:string;assetId:string;service:ServiceId;assignee?:string;assigneeId?:string;dueAt:string;intervalDays:number}}>('/api/plans',{schema:{body:{...objectSchema(['title','assetId','service','dueAt','intervalDays'],{title:text(4,180),assetId:id,service:{type:'string',enum:services.map(item=>item.id)},assignee:text(2,160),assigneeId:id,dueAt:{type:'string',format:'date-time'},intervalDays:{type:'integer',minimum:1,maximum:365}}),anyOf:[{required:['assigneeId']},{required:['assignee']}]}}},async(request,reply)=>{
  permit(request,store,'plans.manage');const body=request.body,title=clean(body.title,'Название',4);
  const plan=store.transaction(()=>{
   assetOrFail(store,body.assetId);const due=Date.parse(body.dueAt);if(!Number.isFinite(due))fail(400,'Укажите корректную дату.');
   const now=new Date().toISOString();
   const assigned=assignment(store,body.service,body,!!resolveActor(request,store).staff);
   const result:MaintenancePlan={...body,...assigned,title,dueAt:new Date(due).toISOString(),id:randomUUID(),status:'active',lastTaskId:null,createdAt:now,updatedAt:now};
   store.put('plans',result);store.event(result.id,'plan.created','dispatcher',`План обслуживания: ${title}. Период: ${body.intervalDays} дней.`,auditIdentity(request,store));return result;
  });reply.status(201);return{plan};
 });
 app.patch<{Params:{id:string};Body:{status?:'active'|'paused';assigneeId?:string}}>('/api/plans/:id',{schema:{params,body:{...objectSchema([],{status:{type:'string',enum:['active','paused']},assigneeId:id}),minProperties:1}}},async request=>{
  permit(request,store,'plans.manage');
  const plan=store.transaction(()=>{
   const current=store.get<MaintenancePlan>('plans',request.params.id);if(!current)fail(404,'План не найден.');
   const assigned=request.body.assigneeId?assignment(store,current.service,request.body,true):{};
   const result:MaintenancePlan={...current,...assigned,status:request.body.status||current.status,updatedAt:new Date().toISOString()};
   if(result.status==='active')assignment(store,result.service,result,!!resolveActor(request,store).staff);
   store.put('plans',result);
   store.event(result.id,'plan.updated','dispatcher',request.body.assigneeId?`Исполнитель следующих нарядов: ${result.assignee}. Текущие задания не переназначены.`:result.status==='paused'?'План приостановлен. Уже созданные наряды остаются в работе.':'План возобновлён.',auditIdentity(request,store));return result;
  });return{plan};
 });
 app.post<{Params:{id:string}}>('/api/plans/:id/run',{schema:{params}},async(request,reply)=>{
  permit(request,store,'plans.manage');
  const result=store.transaction(()=>{
   const plan=store.get<MaintenancePlan>('plans',request.params.id);if(!plan)fail(404,'План не найден.');
   if(plan.status!=='active')fail(409,'План приостановлен.');
   if(Date.parse(plan.dueAt)>Date.now())fail(409,'Срок следующей плановой работы ещё не наступил.');
   if(store.all<Task>('tasks').some(task=>task.planId===plan.id&&task.status!=='closed'))fail(409,'По плану уже есть открытый наряд.');
   const assigned=assignment(store,plan.service,plan,!!resolveActor(request,store).staff);
   const now=new Date().toISOString();
   const task:Task={id:randomUUID(),incidentId:null,planId:plan.id,assetId:plan.assetId,scheduledFor:plan.dueAt,title:plan.title,service:plan.service,...assigned,status:'assigned',completionNote:'',createdAt:now,updatedAt:now};
   store.put('tasks',task);
   const updated={...plan,...assigned,lastTaskId:task.id,updatedAt:now};store.put('plans',updated);refreshAsset(store,plan.assetId);
   store.event(task.id,'task.assigned','dispatcher',`Плановый наряд: ${task.title}. Исполнитель: ${task.assignee}`,auditIdentity(request,store));
   store.event(plan.id,'plan.executed','dispatcher',`Создан наряд ${task.id} на срок ${plan.dueAt}.`,auditIdentity(request,store));
   return{task,plan:updated};
  });reply.status(201);return result;
 });
}

export function seedEcosystem(store:Store) {
 if(store.db.prepare("SELECT value FROM metadata WHERE key='ecosystem-seed-version'").get())return;
 store.transaction(()=>{
  const now=new Date().toISOString();
  const records:[ModuleId,string,string,string][]=[
   ['emergencies','incident-8','asset-8','Подтопление у пешеходного перехода'],
   ['order','incident-8','asset-8','Безопасный проход возле арыка'],
   ['construction','incident-6','asset-6','Осмотр и восстановление дворового оборудования']
  ];
  for(const [module,incidentId,assetId,title] of records){
   const incident=store.get<Incident>('incidents',incidentId);
   if(!incident||!store.get<Asset>('assets',assetId))continue;
   store.put<ModuleCase>('cases',{id:`case-demo-${module}`,module,incidentId,assetId,title,description:module==='emergencies'?'Учебный сценарий: проверить водоотведение и обеспечить безопасный проход. Оповещения в реальные службы не отправляются.':module==='order'?'Учебный осмотр: подтвердить опасное место, обозначить временный проход и связать действия с работами водоотведения.':'Учебный дефект: осмотреть оборудование и принять результат ремонта через общий процесс заданий.',priority:incident.priority,status:incident.status==='resolved'?'resolved':'active',createdAt:now,updatedAt:now});
  }
  const links:[string,string,AssetDependency['relation'],string][]=[['asset-8','asset-4','drains','Учебная связь: состояние водоотведения связано с доступностью участка дороги.'],['asset-4','asset-11','access','Учебная связь: доступ к остановке проходит через участок дороги.'],['asset-7','asset-10','supplies','Учебная связь водоснабжения жилого дома.']];
  links.forEach(([fromAssetId,toAssetId,relation,note],index)=>{if(store.get('assets',fromAssetId)&&store.get('assets',toAssetId))store.put<AssetDependency>('dependencies',{id:`dependency-demo-${index+1}`,fromAssetId,toAssetId,relation,note,createdAt:now});});
  const asset=store.get<Asset>('assets','asset-9');
  if(asset)store.put<MaintenancePlan>('plans',{id:'plan-demo-heating',title:'Плановый осмотр теплового узла',assetId:asset.id,service:'heating',assignee:'Учебная бригада «Жылу»',dueAt:new Date(Date.now()-3600000).toISOString(),intervalDays:7,status:'active',lastTaskId:null,createdAt:now,updatedAt:now});
  store.event('ecosystem','demo.ecosystem.seeded','manager','Добавлены учебные связи модулей, зависимости объектов и план обслуживания.');
  store.db.prepare("INSERT INTO metadata(key,value) VALUES('ecosystem-seed-version','2')").run();
 });
}
