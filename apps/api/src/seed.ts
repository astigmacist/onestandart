import { services,type Asset,type Incident,type Task,type Report,type TaskStatus } from '../../../packages/domain/src/index.ts';
import { Store } from './store.ts';
import {triage} from './triage.ts';
export function seed(store:Store) {
 if(store.db.prepare("SELECT value FROM metadata WHERE key='seed-version'").get()) return;
 const now=Date.now(),stamp=(hours=0)=>new Date(now-hours*3600000).toISOString();
 const names=['Контейнерная площадка','Пешеходная аллея','Линия освещения','Участок дороги','Сквер','Дворовая площадка','Водопроводный узел','Арык','Тепловой узел','Жилой дом','Автобусная остановка','Светофор'];
 const titles=['Переполнены контейнеры','Уборка пешеходной аллеи','Не работают три фонаря','Повреждение тротуара','Требуется полив деревьев','Повреждена скамейка','Сообщение об утечке воды','Засор арыка возле перехода'];
 store.transaction(()=>{
  services.forEach((service,i)=>store.put<Asset>('assets',{id:`asset-${i+1}`,name:`${names[i]} · ${String(i+1).padStart(2,'0')}`,service:service.id,address:`Учебный объект ${i+1}, Кызылорда`,lat:44.843+i*0.0019,lng:65.487+(i%4)*0.009,status:i<8?'attention':'normal',updatedAt:stamp()}));
  store.put<Asset>('assets',{id:'asset-waste-containers',name:'Контейнерная площадка · 02',service:'waste',address:'Учебная площадка у улицы Толе би, Кызылорда',lat:44.837,lng:65.502,status:'normal',updatedAt:stamp()});
  store.put<Asset>('assets',{id:'asset-waste-dump',name:'Место скопления отходов · 03',service:'waste',address:'Учебный участок у улицы Жибек Жолы, Кызылорда',lat:44.853,lng:65.482,status:'attention',updatedAt:stamp()});
  const statuses:TaskStatus[]=['assigned','in_progress','review','closed','assigned','in_progress'];
  titles.forEach((title,i)=>{
   const asset=store.get<Asset>('assets',`asset-${i+1}`)!;
   const incident:Incident={id:`incident-${i+1}`,title,description:`Учебная ситуация: ${title.toLowerCase()}. Данные созданы для демонстрации и не являются реальным обращением.`,service:asset.service,address:asset.address,lat:asset.lat,lng:asset.lng,priority:i===2||i===7?'high':'normal',status:i===3?'resolved':'open',assetId:asset.id,createdAt:stamp(2+i),updatedAt:stamp()};
   store.put('incidents',incident);
   if(i===3)store.put('assets',{...asset,status:'normal'});
   store.put<Report>('reports',{id:`report-${i+1}`,title,description:incident.description,address:asset.address,lat:asset.lat,lng:asset.lng,service:asset.service,status:'linked',incidentId:incident.id,createdAt:incident.createdAt,analysis:triage({...incident},[])});
   if(i<6)store.put<Task>('tasks',{id:`task-${i+1}`,incidentId:incident.id,title:titles[i],service:asset.service,assignee:['Бригада «Тазалық»','Бригада «Қала»','Бригада «Жарық»'][i%3],status:statuses[i],completionNote:statuses[i]==='review'||statuses[i]==='closed'?'Учебный отчёт: работы завершены, объект проверен исполнителем.':'',createdAt:stamp(2),updatedAt:stamp()});
  });
  const inputs=[
   {title:'Контейнер снова переполнен',description:'Возле учебной площадки скопился мусор, нужен вывоз.',address:'Учебный объект 1, Кызылорда',lat:44.8432,lng:65.4871,service:'waste' as const},
   {title:'Арық бітеліп қалды',description:'Мектепке жақын арықта су жиналып тұр. Арықты тексеріңіз.',address:'Учебный объект 8, Кызылорда',lat:44.8564,lng:65.5142,service:'drainage' as const},
   {title:'Шамдар жанбай тұр',description:'Осы жерде көше шамдары жанбайды, кешке жарық жоқ.',address:'Учебный объект 3, Кызылорда',lat:44.847,lng:65.5052,service:'lighting' as const}
  ];
  inputs.forEach((input,i)=>store.put<Report>('reports',{...input,id:`report-new-${i+1}`,createdAt:stamp(0.2*i),status:'new',incidentId:null,analysis:triage(input,store.all('incidents'))}));
  store.event('seed','demo.seeded','manager','Создан учебный набор. Объекты, обращения и бригады вымышлены.');
  store.db.prepare("INSERT INTO metadata(key,value) VALUES('seed-version','1')").run();
 });
}
