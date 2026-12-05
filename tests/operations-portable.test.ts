import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../apps/api/src/app.ts';
import {createPortableClient} from '../apps/web/src/mobile/PortableClient.ts';
import type {AppState,Task} from '../packages/domain/src/index.ts';

test('portable deadlines and separated review notes match HTTP behavior and survive a new client',async()=>{
 const app=createApp({dbPath:':memory:',serveStatic:false});
 try{
  const seed=(await app.inject('/api/state')).json<AppState>();let saved:string|null=null;const storage={getItem:()=>saved,setItem:(_key:string,value:string)=>{saved=value}};
  let client=createPortableClient(seed,storage);
  const staff={dispatcher:'staff-demo-dispatcher',crew:'staff-demo-waste'} as const;
  const payload={incidentId:'incident-1',title:'Учебный осмотр площадки на устройстве',service:'waste',assigneeId:staff.crew,dueAt:'2026-12-05T11:20:00+05:00'};
  const portable=(await client.request<{task:Task}>('/tasks','dispatcher','POST',payload,staff.dispatcher)).task;
  const httpResponse=await app.inject({method:'POST',url:'/api/tasks',headers:{'x-demo-role':'dispatcher','x-demo-staff-id':staff.dispatcher},payload});assert.equal(httpResponse.statusCode,201);const http=httpResponse.json().task as Task;
  assert.equal(portable.dueAt,http.dueAt);
  for(const [role,status,note] of [['crew','in_progress',undefined],['crew','review','Исполнитель убрал отходы и проверил площадку.'],['dispatcher','closed','Диспетчер принял результат после осмотра.'],['dispatcher','in_progress','Нужно повторно проверить контейнер возле входа.'],['crew','review','Повторный осмотр контейнера завершён исполнителем.'],['dispatcher','closed',undefined]] as const){
   const updated=(await client.request<{task:Task}>('/tasks/'+portable.id,role,'PATCH',{status,completionNote:note},staff[role])).task;
   const response=await app.inject({method:'PATCH',url:'/api/tasks/'+http.id,headers:{'x-demo-role':role,'x-demo-staff-id':staff[role]},payload:{status,completionNote:note}});assert.equal(response.statusCode,200,response.body);const fromHttp=response.json().task as Task;
   for(const key of ['status','completionNote','reviewNote','returnNote','dueAt'] as const)assert.equal(updated[key],fromHttp[key],key);
  }
  await assert.rejects(()=>client.request('/tasks/'+portable.id+'/schedule','dispatcher','PATCH',{dueAt:null,reason:'Изменение после приёмки запрещено.'},staff.dispatcher),/Срок можно/);
  await client.request('/tasks/'+portable.id,'dispatcher','PATCH',{status:'in_progress',completionNote:'Проверка повторно открыта для учебного примера.'},staff.dispatcher);
  const before=await client.request<AppState>('/state','resident');
  for(const dueAt of ['2026-02-30T10:00:00Z','2026-12-05T10:00:00'])await assert.rejects(()=>client.request('/tasks/'+portable.id+'/schedule','dispatcher','PATCH',{dueAt,reason:'Изменение срока после уточнения работ.'},staff.dispatcher),(error:unknown)=>!!error&&typeof error==='object'&&'statusCode'in error&&error.statusCode===400);
  await assert.rejects(()=>client.request('/tasks/'+portable.id+'/schedule','crew','PATCH',{dueAt:null,reason:'Исполнитель не меняет сроки самостоятельно.'},staff.crew),/недоступно/);
  assert.deepEqual(await client.request<AppState>('/state','resident'),before);
  const scheduled=(await client.request<{task:Task}>('/tasks/'+portable.id+'/schedule','dispatcher','PATCH',{dueAt:'2026-12-04T13:30:00+05:00',reason:'Срок перенесён после повторного осмотра.'},staff.dispatcher)).task;
  assert.equal(scheduled.dueAt,'2026-12-04T08:30:00.000Z');
  client=createPortableClient(seed,storage);const restored=await client.request<AppState>('/state','resident');assert.deepEqual(restored.tasks.find(task=>task.id===portable.id),scheduled);
  assert.equal(restored.events.some(event=>event.entityId===portable.id&&event.action==='task.scheduled'&&event.actorId===staff.dispatcher),true);
 }finally{await app.close();}
});
