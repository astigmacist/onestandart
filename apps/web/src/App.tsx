import {useEffect,useState,useCallback,useRef} from 'react';
import {LayoutDashboard,Map,Inbox,ListTodo,Grid2X2,Plus,Search,MapPin,ChevronDown,RefreshCw,CheckCircle2,Clock3,Menu,X,Activity,ClipboardList,Info,Users,Wallet} from 'lucide-react';
import {hasPermission,type AppState,type Role,type Task,type TaskStatus,type ModuleId,type Incident} from '../../../packages/domain/src/index';
import {api,services,serviceName,statusNames,roleNames,formatDate} from './data';
import CityMap from './CityMap';
import {portable} from './mobile/mode';
import {Capacitor} from '@capacitor/core';
import {ruCount} from './russian';
import {EcosystemWorkspace,AssetDetail,CaseCreate,assetStatusNames} from './Modules';
import {IncidentRow,Modal} from './ui';
import {ReportReview,IncidentDetail,TaskAction,TaskCard,type Mutate} from './Forms';
import {isStaffActive} from './AssignmentSelect';
import {TeamWorkspace} from './TeamWorkspace';
import {NewReport} from './NewReport';
import {TaskDetail} from './TaskDetail';
import {queryTasks,taskIsOverdue} from './task-queries';
import './operations.css';
import './mobile-layout.css';
import {complaintStage as reportStage,complaintStageNames as reportStageNames} from './report-queries';
import {InsightsPanel} from './InsightsPanel';
import {FinanceWorkspace} from './FinanceWorkspace';
import {ReportsWorkspace} from './ReportsWorkspace';
import {parseWasteCode} from './waste-qr';

type Page='overview'|'city'|'reports'|'tasks'|'ecosystem'|'team'|'finance';
const navigation=[{id:'overview',label:'Обзор',icon:LayoutDashboard},{id:'city',label:'Карта',icon:Map},{id:'reports',label:'Обращения',icon:Inbox},{id:'tasks',label:'Задания',icon:ListTodo},{id:'ecosystem',label:'Модули',icon:Grid2X2},{id:'finance',label:'Финансы',icon:Wallet}] as const;
const rolePages:Record<Role,Page[]>={dispatcher:['overview','city','reports','tasks','ecosystem','finance'],manager:['overview','city','reports','tasks','ecosystem','finance','team'],resident:['overview','city','reports','ecosystem'],crew:['tasks','city','ecosystem','finance'],admin:['team','city','ecosystem']};

export default function App(){
 const [state,setState]=useState<AppState|null>(null),[role,setRole]=useState<Role>('dispatcher'),[staffId,setStaffId]=useState<string|undefined>('staff-demo-dispatcher');
 const [wasteCode,setWasteCode]=useState<string|undefined>(()=>parseWasteCode(window.location.href,window.location.origin)||undefined);
 const [page,setPage]=useState<Page>(()=>parseWasteCode(window.location.href,window.location.origin)?'ecosystem':'overview'),[navOpen,setNavOpen]=useState(false),[profileOpen,setProfileOpen]=useState(false),[aboutOpen,setAboutOpen]=useState(false);
 const [error,setError]=useState(''),[toast,setToast]=useState(''),[loading,setLoading]=useState(true);
 const [financeTaskId,setFinanceTaskId]=useState<string|undefined>(),[financeBudgetId,setFinanceBudgetId]=useState<string|undefined>();
 const [serviceEntry,setServiceEntry]=useState<'waste'|'plans'|undefined>(),[moduleVisit,setModuleVisit]=useState(0);
 const [taskId,setTaskId]=useState<string|null>(null),[now,setNow]=useState(Date.now());
 const [reportFilter,setReportFilter]=useState('all');
 const [assigneeFilter,setAssigneeFilter]=useState('all'),[deadlineFilter,setDeadlineFilter]=useState('all'),[taskSort,setTaskSort]=useState('updated');
 const [newReport,setNewReport]=useState(false),[selectedId,setSelectedId]=useState<string|null>(null),[reportId,setReportId]=useState<string|null>(null),[taskAction,setTaskAction]=useState<{task:Task;status:TaskStatus}|null>(null);
 const [query,setQuery]=useState(''),[serviceFilter,setServiceFilter]=useState('all'),[taskFilter,setTaskFilter]=useState('all');
 const [showAssets,setShowAssets]=useState(true),[assetId,setAssetId]=useState<string|null>(null),[mapMode,setMapMode]=useState<'incidents'|'assets'>('incidents'),[caseCreate,setCaseCreate]=useState<{module:ModuleId;incident:Incident}|null>(null);
 const identity=`${role}:${staffId||''}`,identityRef=useRef(identity),requestVersion=useRef(0);identityRef.current=identity;
 function clearDetails(){setTaskId(null);setSelectedId(null);setReportId(null);setTaskAction(null);setNewReport(false);setAssetId(null);setCaseCreate(null);setProfileOpen(false)}
 function resetProfile(message:string){identityRef.current='resident:';requestVersion.current++;setRole('resident');setStaffId(undefined);setPage('overview');clearDetails();setQuery('');setServiceFilter('all');setTaskFilter('all');setError('');setToast(message)}
 const refresh=useCallback(async()=>{
  if(identityRef.current!==identity)return;
  const version=++requestVersion.current;
  try{
   const data=await api<AppState>('/state',role,'GET',undefined,staffId);
   if(version!==requestVersion.current||identityRef.current!==identity)return;
   if(staffId){const person=data.staff.find(item=>item.id===staffId);if(!person||!isStaffActive(data,person)||person.role!==role){setState(data);resetProfile('Профиль изменён. Выберите действующий профиль.');return;}}
   setState(data);setError('');
  }catch(caught){
   if(version!==requestVersion.current||identityRef.current!==identity)return;
   const failure=caught as Error&{statusCode?:number};
   if(staffId&&[400,403,404].includes(failure.statusCode||0)){resetProfile('Профиль недоступен. Открыт режим жителя.');return;}
   setError(failure.message);
  }finally{if(version===requestVersion.current&&identityRef.current===identity)setLoading(false)}
 },[identity,role,staffId]);
 useEffect(()=>{setLoading(true);void refresh();return()=>{requestVersion.current++}},[refresh]);
 useEffect(()=>{const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setNavOpen(false)};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[]);
 useEffect(()=>{const tick=()=>setNow(Date.now());const timer=window.setInterval(tick,30000);document.addEventListener('visibilitychange',tick);return()=>{window.clearInterval(timer);document.removeEventListener('visibilitychange',tick)}},[]);
 useEffect(()=>{if(!toast)return;const timer=setTimeout(()=>setToast(''),4500);return()=>clearTimeout(timer)},[toast]);
 const mutate:Mutate=async(path,method,body,message)=>{const snapshot=identity;try{const result=await api(path,role,method,body,staffId);if(identityRef.current===snapshot){await refresh();if(identityRef.current===snapshot)setToast(message)}return result}catch(caught){if((caught as Error&{statusCode?:number}).statusCode===409&&identityRef.current===snapshot)await refresh();throw caught}};
 function navigate(next:Page){if(!rolePages[role].includes(next))return;if(next==='finance'){setFinanceTaskId(undefined);setFinanceBudgetId(undefined);}if(next==='ecosystem'){setServiceEntry(undefined);setModuleVisit(value=>value+1)}setPage(next);setNavOpen(false);setQuery('');setServiceFilter('all');setAssigneeFilter('all');setDeadlineFilter('all');setTaskFilter('all');setReportFilter('all')}
 function changeProfile(id:string){const member=state?.staff.find(item=>item.id===id);const next:Role=member&&state&&isStaffActive(state,member)?member.role:'resident';identityRef.current=`${next}:${next==='resident'?'':id}`;requestVersion.current++;setRole(next);setStaffId(next==='resident'?undefined:id);setPage(rolePages[next][0]);setNavOpen(false);setError('');setToast('');setQuery('');setServiceFilter('all');setTaskFilter('all');setAssigneeFilter('all');setDeadlineFilter('all');setReportFilter('all');clearDetails()}
 function openTaskAction(task:Task,status:TaskStatus){setTaskId(null);setSelectedId(null);setTaskAction({task,status})}
 function openFinance(id?:string){clearDetails();navigate('finance');setFinanceTaskId(id)}
 function openBudget(id?:string){clearDetails();navigate('finance');setFinanceBudgetId(id)}
 function openService(section:'waste'|'plans',code?:string){clearDetails();navigate('ecosystem');setServiceEntry(section);setWasteCode(code)}
 function openAsset(id:string){setTaskId(null);setReportId(null);setSelectedId(null);setAssetId(id)}
 function openIncident(id:string){setTaskId(null);setReportId(null);setAssetId(null);setSelectedId(id)}
 function openTask(id:string){setSelectedId(null);setAssetId(null);setReportId(null);setTaskId(id)}
 function openReports(stage='all'){navigate('reports');setReportFilter(stage)}
 function openTaskQueue(status='all'){navigate(role==='resident'?'city':'tasks');setTaskFilter(status)}
 function openTasks(){setTaskFilter('all');navigate(rolePages[role].includes('tasks')?'tasks':'city')}
 const currentStaff=state?.staff.find(member=>member.id===staffId);
 const newCount=state?.reports.filter(report=>report.status==='new').length||0;
 const openIncidents=state?.incidents.filter(incident=>incident.status==='open')||[];
 const visibleTasks=state?.tasks.filter(task=>role!=='crew'||task.assigneeId===staffId)||[];
 const reviewCount=visibleTasks.filter(task=>task.status==='review').length;
 const search=query.toLocaleLowerCase('ru');
 const filteredIncidents=state?.incidents.filter(incident=>(serviceFilter==='all'||incident.service===serviceFilter)&&`${incident.title} ${incident.address}`.toLocaleLowerCase('ru').includes(search))||[];
 const filteredAssets=state?.assets.filter(asset=>(serviceFilter==='all'||asset.service===serviceFilter)&&`${asset.name} ${asset.address}`.toLocaleLowerCase('ru').includes(search))||[];
 const filteredTasks=state?queryTasks(visibleTasks,state,{status:taskFilter,service:serviceFilter,assignee:assigneeFilter,query,deadline:deadlineFilter,sort:taskSort},now):[];
 const selectedTask=state?.tasks.find(task=>task.id===taskId);
 const taskFiltersActive=!!query||serviceFilter!=='all'||assigneeFilter!=='all'||deadlineFilter!=='all'||taskFilter!=='all';
 const selected=state?.incidents.find(incident=>incident.id===selectedId),selectedReport=state?.reports.find(report=>report.id===reportId),selectedAsset=state?.assets.find(asset=>asset.id===assetId);
 const canReport=hasPermission(role,'reports.create');
 const pageName=page==='team'?'Команда':navigation.find(item=>item.id===page)?.label;
 return <div className="app-shell">
  <a className="skip-link" href="#main-content">Перейти к содержанию</a>
  {navOpen&&<button className="sidebar-scrim" onClick={()=>setNavOpen(false)} aria-label="Закрыть меню"/>}
  <aside className={`sidebar ${navOpen?'open':''}`}>
   <button className="brand" onClick={()=>navigate(rolePages[role][0])} aria-label="One Standart, главная"><span className="brand-symbol"><i/><i/><i/></span><span>One<span className="brand-second">Standart</span></span></button>
   <div className="workspace-tag">Кызылорда</div>
   <nav aria-label="Основная навигация">{navigation.filter(item=>rolePages[role].includes(item.id)).map(item=><button key={item.id} className={`nav-item ${page===item.id?'active':''}`} onClick={()=>navigate(item.id)} aria-current={page===item.id?'page':undefined}><item.icon size={19}/><span>{item.label}</span>{item.id==='reports'&&newCount>0&&<span className="nav-count">{newCount}</span>}</button>)}</nav>
   <div className="sidebar-bottom">{rolePages[role].includes('team')&&<nav className="utility-navigation" aria-label="Управление"><button className={`nav-item ${page==='team'?'active':''}`} onClick={()=>navigate('team')} aria-current={page==='team'?'page':undefined}><Users size={19}/><span>Команда</span></button></nav>}{!Capacitor.isNativePlatform()&&<a className="presentation-link" href="/">О проекте</a>}</div>
  </aside>
  <div className="workspace">
   <header className="topbar"><button className="mobile-menu icon-button" onClick={()=>setNavOpen(true)} aria-label="Открыть меню"><Menu size={22}/></button><div className="workspace-title"><span>One Standart</span><span className="breadcrumb-slash">/</span><strong>{pageName}</strong></div><div className="topbar-actions"><button className="demo-pill" onClick={()=>setAboutOpen(true)} aria-label="О демонстрационной версии">Демо</button><button className="profile-switch" onClick={()=>setProfileOpen(true)} aria-label="Сменить демо-профиль"><span className="profile-avatar">{(currentStaff?.fullName||'Житель').slice(0,1)}</span><span className="profile-label"><strong>{currentStaff?.fullName||'Житель'}</strong><small>{roleNames[role]}</small></span><ChevronDown size={14}/></button></div></header>
   <main id="main-content" tabIndex={-1} className={`main-content ${page==='city'?'map-page':''}`}>
    {error&&<div className="error-banner" role="alert"><Info size={18}/><span>{error}</span><button onClick={()=>void refresh()}>Повторить</button></div>}
    {loading&&!state?<div className="loading-state"><RefreshCw size={24} className="spinning"/><p>Загрузка…</p></div>:state&&<>
     {page==='overview'&&<>
      <div className="page-heading"><h1>Обзор</h1>{canReport&&<button className="button primary" onClick={()=>setNewReport(true)}><Plus size={18}/>Новое обращение</button>}</div>
      <div className="metric-grid"><Metric icon={Inbox} label="Новые обращения" value={newCount} onClick={()=>openReports('new')}/><Metric icon={Activity} label="Открытые инциденты" value={openIncidents.length} onClick={()=>navigate('city')}/><Metric icon={Clock3} label="Задания в работе" value={visibleTasks.filter(task=>task.status==='in_progress').length} onClick={()=>openTaskQueue('in_progress')}/><Metric icon={CheckCircle2} label="На проверке" value={reviewCount} onClick={()=>openTaskQueue('review')}/></div>
      <InsightsPanel key={identity} state={state} role={role} staffId={staffId} now={now} openTask={openTask} openIncident={openIncident} openAsset={openAsset} openPlans={()=>openService('plans')} openWaste={code=>openService('waste',code)} openFinance={openBudget}/>
      <div className="overview-grid"><section className="panel overview-map"><div className="panel-heading"><h2>Карта города</h2><button className="text-button" onClick={()=>navigate('city')}>Открыть карту</button></div><CityMap incidents={openIncidents} assets={state.assets} onSelect={openIncident} onSelectAsset={openAsset} compact/><div className="map-legend"><span><i className="legend-dot green"/>Обычный приоритет</span><span><i className="legend-dot amber"/>Высокий</span><span><i className="legend-dot red"/>Критический</span></div></section><section className="panel attention-panel"><div className="panel-heading"><h2>Требует внимания</h2><span className="count-chip">{openIncidents.filter(incident=>incident.priority!=='normal').length}</span></div><div className="attention-list">{openIncidents.filter(incident=>incident.priority!=='normal').slice(0,4).map(incident=><button className="attention-item" key={incident.id} onClick={()=>setSelectedId(incident.id)}><span className={`attention-line ${incident.priority}`}/><span><small>{serviceName(incident.service)}</small><strong>{incident.title}</strong><span className="attention-address"><MapPin size={13}/>{incident.address}</span></span></button>)}{openIncidents.every(incident=>incident.priority==='normal')&&<p className="empty-inline">Приоритетных инцидентов нет.</p>}</div></section></div>
      <section className="panel latest-panel"><div className="panel-heading"><h2>Последние обращения</h2><button className="text-button" onClick={()=>openReports()}>Все обращения</button></div>{state.reports.slice(0,4).map(report=><button className="report-row" key={report.id} onClick={()=>setReportId(report.id)}><span className="report-icon"><Inbox size={18}/></span><span className="row-main"><strong>{report.title}</strong><span>{report.address}</span></span><span className="report-service">{serviceName(report.service)}</span><span className={`badge ${reportStage(report,state)==='resolved'?'closed':reportStage(report,state)==='new'?'new':'in_progress'}`}>{reportStageNames[reportStage(report,state)]}</span><span className="row-date">{formatDate(report.createdAt)}</span></button>)}{!state.reports.length&&<p className="empty-inline">Обращений пока нет.</p>}</section>
     </>}
     {page==='city'&&<>
      <div className="page-heading"><h1>Карта города</h1><label className="toggle-control"><input type="checkbox" checked={showAssets} onChange={event=>setShowAssets(event.target.checked)}/>Объекты</label></div>
      <div className="city-layout"><aside className="city-list"><div className="city-list-controls"><div className="segmented map-kind"><button className={mapMode==='incidents'?'selected':''} onClick={()=>setMapMode('incidents')}>Инциденты</button><button className={mapMode==='assets'?'selected':''} onClick={()=>setMapMode('assets')}>Объекты</button></div><SearchBox value={query} onChange={setQuery} placeholder="Поиск по карте"/><ServiceFilter value={serviceFilter} onChange={setServiceFilter}/><p>{mapMode==='incidents'?ruCount(filteredIncidents.length,'инцидент','инцидента','инцидентов'):ruCount(filteredAssets.length,'объект','объекта','объектов')}</p></div><div className="city-list-items">{mapMode==='assets'?filteredAssets.map(asset=><button className="city-item" key={asset.id} onClick={()=>openAsset(asset.id)}><small>{serviceName(asset.service)}</small><strong>{asset.name}</strong><p>{asset.address}</p><span className="badge">{assetStatusNames[asset.status]}</span></button>):filteredIncidents.map(incident=><button className="city-item" key={incident.id} onClick={()=>setSelectedId(incident.id)}><div><span className={`tiny-priority ${incident.status==='resolved'?'resolved':incident.priority}`}/><small>{serviceName(incident.service)}</small></div><strong>{incident.title}</strong><p>{incident.address}</p></button>)}{!(mapMode==='incidents'?filteredIncidents:filteredAssets).length&&<p className="empty-inline">Ничего не найдено.</p>}</div></aside><div className="city-map-frame"><CityMap incidents={filteredIncidents} assets={filteredAssets} showAssets={showAssets} onSelect={openIncident} onSelectAsset={openAsset}/></div></div>
     </>}
     {page==='reports'&&<ReportsWorkspace key={identity} state={state} initialStage={reportFilter} onOpenReport={setReportId} onOpenIncident={openIncident} onCreate={canReport?()=>setNewReport(true):undefined}/>}
     {page==='tasks'&&<>
      <div className="page-heading"><h1>{role==='crew'?'Мои задания':'Задания'}</h1><span className="outline-chip"><ClipboardList size={16}/>{ruCount(visibleTasks.length,'задание','задания','заданий')}</span></div>
      {role==='crew'&&<InsightsPanel key={identity} state={state} role={role} staffId={staffId} now={now} openTask={openTask} openIncident={openIncident} openAsset={openAsset} openPlans={()=>openService('plans')} openWaste={code=>openService('waste',code)} openFinance={openBudget}/>}
      <div className="content-toolbar"><div className="status-tabs"><button className={taskFilter==='all'?'active':''} onClick={()=>setTaskFilter('all')}>Все</button>{Object.entries(statusNames).map(([id,name])=><button key={id} className={taskFilter===id?'active':''} onClick={()=>setTaskFilter(id)}>{name} <span>{visibleTasks.filter(task=>task.status===id).length}</span></button>)}</div></div>
      <div className="work-queue-filters"><SearchBox value={query} onChange={setQuery} placeholder="Задание или исполнитель"/><ServiceFilter value={serviceFilter} onChange={setServiceFilter}/>{role!=='crew'&&<select aria-label="Фильтр по исполнителю" value={assigneeFilter} onChange={event=>setAssigneeFilter(event.target.value)}><option value="all">Все исполнители</option><option value="unassigned">Без профиля</option>{state.staff.filter(member=>visibleTasks.some(task=>task.assigneeId===member.id)).map(member=><option key={member.id} value={member.id}>{member.fullName}</option>)}</select>}<select aria-label="Фильтр по сроку" value={deadlineFilter} onChange={event=>setDeadlineFilter(event.target.value)}><option value="all">Любой срок</option><option value="overdue">Срок истёк</option><option value="undated">Без срока</option></select><select aria-label="Порядок заданий" value={taskSort} onChange={event=>setTaskSort(event.target.value)}><option value="updated">По обновлению</option><option value="deadline">Ближайший срок</option></select></div>
      <div className="filter-result-line"><span>{ruCount(filteredTasks.length,'задание','задания','заданий')}{visibleTasks.some(task=>taskIsOverdue(task,now))&&` · Срок истёк: ${visibleTasks.filter(task=>taskIsOverdue(task,now)).length}`}</span>{taskFiltersActive&&<button className="text-button" onClick={()=>{setQuery('');setTaskFilter('all');setServiceFilter('all');setAssigneeFilter('all');setDeadlineFilter('all')}}>Сбросить фильтры</button>}</div>
      <div className="task-grid">{filteredTasks.map(task=><TaskCard key={task.id} task={task} state={state} role={role} staffId={staffId} now={now} onOpen={()=>openTask(task.id)} onAction={openTaskAction} mutate={mutate}/>)}</div>{!filteredTasks.length&&<Empty title={taskFiltersActive?'Заданий не найдено':role==='crew'?'Назначенных заданий нет':'Заданий пока нет'} text={taskFiltersActive?'Измените условия поиска.':role==='crew'?'Новые задания появятся после назначения диспетчером.':'Задания создаются из карточки инцидента или плана обслуживания.'}/>}</>
     }
     {page==='ecosystem'&&<EcosystemWorkspace key={`${identity}:${moduleVisit}`} initialServiceSection={serviceEntry} state={state} role={role} staffId={staffId} initialPointCode={wasteCode} onPointCodeConsumed={()=>{setWasteCode(undefined);const url=new URL(window.location.href);url.searchParams.delete('waste');window.history.replaceState(null,'',url.pathname+url.search+url.hash)}} mutate={mutate} openIncident={openIncident} openAsset={openAsset} openTasks={openTasks} openTask={openTask} openReports={()=>openReports()}/>}
     {page==='finance'&&<FinanceWorkspace key={`${identity}:${financeTaskId||''}:${financeBudgetId||''}`} state={state} role={role} staffId={staffId} mutate={mutate} openTask={openTask} initialTaskId={financeTaskId} initialBudgetId={financeBudgetId}/>}
     {page==='team'&&<TeamWorkspace key={identity} state={state} role={role} mutate={mutate}/>}
    </>}
   </main>
  </div>
  {toast&&<div className="toast" role="status"><CheckCircle2 size={20}/>{toast}<button onClick={()=>setToast('')} aria-label="Скрыть уведомление"><X size={16}/></button></div>}
  {aboutOpen&&<Modal title="Демонстрационная версия" onClose={()=>setAboutOpen(false)}><div className="about-demo"><p>Учебные объекты, обращения и сотрудники. Данные не передаются в городские или экстренные службы.</p><p>Переключение профиля показывает доступные действия роли и не заменяет вход в аккаунт. В демо используется общий учебный набор.</p><p>{portable?'Записи сохраняются на этом устройстве. Синхронизации с сервером нет.':'Записи сохраняются в базе локального сервера.'}</p><p>Сортировка обращений работает по правилам RU/KZ. Языковая модель не подключена.</p></div></Modal>}
  {profileOpen&&state&&<ProfileSwitcher state={state} value={staffId||'resident'} onChange={changeProfile} onClose={()=>setProfileOpen(false)}/>}
  {newReport&&<NewReport onClose={()=>setNewReport(false)} mutate={mutate}/>}
  {selectedReport&&state&&<ReportReview key={`${identity}:${selectedReport.id}`} report={selectedReport} state={state} role={role} mutate={mutate} onClose={()=>setReportId(null)} onOpenIncident={openIncident}/>}
  {selected&&state&&<IncidentDetail key={selected.id} incident={selected} state={state} role={role} staffId={staffId} mutate={mutate} onClose={()=>setSelectedId(null)} onTaskAction={openTaskAction} onOpenTask={openTask} onOpenAsset={openAsset} onCreateCase={module=>{setSelectedId(null);setCaseCreate({module,incident:selected})}}/>}
  {selectedAsset&&state&&<AssetDetail key={selectedAsset.id} asset={selectedAsset} state={state} role={role} mutate={mutate} onClose={()=>setAssetId(null)} openIncident={openIncident} openAsset={openAsset} openTasks={openTasks} openTask={openTask}/>}
  {caseCreate&&state&&<CaseCreate state={state} module={caseCreate.module} incident={caseCreate.incident} mutate={mutate} onClose={()=>setCaseCreate(null)}/>}
  {selectedTask&&state&&<TaskDetail key={selectedTask.id} task={selectedTask} state={state} role={role} staffId={staffId} now={now} mutate={mutate} onClose={()=>setTaskId(null)} onAction={openTaskAction} openIncident={openIncident} openAsset={openAsset} openFinance={rolePages[role].includes('finance')?()=>openFinance(selectedTask.id):undefined}/>}
  {taskAction&&<TaskAction key={`${identity}:${taskAction.task.id}:${taskAction.status}`} {...taskAction} mutate={mutate} onClose={()=>{setTaskId(taskAction.task.id);setTaskAction(null)}}/>}
 </div>;
}
function ProfileSwitcher({state,value,onChange,onClose}:{state:AppState;value:string;onChange:(id:string)=>void;onClose:()=>void}){
 const member=state.staff.find(item=>item.id===value),active=state.staff.filter(item=>isStaffActive(state,item));
 return <Modal title="Демо-профиль" onClose={onClose}><label className="standalone-field">Профиль<select value={value} onChange={event=>onChange(event.target.value)}><option value="resident">Житель</option>{(['dispatcher','crew','manager','admin'] as const).map(role=><optgroup key={role} label={roleNames[role]}>{active.filter(person=>person.role===role).map(person=><option key={person.id} value={person.id}>{person.fullName}</option>)}</optgroup>)}</select></label>{member&&<dl className="profile-facts"><div><dt>Роль</dt><dd>{roleNames[member.role]}</dd></div><div><dt>Должность</dt><dd>{state.positions.find(item=>item.id===member.positionId)?.name||'—'}</dd></div><div><dt>Подразделение</dt><dd>{state.departments.find(item=>item.id===member.departmentId)?.name||'—'}</dd></div><div><dt>Организация</dt><dd>{state.organizations.find(item=>item.id===member.organizationId)?.name||'—'}</dd></div></dl>}</Modal>;
}
function Metric({icon:Icon,label,value,onClick}:{icon:typeof Inbox;label:string;value:number;onClick:()=>void}){return <button className="metric-card" onClick={onClick}><div className="metric-top"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong></button>}
function SearchBox({value,onChange,placeholder='Поиск по названию'}:{value:string;onChange:(value:string)=>void;placeholder?:string}){return <label className="search-box"><Search size={17}/><input aria-label={placeholder} placeholder={placeholder} value={value} onChange={event=>onChange(event.target.value)}/>{value&&<button onClick={()=>onChange('')} aria-label="Очистить поиск"><X size={15}/></button>}</label>}
function ServiceFilter({value,onChange}:{value:string;onChange:(value:string)=>void}){return <label className="filter-select"><select aria-label="Фильтр по службе" value={value} onChange={event=>onChange(event.target.value)}><option value="all">Все службы</option>{services.map(service=><option key={service.id} value={service.id}>{service.name}</option>)}</select><ChevronDown size={15}/></label>}
function Empty({title,text}:{title:string;text:string}){return <div className="empty-state"><Inbox size={26}/><h3>{title}</h3><p>{text}</p></div>}
