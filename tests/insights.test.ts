import test from 'node:test';
import assert from 'node:assert/strict';
import {services, type AppState, type Incident, type MaintenancePlan, type Report, type Task, type WasteCollection, type WastePoint} from '../packages/domain/src/index.ts';
import {buildInsights, collectionGpsNeedsCheck} from '../apps/web/src/insights.ts';

const now = Date.parse('2026-12-05T10:00:00.000Z');
const created = '2026-12-04T00:00:00.000Z';
const member = {id:'crew-a',fullName:'Исполнитель А',organizationId:'org',departmentId:'department',positionId:'position',role:'crew' as const,status:'active' as const,createdAt:created,updatedAt:created};
function state(): AppState {
  return {mode:'demo',services,reports:[],incidents:[],tasks:[],assets:[],events:[],cases:[],dependencies:[],observations:[],simulations:[],plans:[],wastePoints:[],wasteVehicles:[],wasteCollections:[],vehicleLocations:[],budgets:[],expenses:[],
    organizations:[{id:'org',name:'Организация',status:'active',createdAt:created,updatedAt:created}],
    departments:[{id:'department',organizationId:'org',name:'Вывоз',serviceIds:['waste'],status:'active',createdAt:created,updatedAt:created}],
    positions:[{id:'position',name:'Исполнитель',status:'active',createdAt:created,updatedAt:created}],staff:[{...member}]};
}
const task: Task = {id:'task',incidentId:null,title:'Вывезти мусор',service:'waste',assignee:'Исполнитель А',assigneeId:'crew-a',status:'in_progress',completionNote:'',dueAt:'2026-12-05T09:00:00.000Z',createdAt:created,updatedAt:created};
const plan: MaintenancePlan = {id:'plan',title:'Плановый вывоз',assetId:'asset',service:'waste',assignee:'Исполнитель А',assigneeId:'crew-a',dueAt:'2026-12-05T09:00:00.000Z',intervalDays:1,status:'active',lastTaskId:null,createdAt:created,updatedAt:created};
const incident: Incident = {id:'incident',title:'Переполненные контейнеры',description:'Описание',address:'улица Абай',lat:44.85,lng:65.5,service:'waste',priority:'normal',status:'open',assetId:'asset',createdAt:created,updatedAt:created};
const report: Report = {id:'report',title:'Переполненные контейнеры',description:'Описание',address:'улица Абай',lat:44.85,lng:65.5,service:'waste',status:'linked',incidentId:'incident',createdAt:created,analysis:{provider:'rules',service:'waste',priority:'normal',reason:'',duplicates:[]}};
const point: WastePoint = {id:'point',assetId:'asset',code:'QY-001',qrToken:'qr-token',kind:'containers',containerCount:4,scheduleNote:'',status:'active',createdAt:created,updatedAt:created};
const receipt: WasteCollection = {id:'receipt',requestId:'request',pointId:'point',vehicleId:'vehicle',actorId:'crew-a',actorName:'Исполнитель А',pointName:'Площадка Абай',pointCode:'QY-001',address:'улица Абай',vehicleName:'Мусоровоз',vehiclePlate:'123ABC',outcome:'blocked',note:'Проезд перекрыт ограждением.',taskId:null,createdAt:'2026-12-05T09:00:00.000Z',gps:{lat:44.85,lng:65.5,accuracy:20,capturedAt:'2026-12-05T08:59:00.000Z'},distanceMeters:500};

test('overdue work uses exact time, severity and active crew ownership without mutation', () => {
  const sample = state();
  sample.tasks = [task, {...task,id:'old',dueAt:'2026-12-03T10:00:00.000Z'}, {...task,id:'other',assigneeId:'crew-b'}, {...task,id:'closed',status:'closed'}, {...task,id:'on-time',dueAt:new Date(now).toISOString()}, {...task,id:'undated',dueAt:null}];
  const before = JSON.stringify(sample);
  const items = buildInsights(sample,{role:'crew',staffId:'crew-a',now});
  assert.deepEqual(items.map(item => item.id), ['task-overdue:old','task-overdue:task']);
  assert.equal(items[0].priority,'critical');
  assert.match(items[0].evidence,/2 дня/);
  assert.equal(items[1].priority,'high');
  assert.equal(JSON.stringify(sample),before);
  assert.equal(buildInsights(sample,{role:'crew',now}).length,0);
  assert.equal(buildInsights(sample,{role:'resident',now}).length,0);
  assert.equal(buildInsights(sample,{role:'admin',now}).length,0);
  sample.staff[0].status='inactive';
  assert.equal(buildInsights(sample,{role:'crew',staffId:'crew-a',now}).length,0);
});

test('maintenance reminders exclude paused, future and already launched plans', () => {
  const sample = state();
  sample.plans = [plan,{...plan,id:'paused',status:'paused'},{...plan,id:'future',dueAt:new Date(now+1).toISOString()},{...plan,id:'started'},{...plan,id:'past-closed',lastTaskId:'closed-task'}];
  sample.tasks = [{...task,id:'active-task',planId:'started',dueAt:null},{...task,id:'closed-task',planId:'past-closed',status:'closed',dueAt:null}];
  const ids = buildInsights(sample,{role:'dispatcher',now}).map(item=>item.id);
  assert.deepEqual(ids,['plan-due:past-closed','plan-due:plan']);
});

test('repeat signals use linked reports of open incidents and disappear after resolution', () => {
  const sample = state();
  sample.incidents = [incident];
  sample.reports = [report,{...report,id:'report-b'},{...report,id:'future',createdAt:new Date(now+1).toISOString()},{...report,id:'unlinked',incidentId:null,status:'new'}];
  let items = buildInsights(sample,{role:'manager',now});
  assert.equal(items.length,1);
  assert.match(items[0].evidence,/2 обращения/);
  assert.deepEqual(items[0].action,{kind:'incident',id:'incident',label:'Открыть инцидент'});
  sample.incidents[0].status='resolved';
  items = buildInsights(sample,{role:'manager',now});
  assert.equal(items.length,0);
});

test('GPS discrepancy accounts for accuracy and capture age, without treating a fix as live tracking', () => {
  assert.equal(collectionGpsNeedsCheck(receipt),true);
  assert.equal(collectionGpsNeedsCheck({...receipt,distanceMeters:200}),false);
  assert.equal(collectionGpsNeedsCheck({...receipt,distanceMeters:501,gps:{...receipt.gps!,accuracy:251}}),false);
  assert.equal(collectionGpsNeedsCheck({...receipt,distanceMeters:502,gps:{...receipt.gps!,accuracy:250}}),true);
  assert.equal(collectionGpsNeedsCheck({...receipt,gps:{...receipt.gps!,capturedAt:'2026-12-05T08:54:59.999Z'}}),false);
  assert.equal(collectionGpsNeedsCheck({...receipt,gps:{...receipt.gps!,capturedAt:'2026-12-05T09:00:30.001Z'}}),false);
  assert.equal(collectionGpsNeedsCheck({...receipt,gps:{...receipt.gps!,accuracy:NaN}}),false);
  assert.equal(collectionGpsNeedsCheck({...receipt,gps:undefined,gpsMissingReason:'Нет доступа к датчику.'}),false);
  const sample = state();sample.wastePoints=[point];sample.wasteCollections=[receipt];
  const items=buildInsights(sample,{role:'dispatcher',now});
  assert.equal(items.length,2);
  assert.match(items.find(item=>item.id==='waste-gps:point')!.evidence,/В записи от/);
  assert.ok(items.every(item=>item.action.id==='QY-001'));
  sample.wasteCollections.push({...receipt,id:'new',createdAt:'2026-12-05T09:30:00.000Z',outcome:'collected',distanceMeters:20,gps:{...receipt.gps!,capturedAt:'2026-12-05T09:29:00.000Z'}});
  assert.equal(buildInsights(sample,{role:'dispatcher',now}).length,0);
});

test('accepted waste work and inactive points do not produce redundant GPS alerts', () => {
  const sample = state();sample.wastePoints=[point];sample.tasks=[{...task,status:'closed'}];sample.wasteCollections=[{...receipt,outcome:'collected',taskId:'task'}];
  assert.equal(buildInsights(sample,{role:'dispatcher',now}).length,0);
  sample.wastePoints[0].status='inactive';sample.wasteCollections[0].taskId=null;
  assert.equal(buildInsights(sample,{role:'dispatcher',now}).length,0);
});

test('budget signals count reservations and agreed costs once, not drafts or rejected entries', () => {
  const sample = state();
  sample.budgets=[{id:'budget',service:'waste',year:2026,allocatedKzt:100000,createdById:'manager',createdByName:'Руководитель',createdAt:created,updatedAt:created}];
  const expense={id:'cost',taskId:'task',budgetId:'budget',service:'waste' as const,taskTitle:'Вывоз',category:'fuel' as const,description:'Топливо',reference:'',amountKzt:80000,status:'approved' as const,createdById:'crew-a',createdByName:'Исполнитель А',createdAt:created,updatedAt:created};
  sample.expenses=[expense,{...expense,id:'reserved',amountKzt:10000,status:'submitted'},{...expense,id:'draft',amountKzt:50000,status:'draft'},{...expense,id:'rejected',amountKzt:50000,status:'rejected'}];
  let items=buildInsights(sample,{role:'manager',now});
  assert.equal(items.length,1);
  assert.equal(items[0].priority,'high');
  assert.equal(items[0].rule,'Бюджет близок к лимиту');
  assert.match(items[0].evidence,/Доступно: 10.000 ₸/);
  sample.expenses[1].amountKzt=20000;
  items=buildInsights(sample,{role:'manager',now});
  assert.equal(items[0].priority,'critical');
  assert.equal(items[0].rule,'Лимит зарезервирован');
  sample.budgets[0].year=2025;
  assert.equal(buildInsights(sample,{role:'manager',now}).length,0);
  sample.budgets[0].year=2027;
  assert.equal(buildInsights(sample,{role:'manager',now:Date.parse('2026-12-31T19:00:00.000Z')}).length,1);
});

test('signal ranking is deterministic for unordered persisted records', () => {
  const sample=state();sample.tasks=[{...task,id:'b'},task,{...task,id:'a'}];sample.plans=[plan];sample.wastePoints=[point];sample.wasteCollections=[receipt];
  const first=buildInsights(sample,{role:'dispatcher',now});
  const reverse=structuredClone(sample);reverse.tasks.reverse();reverse.wasteCollections.reverse();
  assert.deepEqual(buildInsights(reverse,{role:'dispatcher',now}),first);
});
