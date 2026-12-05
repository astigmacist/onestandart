import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../src/app.ts';
import type {AppState,GpsFix,Role,Task,WasteCollection,WastePoint,WasteVehicle} from '../../../packages/domain/src/index.ts';

const dispatcher='staff-demo-dispatcher',crew='staff-demo-waste';
function requests(app:ReturnType<typeof createApp>){return (path:string,role:Role='dispatcher',method:'GET'|'POST'|'PATCH'='GET',payload?:unknown,staffId?:string)=>app.inject({method,url:'/api'+path,headers:{'x-demo-role':role,...(staffId?{'x-demo-staff-id':staffId}:{})},...(payload===undefined?{}:{payload:payload as object})});}
function gps(overrides:Partial<GpsFix>={}):GpsFix{return {lat:44.843,lng:65.487,accuracy:12,capturedAt:new Date().toISOString(),...overrides};}
const receipt=(requestId:string,extra:object={})=>({requestId,pointId:'waste-point-asset-1',vehicleId:'vehicle-demo-1',outcome:'collected',note:'',confirmed:true,gpsMissingReason:'Геолокация не разрешена на устройстве.',...extra});

test('QR lookup does not log a collection; points and fleet require dispatcher access and preserve QR identity',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const before=(await req('/state')).json<AppState>(),point=before.wastePoints.find(p=>p.assetId==='asset-1')!;
  assert.equal(before.wastePoints.length,3);assert.equal(before.wasteVehicles.length,2);
  assert.equal((await req('/waste/points/resolve/'+point.qrToken,'resident')).statusCode,200);
  assert.equal((await req('/waste/points/resolve/'+point.code,'resident')).json().point.id,point.id);
  assert.deepEqual((await req('/state')).json<AppState>(),before);
  const input={name:'Учебная новая площадка',address:'Учебный адрес, Кызылорда',lat:44.84,lng:65.49,kind:'containers',containerCount:3,scheduleNote:'По графику диспетчера'};
  for(const role of ['resident','crew','manager','admin'] as const)assert.equal((await req('/waste/points',role,'POST',input)).statusCode,403);
  const created=await req('/waste/points','dispatcher','POST',input,dispatcher);assert.equal(created.statusCode,201,created.body);const createdPoint=created.json().point as WastePoint;
  const after=(await req('/state')).json<AppState>();assert.equal(after.assets.find(a=>a.id===createdPoint.assetId)?.service,'waste');
  assert.equal((await req('/waste/points','dispatcher','POST',{assetId:createdPoint.assetId,kind:'containers',containerCount:3,scheduleNote:''},dispatcher)).statusCode,409);
  assert.equal((await req('/waste/points/'+createdPoint.id,'dispatcher','PATCH',{status:'inactive'},dispatcher)).statusCode,200);
  assert.equal((await req('/waste/points/resolve/'+createdPoint.qrToken,'resident')).json().point.qrToken,createdPoint.qrToken);
  assert.equal((await req('/waste/points/'+createdPoint.id,'dispatcher','PATCH',{qrToken:'replace'},dispatcher)).statusCode,400);
  assert.equal((await req('/waste/points','dispatcher','POST',{...input,kind:'dump'},dispatcher)).statusCode,400);
  const vehicle=(await req('/waste/vehicles','dispatcher','POST',{name:'Учебный мусоровоз 3',plate:'demo-03'},dispatcher)).json().vehicle as WasteVehicle;
  assert.equal(vehicle.plate,'DEMO-03');
  assert.equal((await req('/waste/vehicles','dispatcher','POST',{name:'Другой мусоровоз',plate:' DEMO-03 '},dispatcher)).statusCode,409);
 }finally{await app.close();}
});

test('collection receipts are profile-scoped, idempotent, immutable and do not close complaints before review',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const body=receipt('collection-retry');
  for(const role of ['resident','dispatcher','manager','admin'] as const)assert.equal((await req('/waste/collections',role,'POST',body)).statusCode,403);
  assert.equal((await req('/waste/collections','crew','POST',body)).statusCode,403);
  assert.equal((await req('/waste/collections','crew','POST',body,'staff-demo-roads')).statusCode,409);
  assert.equal((await req('/waste/collections','crew','POST',{...body,confirmed:false},crew)).statusCode,400);
  const {task}=(await req('/tasks','dispatcher','POST',{incidentId:'incident-1',title:'Вывезти мусор с учебной площадки',service:'waste',assigneeId:crew},dispatcher)).json() as {task:Task};
  const payload={...body,taskId:task.id},first=await req('/waste/collections','crew','POST',payload,crew);assert.equal(first.statusCode,201,first.body);const collection=first.json().collection as WasteCollection;
  const state=(await req('/state')).json<AppState>();
  assert.equal(collection.actorId,crew);assert.equal(collection.pointCode,'WST-001');assert.equal(collection.gps,undefined);
  assert.equal(state.tasks.find(t=>t.id===task.id)?.status,'review');assert.equal(state.incidents.find(i=>i.id==='incident-1')?.status,'open');
  assert.equal(state.wasteCollections.length,1);assert.equal(state.vehicleLocations.length,0);
  const replay=await req('/waste/collections','crew','POST',payload,crew);assert.equal(replay.statusCode,200);assert.deepEqual(replay.json().collection,collection);
  assert.deepEqual((await req('/state')).json<AppState>(),state);
  assert.equal((await req('/waste/collections','crew','POST',{...payload,note:'Изменённая запись'},crew)).statusCode,409);
  assert.equal((await req('/waste/collections/'+collection.id,'dispatcher','PATCH',{note:'Изменить'},dispatcher)).statusCode,404);
  await req('/waste/vehicles/vehicle-demo-1','dispatcher','PATCH',{name:'Новое имя мусоровоза',plate:'NEW-01'},dispatcher);
  assert.deepEqual((await req('/state')).json<AppState>().wasteCollections[0],collection);
  assert.equal((await req('/waste/collections','crew','POST',receipt('wrong-task',{taskId:'task-2'}),crew)).statusCode,409);
 }finally{await app.close();}
});

test('GPS records enforce fresh coordinates, retain accuracy and distance, and missing GPS needs a reason',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false}),req=requests(app);
 try{
  const base=receipt('gps-invalid');delete (base as {gpsMissingReason?:string}).gpsMissingReason;
  const before=(await req('/state')).json<AppState>();
  for(const fix of [gps({lat:91}),gps({accuracy:-1}),gps({capturedAt:new Date(Date.now()-360000).toISOString()}),gps({capturedAt:new Date(Date.now()+60000).toISOString()})]){
   assert.equal((await req('/waste/collections','crew','POST',{...base,gps:fix},crew)).statusCode,400);
   assert.equal((await req('/waste/vehicles/vehicle-demo-1/location','crew','POST',{gps:fix},crew)).statusCode,400);
  }
  assert.equal((await req('/waste/collections','crew','POST',base,crew)).statusCode,400);
  assert.equal((await req('/waste/collections','crew','POST',{...base,gpsMissingReason:'          '},crew)).statusCode,400);
  assert.deepEqual((await req('/state')).json<AppState>(),before);
  const fix=gps(),result=await req('/waste/collections','crew','POST',{...base,requestId:'gps-good',gps:fix},crew);assert.equal(result.statusCode,201,result.body);
  const collection=result.json().collection as WasteCollection;assert.equal(collection.distanceMeters,0);assert.equal(collection.gps?.accuracy,12);
  const state=(await req('/state')).json<AppState>();assert.equal(state.vehicleLocations.length,1);assert.equal(state.vehicleLocations[0].collectionId,collection.id);assert.equal(state.vehicleLocations[0].actorId,crew);
  const reordered={capturedAt:fix.capturedAt,accuracy:fix.accuracy,lng:fix.lng,lat:fix.lat};
  assert.equal((await req('/waste/collections','crew','POST',{...base,requestId:'gps-good',gps:reordered},crew)).statusCode,200);
  assert.equal((await req('/waste/vehicles/vehicle-demo-1/location','crew','POST',{gps:gps({lat:44.85})},crew)).statusCode,201);
  assert.equal((await req('/waste/vehicles/vehicle-demo-1/location','resident','POST',{gps:gps()})).statusCode,403);
  await req('/waste/vehicles/vehicle-demo-1','dispatcher','PATCH',{status:'inactive'},dispatcher);
  assert.equal((await req('/waste/collections','crew','POST',receipt('inactive'),crew)).statusCode,409);
  assert.equal((await req('/waste/vehicles/vehicle-demo-1/location','crew','POST',{gps:gps()},crew)).statusCode,409);
 }finally{await app.close();}
});

test('partial and blocked visits require notes and keep assigned work open; migration preserves old records',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'one-waste-')),path=join(directory,'state.sqlite');
 let app=createApp({dbPath:path,serveStatic:false}),req=requests(app);
 try{
  const {task}=(await req('/tasks','dispatcher','POST',{incidentId:'incident-1',title:'Вывезти мусор',service:'waste',assigneeId:crew},dispatcher)).json() as {task:Task};
  assert.equal((await req('/waste/collections','crew','POST',receipt('partial',{outcome:'partial',taskId:task.id,note:''}),crew)).statusCode,400);
  assert.equal((await req('/waste/collections','crew','POST',receipt('blocked',{outcome:'blocked',taskId:task.id,note:'Проезд к площадке перекрыт автомобилями.'}),crew)).statusCode,201);
  const before=(await req('/state')).json<AppState>();assert.equal(before.tasks.find(t=>t.id===task.id)?.status,'in_progress');
  await app.close();
  const db=new DatabaseSync(path);for(const table of ['wastePoints','wasteVehicles','wasteCollections','vehicleLocations'])db.exec('DROP TABLE '+table);db.exec("DELETE FROM metadata WHERE key='waste-seed-version'");db.close();
  app=createApp({dbPath:path,serveStatic:false});req=requests(app);const migrated=(await req('/state')).json<AppState>();
  for(const field of ['assets','reports','incidents','tasks','events','staff'] as const)assert.deepEqual(migrated[field],before[field]);
  assert.equal(migrated.wastePoints.length,3);assert.equal(migrated.wasteCollections.length,0);
  await app.close();app=createApp({dbPath:path,serveStatic:false});assert.deepEqual((await app.inject('/api/state')).json<AppState>(),migrated);
 }finally{await app.close();rmSync(directory,{recursive:true,force:true});}
});
