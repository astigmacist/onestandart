import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Asset,GpsFix,Incident,Task,WasteCollection,WastePoint,WasteVehicle,VehicleLocation} from '../../../packages/domain/src/index.ts';
import type {Store} from './store.ts';
import {assignment,auditIdentity,fail,permit} from './access.ts';
import {refreshTaskRelations} from './workflow.ts';
import {wasteSeed} from './waste-seed.ts';

const id={type:'string',pattern:'^[A-Za-z0-9_-]{1,80}$'};
const text=(minLength:number,maxLength:number)=>({type:'string',minLength,maxLength});
const status={type:'string',enum:['active','inactive']};
const params={type:'object',required:['id'],properties:{id},additionalProperties:false};
const gpsSchema={type:'object',additionalProperties:false,required:['lat','lng','accuracy','capturedAt'],properties:{lat:{type:'number',minimum:-90,maximum:90},lng:{type:'number',minimum:-180,maximum:180},accuracy:{type:'number',minimum:0,maximum:100000},capturedAt:{type:'string',format:'date-time',maxLength:35}}};
const clean=(value:string,min=1)=>{const result=value.trim();if(result.replace(/\s/g,'').length<min)fail(400,'Заполните текстовое поле содержательным текстом.');return result;};
const now=()=>new Date().toISOString();
const uid=()=>globalThis.crypto.randomUUID();

export function seedWaste(store:Store){
 if(store.db.prepare("SELECT value FROM metadata WHERE key='waste-seed-version'").get())return;
 store.transaction(()=>{
  const initial=wasteSeed(store.all<Asset>('assets'));
  for(const table of ['wastePoints','wasteVehicles','wasteCollections','vehicleLocations'] as const)for(const row of initial[table])if(!store.get(table,row.id))store.put(table,row);
  store.db.prepare("INSERT INTO metadata(key,value) VALUES('waste-seed-version','1')").run();
 });
}

function wasteCrew(request:FastifyRequest,store:Store){
 const current=permit(request,store,'waste.collect');
 if(!current.staff)fail(403,'Выберите профиль сотрудника службы вывоза мусора.');
 assignment(store,'waste',{assigneeId:current.staff.id},true);
 return current.staff;
}
function activeVehicle(store:Store,vehicleId:string){
 const vehicle=store.get<WasteVehicle>('wasteVehicles',vehicleId);
 if(!vehicle)fail(404,'Мусоровоз не найден.');
 if(vehicle.status!=='active')fail(409,'Мусоровоз выведен из работы. Выберите действующий.');
 return vehicle;
}
function validateGps(gps:GpsFix):GpsFix{
 const time=Date.parse(gps.capturedAt),age=Date.now()-time;
 if(!Number.isFinite(time)||age>300000||age< -30000)fail(400,'Получите свежие координаты: запись должна быть не старше пяти минут.');
 return {...gps,capturedAt:new Date(time).toISOString()};
}
function canonicalGps(gps:GpsFix):GpsFix{
 const timestamp=Date.parse(gps.capturedAt);
 if(!Number.isFinite(timestamp))fail(400,'Некорректное время получения координат.');
 return {lat:gps.lat,lng:gps.lng,accuracy:gps.accuracy,capturedAt:new Date(timestamp).toISOString()};
}
export function distanceMeters(a:Pick<GpsFix,'lat'|'lng'>,b:Pick<GpsFix,'lat'|'lng'>):number{
 const rad=Math.PI/180,dLat=(b.lat-a.lat)*rad,dLng=(b.lng-a.lng)*rad;
 const h=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLng/2)**2;
 return Math.round(6371000*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h))));
}
function recordLocation(store:Store,vehicle:WasteVehicle,member:{id:string;fullName:string},gps:GpsFix,collectionId?:string):VehicleLocation{
 const location:VehicleLocation={id:uid(),vehicleId:vehicle.id,vehicleName:vehicle.name,vehiclePlate:vehicle.plate,actorId:member.id,actorName:member.fullName,gps,createdAt:now(),...(collectionId?{collectionId}:{})};
 store.put('vehicleLocations',location);return location;
}
type PointInput={assetId?:string;name?:string;address?:string;lat?:number;lng?:number;kind:WastePoint['kind'];containerCount:number;scheduleNote:string};
type CollectionInput={requestId:string;pointId:string;vehicleId:string;outcome:WasteCollection['outcome'];note:string;confirmed:true;taskId?:string;gps?:GpsFix;gpsMissingReason?:string};
const outcomeLabels={collected:'Мусор вывезен',partial:'Вывезено частично',blocked:'Вывоз не выполнен'};

export function registerWasteRoutes(app:FastifyInstance,store:Store){
 app.get<{Params:{token:string}}>('/api/waste/points/resolve/:token',{schema:{params:{type:'object',required:['token'],properties:{token:id},additionalProperties:false}}},async request=>{
  const point=store.all<WastePoint>('wastePoints').find(item=>item.qrToken===request.params.token||item.code===request.params.token);
  if(!point)fail(404,'Площадка с таким QR-кодом не найдена.');
  return {point,asset:store.get<Asset>('assets',point.assetId)};
 });
 app.post<{Body:PointInput}>('/api/waste/points',{schema:{body:{type:'object',additionalProperties:false,required:['kind','containerCount','scheduleNote'],oneOf:[{required:['assetId'],not:{anyOf:[{required:['name']},{required:['address']},{required:['lat']},{required:['lng']}]}},{required:['name','address','lat','lng'],not:{required:['assetId']}}],properties:{assetId:id,name:text(3,180),address:text(4,240),lat:{type:'number',minimum:44.6,maximum:45.1},lng:{type:'number',minimum:65.2,maximum:65.8},kind:{type:'string',enum:['containers','dump']},containerCount:{type:'integer',minimum:0,maximum:1000},scheduleNote:text(0,500)}}}},async(request,reply)=>{
  permit(request,store,'waste.manage');
  const result=store.transaction(()=>{
   const body=request.body,stamp=now();
   if(body.kind==='containers'&&body.containerCount<1)fail(400,'Укажите число контейнеров на площадке.');
   if(body.kind==='dump'&&body.containerCount!==0)fail(400,'Для места скопления отходов число контейнеров равно нулю.');
   let asset:Asset;
   if(body.assetId){const existing=store.get<Asset>('assets',body.assetId);if(!existing)fail(404,'Городской объект не найден.');if(existing.service!=='waste')fail(409,'Выберите объект службы вывоза мусора.');asset=existing;}
   else asset={id:uid(),name:clean(body.name!,3),address:clean(body.address!,4),lat:body.lat!,lng:body.lng!,service:'waste',status:'normal',updatedAt:stamp};
   const points=store.all<WastePoint>('wastePoints');
   if(points.some(point=>point.assetId===asset.id))fail(409,'Для этого объекта уже есть QR-код.');
   let serial=points.length+1;while(points.some(point=>point.code==='WST-'+String(serial).padStart(3,'0')))serial++;
   const point:WastePoint={id:uid(),assetId:asset.id,code:'WST-'+String(serial).padStart(3,'0'),qrToken:'waste_'+uid(),kind:body.kind,containerCount:body.containerCount,scheduleNote:body.scheduleNote.trim(),status:'active',createdAt:stamp,updatedAt:stamp};
   store.put('assets',asset);store.put('wastePoints',point);store.event(point.id,'waste.point.created','dispatcher',`${point.code}: ${asset.name}.`,auditIdentity(request,store));return {point,asset};
  });reply.status(201);return result;
 });
 app.patch<{Params:{id:string};Body:Partial<Pick<WastePoint,'status'|'containerCount'|'scheduleNote'>>}>('/api/waste/points/:id',{schema:{params,body:{type:'object',additionalProperties:false,minProperties:1,properties:{status,containerCount:{type:'integer',minimum:0,maximum:1000},scheduleNote:text(0,500)}}}},async request=>{
  permit(request,store,'waste.manage');
  const point=store.transaction(()=>{const old=store.get<WastePoint>('wastePoints',request.params.id);if(!old)fail(404,'Площадка не найдена.');const updated:WastePoint={...old,...request.body,...(request.body.scheduleNote!==undefined?{scheduleNote:request.body.scheduleNote.trim()}:{}),updatedAt:now()};if(updated.kind==='containers'&&updated.containerCount<1||updated.kind==='dump'&&updated.containerCount!==0)fail(400,'Число контейнеров не соответствует типу площадки.');store.put('wastePoints',updated);store.event(old.id,'waste.point.updated','dispatcher',`Обновлена площадка ${old.code}.`,auditIdentity(request,store));return updated;});return {point};
 });
 app.post<{Body:{name:string;plate:string}}>('/api/waste/vehicles',{schema:{body:{type:'object',additionalProperties:false,required:['name','plate'],properties:{name:text(3,100),plate:text(2,24)}}}},async(request,reply)=>{
  permit(request,store,'waste.manage');const name=clean(request.body.name,3),plate=clean(request.body.plate,2).toUpperCase();
  const vehicle=store.transaction(()=>{if(store.all<WasteVehicle>('wasteVehicles').some(item=>item.plate.toUpperCase()===plate))fail(409,'Мусоровоз с таким номером уже зарегистрирован.');const stamp=now(),result:WasteVehicle={id:uid(),name,plate,status:'active',createdAt:stamp,updatedAt:stamp};store.put('wasteVehicles',result);store.event(result.id,'waste.vehicle.created','dispatcher',`${name}, ${plate}.`,auditIdentity(request,store));return result;});reply.status(201);return {vehicle};
 });
 app.patch<{Params:{id:string};Body:Partial<Pick<WasteVehicle,'name'|'plate'|'status'>>}>('/api/waste/vehicles/:id',{schema:{params,body:{type:'object',additionalProperties:false,minProperties:1,properties:{name:text(3,100),plate:text(2,24),status}}}},async request=>{
  permit(request,store,'waste.manage');const vehicle=store.transaction(()=>{const old=store.get<WasteVehicle>('wasteVehicles',request.params.id);if(!old)fail(404,'Мусоровоз не найден.');const next:WasteVehicle={...old,...request.body,name:request.body.name===undefined?old.name:clean(request.body.name,3),plate:request.body.plate===undefined?old.plate:clean(request.body.plate,2).toUpperCase(),updatedAt:now()};if(store.all<WasteVehicle>('wasteVehicles').some(item=>item.id!==old.id&&item.plate.toUpperCase()===next.plate))fail(409,'Мусоровоз с таким номером уже зарегистрирован.');store.put('wasteVehicles',next);store.event(old.id,'waste.vehicle.updated','dispatcher',`${next.name}, ${next.plate}: данные обновлены.`,auditIdentity(request,store));return next;});return {vehicle};
 });
 app.post<{Params:{id:string};Body:{gps:GpsFix}}>('/api/waste/vehicles/:id/location',{schema:{params,body:{type:'object',additionalProperties:false,required:['gps'],properties:{gps:gpsSchema}}}},async(request,reply)=>{
  const member=wasteCrew(request,store),gps=validateGps(request.body.gps);
  const location=store.transaction(()=>{const vehicle=activeVehicle(store,request.params.id),result=recordLocation(store,vehicle,member,gps);store.event(vehicle.id,'waste.vehicle.location','crew','Переданы координаты мусоровоза.',{actorId:member.id,actorName:member.fullName});return result;});reply.status(201);return {location};
 });
 app.post<{Body:CollectionInput}>('/api/waste/collections',{schema:{body:{type:'object',additionalProperties:false,required:['requestId','pointId','vehicleId','outcome','note','confirmed'],oneOf:[{required:['gps'],not:{required:['gpsMissingReason']}},{required:['gpsMissingReason'],not:{required:['gps']}}],properties:{requestId:id,pointId:id,vehicleId:id,outcome:{type:'string',enum:['collected','partial','blocked']},note:text(0,2000),confirmed:{const:true},taskId:id,gps:gpsSchema,gpsMissingReason:text(10,500)}}}},async(request,reply)=>{
  const member=wasteCrew(request,store),body=request.body,note=body.note.trim(),gpsMissingReason=body.gpsMissingReason===undefined?undefined:clean(body.gpsMissingReason,10);
  if(body.outcome!=='collected')clean(note,10);
  // Normalize timestamps for comparison, but freshness is checked only for a NEW operation.
  const gps=body.gps?canonicalGps(body.gps):undefined;
  let repeated=false;
  const collection=store.transaction(()=>{
   const previous=store.all<WasteCollection>('wasteCollections').find(item=>item.requestId===body.requestId);
   if(previous){
    if(previous.actorId!==member.id||previous.pointId!==body.pointId||previous.vehicleId!==body.vehicleId||previous.outcome!==body.outcome||previous.note!==note||previous.taskId!==(body.taskId||null)||JSON.stringify(previous.gps)!==JSON.stringify(gps)||previous.gpsMissingReason!==gpsMissingReason)fail(409,'Этот запрос уже использован для другой записи. Обновите карточку.');
    repeated=true;return previous;
   }
   if(gps)validateGps(gps);
   const point=store.get<WastePoint>('wastePoints',body.pointId);if(!point)fail(404,'Площадка не найдена.');if(point.status!=='active')fail(409,'Площадка выведена из обслуживания.');
   const asset=store.get<Asset>('assets',point.assetId);if(!asset||asset.service!=='waste')fail(409,'Городской объект площадки недоступен.');
   const vehicle=activeVehicle(store,body.vehicleId);
   let task:Task|undefined;
   if(body.taskId){
    task=store.get<Task>('tasks',body.taskId);if(!task)fail(404,'Задание не найдено.');
    const incident=task.incidentId?store.get<Incident>('incidents',task.incidentId):undefined;
    if(task.service!=='waste'||(task.assetId||incident?.assetId)!==asset.id)fail(409,'Задание не относится к этой площадке.');
    if(task.assigneeId!==member.id)fail(403,'Задание назначено другому сотруднику.');
    if(task.status!=='assigned'&&task.status!=='in_progress')fail(409,'Задание уже передано на проверку или закрыто.');
   }
   const stamp=now(),result:WasteCollection={id:uid(),requestId:body.requestId,pointId:point.id,vehicleId:vehicle.id,actorId:member.id,pointName:asset.name,pointCode:point.code,address:asset.address,vehicleName:vehicle.name,vehiclePlate:vehicle.plate,actorName:member.fullName,outcome:body.outcome,note,taskId:task?.id||null,createdAt:stamp,...(gps?{gps,distanceMeters:distanceMeters(gps,asset)}:{gpsMissingReason})};
   store.put('wasteCollections',result);
   if(gps)recordLocation(store,vehicle,member,gps,result.id);
   const details=`${outcomeLabels[result.outcome]}: ${point.code}, ${vehicle.plate}.${note?' '+note:''}`;
   store.event(result.id,'waste.collection.recorded','crew',details,{actorId:member.id,actorName:member.fullName});
   if(task){
    const status=body.outcome==='collected'?'review':'in_progress';
    const updated:Task={...task,status,updatedAt:stamp,...(status==='review'?{completionNote:`${details} Запись вывоза: ${result.id}.`}:{})};
    if(status==='review'){delete updated.reviewNote;delete updated.returnNote;}
    store.put('tasks',updated);refreshTaskRelations(store,updated);store.event(task.id,`task.${status}`,'crew',`${details} Запись вывоза: ${result.id}.`,{actorId:member.id,actorName:member.fullName});
   }
   return result;
  });reply.status(repeated?200:201);return {collection};
 });
}
