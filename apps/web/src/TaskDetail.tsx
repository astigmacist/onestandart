import {useState, type FormEvent} from 'react';
import {CalendarDays, Clock3, Link2, MapPin} from 'lucide-react';
import {hasPermission, type AppState, type Role, type Task, type TaskStatus} from '../../../packages/domain/src/index';
import {TaskCard, type Mutate} from './Forms';
import {Modal} from './ui';
import {formatDate, roleNames, statusNames} from './data';
import {cityLocalInput, cityLocalInputToIso} from './time';
import './operations.css';

function readableDates(text:string){return text.replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g,value=>`${formatDate(value)} (Кызылорда)`);}

export function TaskDetail({task,state,role,staffId,now,mutate,onClose,onAction,openIncident,openAsset,openFinance}:{
  task:Task;state:AppState;role:Role;staffId?:string;now:number;mutate:Mutate;onClose:()=>void;
  onAction:(task:Task,status:TaskStatus)=>void;openIncident:(id:string)=>void;openAsset:(id:string)=>void;openFinance?:()=>void;
}) {
  const [editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [deadline,setDeadline]=useState(task.dueAt?cityLocalInput(task.dueAt):''),[reason,setReason]=useState('');
  const incident=state.incidents.find(item=>item.id===task.incidentId);
  const plan=state.plans.find(item=>item.id===task.planId);
  const asset=state.assets.find(item=>item.id===(task.assetId||incident?.assetId||plan?.assetId));
  const collections=(state.wasteCollections||[]).filter(item=>item.taskId===task.id);
  const events=state.events.filter(item=>item.entityId===task.id);
  const stages:TaskStatus[]=['assigned','in_progress','review','closed'];
  const canSchedule=hasPermission(role,'tasks.assign')&&['assigned','in_progress'].includes(task.status);
  async function saveSchedule(event:FormEvent) {
    event.preventDefault();setBusy(true);setError('');
    try {
      await mutate(`/tasks/${task.id}/schedule`,'PATCH',{dueAt:deadline?cityLocalInputToIso(deadline):null,reason},'Срок задания изменён');
      setEditing(false);setReason('');
    } catch(caught) {setError((caught as Error).message);} finally {setBusy(false);}
  }
  return <Modal title="Карточка задания" onClose={onClose} wide>
    <ol className="task-progress" aria-label="Этапы выполнения">{stages.map((stage,index)=><li key={stage} className={index<=stages.indexOf(task.status)?'reached':''} aria-current={task.status===stage?'step':undefined}><span>{index+1}</span>{statusNames[stage]}</li>)}</ol>
    <div className="task-detail-summary"><TaskCard task={task} state={state} role={role} staffId={staffId} now={now} onAction={onAction} mutate={mutate}/></div>
    <div className="task-context-links">
      {incident&&<button className="related-link" onClick={()=>openIncident(incident.id)}><Link2 size={17}/><span><strong>{incident.title}</strong><small>Инцидент · {incident.status==='resolved'?'Решено':'В работе'}</small></span></button>}
      {asset&&<button className="related-link" onClick={()=>openAsset(asset.id)}><MapPin size={17}/><span><strong>{asset.name}</strong><small>{asset.address}</small></span></button>}
      {plan&&<p className="task-plan-origin"><CalendarDays size={17}/><span>План обслуживания · {plan.title}{task.scheduledFor&&<small>Период: {formatDate(task.scheduledFor)}</small>}</span></p>}
    </div>
    {openFinance&&<section className="task-detail-section"><div className="detail-section-head"><h3>Расходы по заданию</h3><button className="text-button" onClick={openFinance}>Открыть расходы</button></div><p className="muted">Записей: {state.expenses?.filter(item=>item.taskId===task.id).length||0}</p></section>}
    <section className="task-detail-section">
      <div className="detail-section-head"><h3>Срок выполнения</h3>{canSchedule&&<button className="text-button" onClick={()=>{setDeadline(task.dueAt?cityLocalInput(task.dueAt):'');setEditing(value=>!value);setError('')}}>{editing?'Отмена':task.dueAt?'Изменить':'Указать срок'}</button>}</div>
      {editing?<form className="form-stack inset-form" onSubmit={saveSchedule}><fieldset disabled={busy} className="schedule-fields"><label>Дата и время · Кызылорда<input aria-label="Срок выполнения, Кызылорда" type="datetime-local" value={deadline} onInput={event=>setDeadline(event.currentTarget.value)} onChange={event=>setDeadline(event.target.value)}/></label>{deadline&&<button className="text-button" type="button" onClick={()=>setDeadline('')}>Убрать срок</button>}<label>Причина изменения<textarea rows={2} minLength={10} maxLength={1000} required value={reason} onChange={event=>setReason(event.target.value)}/></label>{error&&<p className="form-error" role="alert">{error}</p>}<button className="button primary" disabled={busy}>{busy?'Сохраняем…':'Сохранить срок'}</button></fieldset></form>:<p className="task-detail-value">{task.dueAt?`${formatDate(task.dueAt)} · Кызылорда`:'Не указан'}</p>}
    </section>
    {collections.length>0&&<section className="task-detail-section"><div className="detail-section-head"><h3>Записи о вывозе</h3></div>{collections.map(item=><div className="task-review-block" key={item.id}><strong>{item.outcome==='collected'?'Вывезено':item.outcome==='partial'?'Частичный вывоз':'Вывоз не выполнен'} · {item.pointCode}</strong><p>{item.vehiclePlate} · {item.actorName} · {formatDate(item.createdAt)}</p>{item.note&&<p>{item.note}</p>}<small>{item.gps?`GPS ${item.gps.lat.toFixed(5)}, ${item.gps.lng.toFixed(5)} · точность ±${Math.round(item.gps.accuracy)} м · до площадки ${item.distanceMeters} м`:`Без GPS: ${item.gpsMissingReason}`}</small></div>)}</section>}
    {(task.reviewNote||task.returnNote)&&<section className="task-detail-section"><div className="detail-section-head"><h3>Проверка результата</h3></div>{task.reviewNote&&<div className="task-review-block"><strong>Комментарий проверяющего</strong><p>{task.reviewNote}</p></div>}{task.returnNote&&<div className="task-review-block returned"><strong>Причина возврата</strong><p>{task.returnNote}</p></div>}</section>}
    <section className="task-detail-section"><div className="detail-section-head"><h3>История <span>{events.length}</span></h3></div><div className="timeline">{events.map(event=><div className="timeline-item" key={event.id}><Clock3 size={15}/><div><strong>{['task.scheduled','task.assigned'].includes(event.action)?readableDates(event.details):event.details||event.action}</strong><small>{event.actorName||roleNames[event.actor]} · {formatDate(event.createdAt)}</small></div></div>)}</div>{!events.length&&<p className="empty-inline">Событий пока нет.</p>}</section>
  </Modal>;
}
