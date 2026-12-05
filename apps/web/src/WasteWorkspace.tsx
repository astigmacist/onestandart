import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Check, ChevronRight, ClipboardList, FileText, LocateFixed, MapPin, Plus, QrCode, Search, Truck, X} from 'lucide-react';
import {eligibleAssignees, hasPermission, type AppState, type Asset, type GpsFix, type Role, type WasteCollection, type WastePoint, type WasteVehicle} from '../../../packages/domain/src/index';
import type {Mutate} from './Forms';
import {formatDate, shortId} from './data';
import {Modal, TaskBadge} from './ui';
import {cityLocalInput} from './time';
import {WasteQrCard, WasteScanner} from './WasteQr';
import {WasteMap} from './WasteMap';
import {getWastePosition} from './waste-gps';
import './waste.css';

type Context = {
 state: AppState; role: Role; staffId?: string; mutate: Mutate;
 openIncident: (id: string) => void; openAsset: (id: string) => void; openTask: (id: string) => void;
 initialPointCode?: string; onPointCodeConsumed?: () => void;
};
type Section = 'points' | 'journal' | 'vehicles';
const outcomeNames: Record<WasteCollection['outcome'], string> = {collected:'Вывезено', partial:'Вывезено частично', blocked:'Вывоз не выполнен'};
const kindNames: Record<WastePoint['kind'], string> = {containers:'Контейнерная площадка', dump:'Место скопления отходов'};
const outcomeClass = (outcome: WasteCollection['outcome']) => outcome === 'collected' ? 'closed' : outcome === 'partial' ? 'review' : 'high';
const normalize = (text: string) => text.trim().toLocaleLowerCase('ru');
const byNewest = <T extends {createdAt:string}>(a:T,b:T) => Date.parse(b.createdAt) - Date.parse(a.createdAt);

function useWasteAction(mutate: Mutate) {
 const mounted=useRef(true), pending=useRef(false);
 const [busy,setBusy]=useState(false), [error,setError]=useState('');
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 async function run(path:string,method:string,body:unknown,message:string,done?:(result:unknown)=>void) {
  if(pending.current)return;
  pending.current=true;setBusy(true);setError('');
  try {const result=await mutate(path,method,body,message);if(mounted.current)done?.(result)}
  catch(error){if(mounted.current)setError((error as Error).message)}
  finally{pending.current=false;if(mounted.current)setBusy(false)}
 }
 return {busy,error,run};
}
function ErrorText({error}:{error:string}){return error?<p className="form-error" role="alert">{error}</p>:null}
function Empty({children}:{children:string}){return <div className="waste-empty"><ClipboardList size={25}/><p>{children}</p></div>}
function GpsDetails({gps,distanceMeters}:{gps:GpsFix;distanceMeters?:number}){
 return <div className="waste-gps-details"><span><LocateFixed size={16}/>{gps.lat.toFixed(5)}, {gps.lng.toFixed(5)}</span><small>Точность ±{Math.round(gps.accuracy)} м · {formatDate(gps.capturedAt)}</small>{distanceMeters!==undefined&&<small>До площадки: {distanceMeters<1000?`${Math.round(distanceMeters)} м`:`${(distanceMeters/1000).toFixed(1)} км`}</small>}</div>;
}
function pointTasks(state:AppState,point:WastePoint,staffId?:string){return state.tasks.filter(task=>task.service==='waste'&&task.assigneeId===staffId&&['assigned','in_progress'].includes(task.status)&&(task.assetId===point.assetId||state.incidents.some(incident=>incident.id===task.incidentId&&incident.assetId===point.assetId)))}

export function WasteWorkspace(props:Context){
 const {state,role,staffId,initialPointCode}=props;
 const [section,setSection]=useState<Section>('points'), [query,setQuery]=useState(''), [kind,setKind]=useState('all'), [pointStatus,setPointStatus]=useState('active');
 const [selectedPointId,setSelectedPointId]=useState<string|null>(null), [selectedReceiptId,setSelectedReceiptId]=useState<string|null>(null);
 const [creatingPoint,setCreatingPoint]=useState(false), [creatingVehicle,setCreatingVehicle]=useState(false), [scanning,setScanning]=useState(false), [scanError,setScanError]=useState('');
 const [showMap,setShowMap]=useState(false), [mapVehicleId,setMapVehicleId]=useState<string|undefined>();
 const consumedCode=useRef('');
 const points=state.wastePoints||[], vehicles=state.wasteVehicles||[], collections=state.wasteCollections||[];
 const canManage=hasPermission(role,'waste.manage'), canCollect=role==='crew'&&!!staffId&&eligibleAssignees(state,'waste').some(member=>member.id===staffId);
 const selectedPoint=points.find(point=>point.id===selectedPointId), selectedReceipt=collections.find(item=>item.id===selectedReceiptId);
 const needle=normalize(query);
 const visiblePoints=points.filter(point=>{
  const asset=state.assets.find(item=>item.id===point.assetId);
  return (kind==='all'||point.kind===kind)&&(pointStatus==='all'||point.status===pointStatus)&&normalize(`${point.code} ${asset?.name||''} ${asset?.address||''}`).includes(needle);
 });
 function selectCode(code:string){
  const point=points.find(item=>item.qrToken===code.trim()||item.code.toUpperCase()===code.trim().toUpperCase());
  setScanning(false);setScanError('');
  if(!point){setScanError('Площадка с этим кодом не найдена. Проверьте код на табличке.');return}
  setSection('points');setSelectedPointId(point.id);
 }
 useEffect(()=>{
  if(!initialPointCode||consumedCode.current===initialPointCode)return;
  consumedCode.current=initialPointCode;
  const point=points.find(item=>item.qrToken===initialPointCode||item.code.toUpperCase()===initialPointCode.toUpperCase());
  if(point){setSection('points');setSelectedPointId(point.id)}else setScanError('Площадка из QR-кода не найдена в этой версии данных.');
  props.onPointCodeConsumed?.();
 },[initialPointCode,points]);
 function selectReceipt(id:string){setSelectedPointId(null);setSelectedReceiptId(id)}
 function navigate(next:Section){setSection(next);setQuery('');setScanError('');setMapVehicleId(undefined)}
 return <section className="waste-workspace" aria-label="Вывоз мусора">
  <div className="waste-heading"><div><h2>Вывоз мусора</h2><p>Площадки, мусоровозы и записи о вывозе.</p></div><div className="waste-actions"><button className="button secondary" onClick={()=>setShowMap(value=>!value)} aria-pressed={showMap}><MapPin size={17}/>{showMap?'Скрыть карту':'Карта'}</button><button className="button primary" onClick={()=>setScanning(true)}><QrCode size={18}/>Сканировать QR</button></div></div>
  <div className="waste-tabs" role="group" aria-label="Раздел вывоза мусора">{([['points','Площадки'],['journal','Журнал вывозов'],['vehicles','Мусоровозы']] as [Section,string][]).map(([value,label])=><button key={value} className={section===value?'active':''} aria-pressed={section===value} onClick={()=>navigate(value)}>{label}</button>)}</div>
  <ErrorText error={scanError}/>
  {showMap&&<div className="waste-map-panel"><WasteMap state={state} vehicleId={mapVehicleId} onSelectPoint={id=>setSelectedPointId(id)}/></div>}
  {section==='points'&&<>
   <div className="waste-toolbar"><label className="search-box"><Search size={17}/><input aria-label="Поиск площадок" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Адрес, название или код"/></label><label className="waste-filter"><span className="sr-only">Тип площадки</span><select aria-label="Тип площадки" value={kind} onChange={e=>setKind(e.target.value)}><option value="all">Все типы</option><option value="containers">Контейнерные площадки</option><option value="dump">Скопления отходов</option></select></label><label className="waste-filter"><span className="sr-only">Статус площадки</span><select aria-label="Статус площадки" value={pointStatus} onChange={e=>setPointStatus(e.target.value)}><option value="active">Действующие</option><option value="inactive">В архиве</option><option value="all">Все площадки</option></select></label>{canManage&&<button className="button secondary" onClick={()=>setCreatingPoint(true)}><Plus size={17}/>Площадка</button>}</div>
   <div className="panel waste-list">{visiblePoints.map(point=>{
    const asset=state.assets.find(item=>item.id===point.assetId),latest=collections.filter(item=>item.pointId===point.id).sort(byNewest)[0];
    const incidentIds=state.incidents.filter(item=>item.assetId===point.assetId&&item.status==='open').map(item=>item.id);
    const complaints=state.reports.filter(item=>item.incidentId&&incidentIds.includes(item.incidentId));
    return <button className="waste-point-row" key={point.id} onClick={()=>setSelectedPointId(point.id)}><span className="waste-row-icon"><QrCode size={21}/></span><span className="waste-row-main"><span className="waste-row-kicker">{point.code} · {kindNames[point.kind]}</span><strong>{asset?.name||point.code}</strong><span><MapPin size={13}/>{asset?.address||'Адрес не указан'}</span></span><span className="waste-row-status">{point.status==='inactive'?<span className="badge">В архиве</span>:latest?<><span className={`badge ${outcomeClass(latest.outcome)}`}>{outcomeNames[latest.outcome]}</span><small>{formatDate(latest.createdAt)}</small></>:<small>Вывозов пока нет</small>}{complaints.length>0&&<small className="waste-complaint-count">Обращений в работе: {complaints.length}</small>}</span><ChevronRight size={18} className="waste-chevron"/></button>;
   })}{!visiblePoints.length&&<Empty>Площадок по выбранным условиям нет.</Empty>}</div>
  </>}
  {section==='journal'&&<CollectionJournal collections={collections} vehicles={vehicles} onOpen={selectReceipt}/>}
  {section==='vehicles'&&<>
   <div className="waste-toolbar waste-vehicle-toolbar"><label className="search-box"><Search size={17}/><input aria-label="Поиск мусоровозов" placeholder="Название или номер" value={query} onChange={e=>setQuery(e.target.value)}/></label>{canManage&&<button className="button secondary" onClick={()=>setCreatingVehicle(true)}><Plus size={17}/>Мусоровоз</button>}</div>
   <div className="waste-vehicle-grid">{vehicles.filter(vehicle=>normalize(`${vehicle.name} ${vehicle.plate}`).includes(needle)).map(vehicle=><VehicleCard key={vehicle.id} vehicle={vehicle} state={state} mutate={props.mutate} canCollect={canCollect} canManage={canManage} onMap={()=>{setMapVehicleId(vehicle.id);setShowMap(true)}}/>)}{!vehicles.filter(vehicle=>normalize(`${vehicle.name} ${vehicle.plate}`).includes(needle)).length&&<Empty>Мусоровозы не найдены.</Empty>}</div>
  </>}
  {scanning&&<WasteScanner onScan={selectCode} onClose={()=>setScanning(false)}/>}
  {selectedPoint&&<PointDetail key={selectedPoint.id} {...props} point={selectedPoint} canCollect={canCollect} canManage={canManage} onClose={()=>setSelectedPointId(null)} onReceipt={selectReceipt}/>}
  {selectedReceipt&&<CollectionReceipt collection={selectedReceipt} state={state} onClose={()=>setSelectedReceiptId(null)} openTask={id=>{setSelectedReceiptId(null);props.openTask(id)}} onPoint={()=>{setSelectedReceiptId(null);setSelectedPointId(selectedReceipt.pointId)}}/>}
  {creatingPoint&&<PointCreate state={state} mutate={props.mutate} onClose={()=>setCreatingPoint(false)} onCreated={point=>{setCreatingPoint(false);setSelectedPointId(point.id)}}/>}
  {creatingVehicle&&<VehicleCreate mutate={props.mutate} onClose={()=>setCreatingVehicle(false)}/>}
 </section>;
}

function PointDetail(props:Context&{point:WastePoint;canCollect:boolean;canManage:boolean;onClose:()=>void;onReceipt:(id:string)=>void}){
 const {point,state,canCollect,canManage,mutate}=props;
 const [view,setView]=useState<'detail'|'qr'|'collect'|'edit'>('detail');
 const asset=state.assets.find(item=>item.id===point.assetId);
 const collections=state.wasteCollections.filter(item=>item.pointId===point.id).sort(byNewest);
 const incidents=state.incidents.filter(item=>item.assetId===point.assetId);
 const complaints=state.reports.filter(report=>incidents.some(incident=>incident.id===report.incidentId));
 if(!asset)return <Modal title="Площадка" onClose={props.onClose}><Empty>Городской объект этой площадки недоступен.</Empty></Modal>;
 return <Modal title={view==='collect'?'Запись о вывозе':view==='qr'?'QR-код площадки':view==='edit'?'Настройки площадки':'Площадка'} onClose={props.onClose} wide>
  {view!=='detail'&&<button className="text-button waste-back" onClick={()=>setView('detail')}>← К площадке</button>}
  <div className="detail-kicker">{point.code} · {kindNames[point.kind]}{point.status==='inactive'?' · В архиве':''}</div><h3 className="detail-title">{asset.name}</h3><p className="location-line"><MapPin size={16}/>{asset.address}</p>
  {view==='qr'?<WasteQrCard point={point} asset={asset}/>:view==='collect'?<CollectionForm state={state} point={point} asset={asset} staffId={props.staffId} mutate={mutate} onDone={item=>props.onReceipt(item.id)}/>:view==='edit'?<PointEdit point={point} mutate={mutate} onDone={()=>setView('detail')}/>:<>
   <div className="waste-point-meta">{point.kind==='containers'&&<span>Контейнеров: <strong>{point.containerCount}</strong></span>}{point.scheduleNote&&<span>{point.scheduleNote}</span>}</div>
   <div className="detail-actions waste-detail-actions">{canCollect&&point.status==='active'&&<button className="button primary" onClick={()=>setView('collect')}><Check size={17}/>Отметить вывоз</button>}<button className="button secondary" onClick={()=>setView('qr')}><QrCode size={17}/>QR-код</button>{canManage&&<button className="text-button" onClick={()=>setView('edit')}>Настроить</button>}<button className="text-button" onClick={()=>{props.onClose();props.openAsset(asset.id)}}>Карточка объекта</button></div>
   <details className="waste-map-details"><summary>Площадка на карте</summary><WasteMap state={state} pointId={point.id}/></details>
   <section className="waste-detail-section"><div className="waste-section-head"><h3>Связанные обращения</h3><span className="count-chip">{complaints.length}</span></div>{complaints.length?complaints.map(report=>{const incident=incidents.find(item=>item.id===report.incidentId)!;return <button className="waste-related" key={report.id} onClick={()=>{props.onClose();props.openIncident(incident.id)}}><FileText size={17}/><span><strong>{report.title}</strong><small>{formatDate(report.createdAt)}</small></span><span className={`badge ${incident.status==='resolved'?'closed':'in_progress'}`}>{incident.status==='resolved'?'Решено':'В работе'}</span></button>}):<p className="muted">Связанных обращений нет.</p>}</section>
   <section className="waste-detail-section"><div className="waste-section-head"><h3>История вывозов</h3><span className="count-chip">{collections.length}</span></div>{collections.length?collections.slice(0,15).map(item=><button className="waste-related" key={item.id} onClick={()=>props.onReceipt(item.id)}><Truck size={18}/><span><strong>{item.vehiclePlate} · {item.actorName}</strong><small>{formatDate(item.createdAt)}</small></span><span className={`badge ${outcomeClass(item.outcome)}`}>{outcomeNames[item.outcome]}</span></button>):<p className="muted">Записей о вывозе пока нет.</p>}</section>
  </>}
 </Modal>;
}

function CollectionForm({state,point,asset,staffId,mutate,onDone}:{state:AppState;point:WastePoint;asset:Asset;staffId?:string;mutate:Mutate;onDone:(item:WasteCollection)=>void}){
 const action=useWasteAction(mutate),mounted=useRef(true),[requestId]=useState(()=>crypto.randomUUID());
 const [vehicleId,setVehicleId]=useState(''),[outcome,setOutcome]=useState<WasteCollection['outcome']>('collected'),[taskId,setTaskId]=useState('');
 const [note,setNote]=useState(''),[gps,setGps]=useState<GpsFix|undefined>(),[gpsMissingReason,setGpsMissingReason]=useState(''),[locating,setLocating]=useState(false),[gpsError,setGpsError]=useState('');
 const vehicles=state.wasteVehicles.filter(vehicle=>vehicle.status==='active'),tasks=pointTasks(state,point,staffId);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 async function locate(){setLocating(true);setGpsError('');try{const position=await getWastePosition();if(mounted.current){setGps(position);setGpsMissingReason('')}}catch(error){if(mounted.current)setGpsError((error as Error).message)}finally{if(mounted.current)setLocating(false)}}
 function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();if(!vehicleId||!state.wasteVehicles.some(item=>item.id===vehicleId&&item.status==='active'))return;void action.run('/waste/collections','POST',{requestId,pointId:point.id,vehicleId,outcome,note:note.trim(),confirmed:true,...(taskId?{taskId}:{}),...(gps?{gps}:{gpsMissingReason:gpsMissingReason.trim()})},'Запись о вывозе сохранена',result=>onDone((result as {collection:WasteCollection}).collection))}
 const distance=gps?Math.round(6371000*2*Math.asin(Math.sqrt(Math.sin((gps.lat-asset.lat)*Math.PI/360)**2+Math.cos(asset.lat*Math.PI/180)*Math.cos(gps.lat*Math.PI/180)*Math.sin((gps.lng-asset.lng)*Math.PI/360)**2))):undefined;
 return <form className="form-stack waste-collection-form" onSubmit={submit}>
  <fieldset disabled={action.busy} className="waste-fieldset">
   <label>Мусоровоз<select value={vehicleId} onChange={event=>setVehicleId(event.target.value)} required><option value="">Выберите мусоровоз</option>{vehicles.map(vehicle=><option key={vehicle.id} value={vehicle.id}>{vehicle.plate} · {vehicle.name}</option>)}</select>{!vehicles.length&&<span className="field-hint">Диспетчер должен добавить действующий мусоровоз.</span>}</label>
   <label>Результат<select value={outcome} onChange={event=>setOutcome(event.target.value as WasteCollection['outcome'])}>{Object.entries(outcomeNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
   <label>{outcome==='collected'?'Комментарий':'Что помешало вывозу'}<textarea rows={3} value={note} onChange={event=>setNote(event.target.value)} minLength={outcome==='collected'?0:10} maxLength={2000} required={outcome!=='collected'} placeholder={outcome==='collected'?'При необходимости':'Например, проезд к контейнерам перекрыт'}/></label>
   {tasks.length>0&&<label>Связанное задание<select value={taskId} onChange={event=>setTaskId(event.target.value)}><option value="">Без задания</option>{tasks.map(task=><option key={task.id} value={task.id}>{task.title}</option>)}</select>{taskId&&<span className="field-hint">{outcome==='collected'?'Задание будет передано диспетчеру на проверку.':'Задание останется в работе.'}</span>}</label>}
   <div className="waste-gps-field"><div className="waste-section-head"><strong>Координаты</strong><button type="button" className="text-button" disabled={locating} onClick={()=>void locate()}><LocateFixed size={16}/>{locating?'Определяем…':gps?'Обновить GPS':'Получить GPS'}</button></div>{gps?<><GpsDetails gps={gps} distanceMeters={distance}/><small className="field-hint">Координаты устройства сотрудника в момент отметки.</small>{gps.accuracy>200?<p className="waste-gps-warning" role="status">Низкая точность GPS. Повторите определение координат перед сохранением.</p>:distance!==undefined&&distance>Math.max(200,gps.accuracy*2)?<p className="waste-gps-warning" role="status">Устройство далеко от площадки. Проверьте выбранную площадку и GPS.</p>:null}<button type="button" className="text-button" onClick={()=>setGps(undefined)}>Продолжить без GPS</button></>:<label>Причина отсутствия GPS<textarea value={gpsMissingReason} onChange={event=>setGpsMissingReason(event.target.value)} required minLength={10} maxLength={500} rows={2} placeholder="Если GPS недоступен, укажите причину"/></label>}<ErrorText error={gpsError}/></div>
   <label className="waste-confirm"><input type="checkbox" required/><span>Подтверждаю указанный результат выезда.</span></label>
  </fieldset>
  <ErrorText error={action.error}/><button className="button primary full" disabled={action.busy||locating||!vehicles.length}>{action.busy?'Сохраняем…':'Сохранить запись'}</button>
 </form>;
}

function CollectionJournal({collections,vehicles,onOpen}:{collections:WasteCollection[];vehicles:WasteVehicle[];onOpen:(id:string)=>void}){
 const [query,setQuery]=useState(''),[outcome,setOutcome]=useState('all'),[vehicleId,setVehicleId]=useState('all'),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const needle=normalize(query),invalidRange=!!from&&!!to&&from>to;
 const items=collections.filter(item=>{const date=cityLocalInput(item.createdAt).slice(0,10);return !invalidRange&&(outcome==='all'||outcome===item.outcome)&&(vehicleId==='all'||vehicleId===item.vehicleId)&&(!from||date>=from)&&(!to||date<=to)&&normalize(`${item.id} ${item.pointCode} ${item.pointName} ${item.address} ${item.vehiclePlate} ${item.actorName}`).includes(needle)}).sort(byNewest);
 const filtered=!!query||outcome!=='all'||vehicleId!=='all'||!!from||!!to;
 return <>
  <div className="waste-toolbar waste-journal-toolbar"><label className="search-box"><Search size={17}/><input aria-label="Поиск записей о вывозе" placeholder="Площадка, адрес, номер или сотрудник" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="waste-filter"><select aria-label="Результат вывоза" value={outcome} onChange={e=>setOutcome(e.target.value)}><option value="all">Все результаты</option>{Object.entries(outcomeNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label></div>
  <details className="waste-filter-details"><summary>Фильтры журнала{(vehicleId!=='all'||from||to)?' · применены':''}</summary><div className="waste-advanced-filters"><label>Мусоровоз<select value={vehicleId} onChange={e=>setVehicleId(e.target.value)}><option value="all">Все мусоровозы</option>{vehicles.map(vehicle=><option key={vehicle.id} value={vehicle.id}>{vehicle.plate}</option>)}</select></label><label>С даты<input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label><label>По дату<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label></div></details>
  {filtered&&<div className="waste-results"><span>Найдено: {items.length}</span><button className="text-button" onClick={()=>{setQuery('');setOutcome('all');setVehicleId('all');setFrom('');setTo('')}}><X size={14}/>Сбросить фильтры</button></div>}<ErrorText error={invalidRange?'Дата начала должна быть не позже даты окончания.':''}/>
  <div className="panel waste-list">{items.map(item=><button className="waste-point-row waste-journal-row" key={item.id} onClick={()=>onOpen(item.id)}><span className="waste-row-icon"><ClipboardList size={20}/></span><span className="waste-row-main"><span className="waste-row-kicker">{item.pointCode} · {formatDate(item.createdAt)}</span><strong>{item.pointName}</strong><span>{item.vehiclePlate} · {item.actorName}</span></span><span className={`badge ${outcomeClass(item.outcome)}`}>{outcomeNames[item.outcome]}</span><ChevronRight size={18} className="waste-chevron"/></button>)}{!items.length&&<Empty>{collections.length?'Записей по выбранным условиям нет.':'Записей о вывозе пока нет.'}</Empty>}</div>
 </>;
}

function CollectionReceipt({collection:item,state,onClose,onPoint,openTask}:{collection:WasteCollection;state:AppState;onClose:()=>void;onPoint:()=>void;openTask:(id:string)=>void}){
 const task=state.tasks.find(task=>task.id===item.taskId);
 function download(){const rows=[`ONE STANDART · ЗАПИСЬ О ВЫВОЗЕ`, `№ ${item.id}`, `Дата: ${formatDate(item.createdAt)} (Кызылорда)`, `Площадка: ${item.pointCode} · ${item.pointName}`, `Адрес: ${item.address}`, `Мусоровоз: ${item.vehiclePlate} · ${item.vehicleName}`, `Сотрудник: ${item.actorName}`, `Результат: ${outcomeNames[item.outcome]}`,`Комментарий: ${item.note||'Не указан'}`,item.gps?`GPS: ${item.gps.lat}, ${item.gps.lng}; точность ±${Math.round(item.gps.accuracy)} м; ${formatDate(item.gps.capturedAt)}`:`Без GPS: ${item.gpsMissingReason||'Причина не указана'}`,item.distanceMeters!==undefined?`Расстояние до площадки: ${Math.round(item.distanceMeters)} м`:'',item.taskId?`Задание: ${item.taskId}`:'','Демонстрационная запись One Standart. Не фискальный чек.'].filter(Boolean);const url=URL.createObjectURL(new Blob([rows.join('\n')],{type:'text/plain;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=`One-Standart-${item.id}.txt`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 return <Modal title="Запись о вывозе" onClose={onClose} wide><article className="waste-receipt"><div className="waste-receipt-top"><span className="detail-kicker">№ {shortId(item.id)}</span><span className={`badge ${outcomeClass(item.outcome)}`}>{outcomeNames[item.outcome]}</span></div><h3 className="detail-title">{item.pointName}</h3><p className="location-line"><MapPin size={16}/>{item.address}</p><dl className="waste-receipt-grid"><div><dt>Дата и время</dt><dd>{formatDate(item.createdAt)}</dd></div><div><dt>Код площадки</dt><dd>{item.pointCode}</dd></div><div><dt>Мусоровоз</dt><dd>{item.vehiclePlate}<small>{item.vehicleName}</small></dd></div><div><dt>Сотрудник</dt><dd>{item.actorName}</dd></div></dl>{item.note&&<div className="waste-receipt-note"><strong>Комментарий</strong><p>{item.note}</p></div>}<section className="waste-detail-section"><h3>Координаты отметки</h3>{item.gps?<GpsDetails gps={item.gps} distanceMeters={item.distanceMeters}/>:<p className="muted">Без GPS: {item.gpsMissingReason}</p>}</section>{task&&<button className="waste-related" onClick={()=>openTask(task.id)}><ClipboardList size={18}/><span><strong>{task.title}</strong><small>Связанное задание</small></span><TaskBadge status={task.status}/></button>}<div className="waste-receipt-foot"><small>Запись сохраняет сведения на момент подтверждения. Это не фискальный чек.</small><div className="waste-actions"><button className="button secondary" onClick={download}><FileText size={16}/>Скачать запись</button><button className="text-button" onClick={onPoint}>Открыть площадку</button></div></div></article></Modal>;
}

function VehicleCard({vehicle,state,mutate,canCollect,canManage,onMap}:{vehicle:WasteVehicle;state:AppState;mutate:Mutate;canCollect:boolean;canManage:boolean;onMap:()=>void}){
 const action=useWasteAction(mutate),mounted=useRef(true),[locating,setLocating]=useState(false),[gpsError,setGpsError]=useState('');
 const latest=state.vehicleLocations.filter(location=>location.vehicleId===vehicle.id).sort((a,b)=>Date.parse(b.gps.capturedAt)-Date.parse(a.gps.capturedAt))[0];
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[]);
 async function locate(){setLocating(true);setGpsError('');try{const gps=await getWastePosition();if(mounted.current)await action.run(`/waste/vehicles/${vehicle.id}/location`,'POST',{gps},'Координаты мусоровоза сохранены')}catch(error){if(mounted.current)setGpsError((error as Error).message)}finally{if(mounted.current)setLocating(false)}}
 return <article className="panel waste-vehicle-card"><div className="waste-vehicle-title"><span className="waste-row-icon"><Truck size={23}/></span><div><h3>{vehicle.plate}</h3><p>{vehicle.name}</p></div>{vehicle.status==='inactive'&&<span className="badge">В архиве</span>}</div><div className="waste-vehicle-location">{latest?<><GpsDetails gps={latest.gps}/><small>Последняя отметка · {latest.actorName}</small><button className="text-button" onClick={onMap}>Показать на карте</button></>:<p className="muted">Координаты ещё не переданы.</p>}</div><div className="waste-vehicle-actions">{canCollect&&vehicle.status==='active'&&<button className="button secondary" disabled={locating||action.busy} onClick={()=>void locate()}><LocateFixed size={16}/>{locating?'Определяем…':action.busy?'Сохраняем…':'Передать координаты'}</button>}{canManage&&<button className="text-button" disabled={action.busy} onClick={()=>void action.run(`/waste/vehicles/${vehicle.id}`,'PATCH',{status:vehicle.status==='active'?'inactive':'active'},vehicle.status==='active'?'Мусоровоз перемещён в архив':'Мусоровоз восстановлен')}>{vehicle.status==='active'?'В архив':'Восстановить'}</button>}</div><ErrorText error={gpsError||action.error}/></article>;
}

function PointCreate({state,mutate,onClose,onCreated}:{state:AppState;mutate:Mutate;onClose:()=>void;onCreated:(point:WastePoint)=>void}){
 const action=useWasteAction(mutate),[source,setSource]=useState<'new'|'existing'>('new'),[kind,setKind]=useState<WastePoint['kind']>('containers');
 const existing=state.assets.filter(asset=>asset.service==='waste'&&!state.wastePoints.some(point=>point.assetId===asset.id));
 function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const data=new FormData(event.currentTarget);const body={kind,containerCount:kind==='containers'?Number(data.get('containerCount')):0,scheduleNote:String(data.get('scheduleNote')||''),...(source==='existing'?{assetId:String(data.get('assetId'))}:{name:String(data.get('name')),address:String(data.get('address')),lat:Number(data.get('lat')),lng:Number(data.get('lng'))})};void action.run('/waste/points','POST',body,'Площадка добавлена',result=>onCreated((result as {point:WastePoint}).point))}
 return <Modal title="Новая площадка" onClose={onClose}><form className="form-stack" onSubmit={submit}><fieldset className="waste-fieldset" disabled={action.busy}>{existing.length>0&&<label>Городской объект<select value={source} onChange={event=>setSource(event.target.value as 'new'|'existing')}><option value="new">Создать новый объект</option><option value="existing">Выбрать из реестра</option></select></label>}{source==='existing'?<label>Объект<select name="assetId" required>{existing.map(asset=><option key={asset.id} value={asset.id}>{asset.name} · {asset.address}</option>)}</select></label>:<><label>Название<input name="name" minLength={4} maxLength={180} required placeholder="Площадка на улице…"/></label><label>Адрес<input name="address" minLength={4} maxLength={240} required/></label><div className="form-pair"><label>Широта<input name="lat" type="number" min={44.6} max={45.1} step="any" placeholder="44.8488" required/></label><label>Долгота<input name="lng" type="number" min={65.2} max={65.8} step="any" placeholder="65.4823" required/></label></div></>}<label>Тип<select value={kind} onChange={event=>setKind(event.target.value as WastePoint['kind'])}>{Object.entries(kindNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>{kind==='containers'&&<label>Количество контейнеров<input name="containerCount" type="number" min={1} max={1000} defaultValue={1} required/></label>}<label>График обслуживания<input name="scheduleNote" maxLength={500} placeholder="Например, ежедневно до 09:00"/></label></fieldset><ErrorText error={action.error}/><button className="button primary full" disabled={action.busy}>{action.busy?'Сохраняем…':'Добавить площадку'}</button></form></Modal>;
}
function PointEdit({point,mutate,onDone}:{point:WastePoint;mutate:Mutate;onDone:()=>void}){
 const action=useWasteAction(mutate);
 function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const data=new FormData(event.currentTarget);void action.run(`/waste/points/${point.id}`,'PATCH',{status:data.get('status'),containerCount:point.kind==='containers'?Number(data.get('containerCount')):0,scheduleNote:String(data.get('scheduleNote')||'')},'Площадка обновлена',onDone)}
 return <form className="form-stack waste-edit-form" onSubmit={submit}><fieldset className="waste-fieldset" disabled={action.busy}><label>Статус<select name="status" defaultValue={point.status}><option value="active">Действующая</option><option value="inactive">В архиве</option></select></label>{point.kind==='containers'&&<label>Количество контейнеров<input name="containerCount" type="number" min={1} max={1000} defaultValue={point.containerCount} required/></label>}<label>График обслуживания<input name="scheduleNote" maxLength={500} defaultValue={point.scheduleNote}/></label></fieldset><ErrorText error={action.error}/><button className="button primary" disabled={action.busy}>{action.busy?'Сохраняем…':'Сохранить'}</button></form>;
}
function VehicleCreate({mutate,onClose}:{mutate:Mutate;onClose:()=>void}){
 const action=useWasteAction(mutate);
 function submit(event:FormEvent<HTMLFormElement>){event.preventDefault();const data=new FormData(event.currentTarget);void action.run('/waste/vehicles','POST',{name:String(data.get('name')),plate:String(data.get('plate'))},'Мусоровоз добавлен',onClose)}
 return <Modal title="Новый мусоровоз" onClose={onClose}><form className="form-stack" onSubmit={submit}><fieldset className="waste-fieldset" disabled={action.busy}><label>Название<input name="name" minLength={3} maxLength={100} required placeholder="Мусоровоз № 3"/></label><label>Номер автомобиля<input name="plate" minLength={2} maxLength={24} required placeholder="123 ABC 11"/></label></fieldset><ErrorText error={action.error}/><button className="button primary full" disabled={action.busy}>{action.busy?'Сохраняем…':'Добавить мусоровоз'}</button></form></Modal>;
}
