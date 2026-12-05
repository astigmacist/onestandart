import {useState,type FormEvent} from 'react';
import {eligibleAssignees,isActiveStaff,type AppState,type ServiceId,type StaffMember} from '../../../packages/domain/src/index';
export {eligibleAssignees};

export function isStaffActive(state:AppState,member:StaffMember):boolean {
 return isActiveStaff(member,state);
}
export function AssignmentSelect({state,service,value,onChange}:{state:AppState;service:ServiceId;value:string;onChange:(id:string)=>void}) {
 const people=eligibleAssignees(state,service);
 const selected=people.some(person=>person.id===value)?value:'';
 return <label>Исполнитель<select name="assigneeId" value={selected} onChange={event=>onChange(event.target.value)} required>
  <option value="">Выберите сотрудника</option>
  {people.map(person=><option value={person.id} key={person.id}>{person.fullName} · {state.departments.find(item=>item.id===person.departmentId)?.name}</option>)}
 </select>{!people.length&&<span className="field-hint">В команде нет доступного исполнителя для этой службы.</span>}</label>;
}
export function AssignmentEditor({state,service,initialId,onSave,onCancel}:{state:AppState;service:ServiceId;initialId?:string;onSave:(id:string)=>Promise<void>;onCancel:()=>void}) {
 const [value,setValue]=useState(initialId||''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const valid=eligibleAssignees(state,service).some(member=>member.id===value);
 async function submit(event:FormEvent){event.preventDefault();if(!valid)return;setBusy(true);setError('');try{await onSave(value)}catch(error){setError((error as Error).message)}finally{setBusy(false)}}
 return <form className="form-stack" onSubmit={submit}><AssignmentSelect state={state} service={service} value={value} onChange={setValue}/>{error&&<p className="form-error" role="alert">{error}</p>}<div className="form-actions"><button type="button" className="button secondary" onClick={onCancel}>Отмена</button><button className="button primary" disabled={busy||!valid}>{busy?'Сохраняем…':'Назначить'}</button></div></form>;
}
