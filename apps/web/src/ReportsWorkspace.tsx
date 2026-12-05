import {useId, useState} from 'react';
import {Inbox, Plus, Search, SlidersHorizontal, X} from 'lucide-react';
import type {AppState, Report} from '../../../packages/domain/src/index';
import {formatDate, priorityNames, serviceName, services, shortId} from './data';
import {IncidentRow} from './ui';
import {ruCount} from './russian';
import {
  complaintPriority, complaintStage, complaintStageNames, emptyReportFilters,
  queryReportIncidents, queryReports, reportFilterError, type ReportFilters,
} from './report-queries';
import './reports.css';

export function ReportsWorkspace({state, initialStage = 'all', onOpenReport, onOpenIncident, onCreate}: {
  state: AppState;
  initialStage?: string;
  onOpenReport: (id: string) => void;
  onOpenIncident: (id: string) => void;
  onCreate?: () => void;
}) {
  const [tab, setTab] = useState<'reports' | 'incidents'>('reports');
  const [filters, setFilters] = useState<ReportFilters>(() => ({
    ...emptyReportFilters, stage: initialStage === 'active' ? 'in_progress' : initialStage,
  }));
  const [incidentStage, setIncidentStage] = useState('all');
  const [expanded, setExpanded] = useState(false);
  const filtersId = useId();
  const effectiveFilters = tab === 'reports' ? filters : {...filters, stage: incidentStage};
  const reports = queryReports(state.reports, state, filters);
  const incidents = queryReportIncidents(state.incidents, {...filters, stage: incidentStage});
  const results = tab === 'reports' ? reports.length : incidents.length;
  const total = tab === 'reports' ? state.reports.length : state.incidents.length;
  const error = reportFilterError(filters);
  const extraCount = Number(filters.priority !== 'all') + Number(!!filters.address.trim()) + Number(!!filters.from || !!filters.to) + Number(filters.sort !== 'newest');
  const active = !!filters.query.trim() || filters.service !== 'all' || effectiveFilters.stage !== 'all' || extraCount > 0;
  function update<K extends keyof ReportFilters>(key: K, value: ReportFilters[K]) {
    setFilters(current => ({...current, [key]: value}));
  }
  function reset() {
    setFilters({...emptyReportFilters});
    setIncidentStage('all');
  }
  return <div className="reports-workspace">
    <div className="page-heading">
      <h1>Обращения</h1>
      {onCreate && <button className="button primary" onClick={onCreate}><Plus size={18}/>Новое обращение</button>}
    </div>
    <div className="reports-tabs segmented" aria-label="Список записей">
      <button className={tab === 'reports' ? 'selected' : ''} aria-pressed={tab === 'reports'} onClick={() => setTab('reports')}>Обращения <span>{state.reports.length}</span></button>
      <button className={tab === 'incidents' ? 'selected' : ''} aria-pressed={tab === 'incidents'} onClick={() => setTab('incidents')}>Инциденты <span>{state.incidents.length}</span></button>
    </div>
    <div className="reports-primary-filters">
      <label className="search-box"><Search size={17}/><input type="search" aria-label="Поиск обращений и инцидентов" placeholder="Текст, адрес или номер" value={filters.query} onChange={event => update('query', event.target.value)}/>{filters.query && <button onClick={() => update('query', '')} aria-label="Очистить поиск"><X size={15}/></button>}</label>
      <select aria-label="Фильтр по службе" value={filters.service} onChange={event => update('service', event.target.value)}>
        <option value="all">Все службы</option>
        {services.map(service => <option value={service.id} key={service.id}>{service.name}</option>)}
      </select>
      <select aria-label={tab === 'reports' ? 'Состояние обращения' : 'Состояние инцидента'} value={effectiveFilters.stage} onChange={event => tab === 'reports' ? update('stage', event.target.value) : setIncidentStage(event.target.value)}>
        <option value="all">Все состояния</option>
        {tab === 'reports' ? Object.entries(complaintStageNames).map(([id, label]) => <option value={id} key={id}>{label}</option>)
          : <><option value="open">В работе</option><option value="resolved">Решено</option></>}
      </select>
      <button className={`button secondary reports-filter-toggle ${extraCount ? 'has-filters' : ''}`} aria-expanded={expanded} aria-controls={filtersId} onClick={() => setExpanded(value => !value)}><SlidersHorizontal size={16}/>Фильтры{extraCount > 0 && <span className="count-chip">{extraCount}</span>}</button>
    </div>
    {expanded && <div id={filtersId} className="reports-extra-filters">
      <label>Приоритет<select value={filters.priority} onChange={event => update('priority', event.target.value)}><option value="all">Любой приоритет</option>{Object.entries(priorityNames).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label className="reports-address-filter">Адрес<input type="search" placeholder="Улица или район" value={filters.address} onChange={event => update('address', event.target.value)}/></label>
      <label>Создано с<input type="date" max={filters.to || undefined} value={filters.from} onInput={event => update('from', event.currentTarget.value)} onChange={event => update('from', event.target.value)}/></label>
      <label>По дату<input type="date" min={filters.from || undefined} value={filters.to} onInput={event => update('to', event.currentTarget.value)} onChange={event => update('to', event.target.value)}/></label>
      <label>Порядок<select value={filters.sort} onChange={event => update('sort', event.target.value)}><option value="newest">Сначала новые</option><option value="oldest">Сначала ранние</option><option value="priority">По приоритету</option></select></label>
      <span className="reports-date-note">Даты по времени Кызылорды, обе границы включены.</span>
    </div>}
    {error && <p className="reports-filter-error" role="alert">{error}</p>}
    <div className="reports-result-line">
      <span role="status">{tab === 'reports' ? ruCount(results, 'обращение', 'обращения', 'обращений') : ruCount(results, 'инцидент', 'инцидента', 'инцидентов')}{active && ` из ${total}`}</span>
      {active && <button className="text-button" onClick={reset}>Сбросить фильтры</button>}
    </div>
    <section className="panel" aria-label={tab === 'reports' ? 'Обращения' : 'Инциденты'}>
      {tab === 'reports' ? reports.map(report => <ReportRow key={report.id} report={report} state={state} onOpen={() => onOpenReport(report.id)}/>)
        : incidents.map(incident => <IncidentRow key={incident.id} item={incident} onClick={() => onOpenIncident(incident.id)}/>)}
      {!results && <div className="empty-state"><Inbox size={26}/><h3>{active ? 'Ничего не найдено' : tab === 'reports' ? 'Обращений пока нет' : 'Инцидентов пока нет'}</h3><p>{active ? 'Измените условия поиска или сбросьте фильтры.' : tab === 'reports' ? 'Записи появятся после создания обращения.' : 'Инциденты создаются при обработке обращений.'}</p></div>}
    </section>
  </div>;
}

function ReportRow({report, state, onOpen}: {report: Report; state: AppState; onOpen: () => void}) {
  const stage = complaintStage(report, state), priority = complaintPriority(report, state);
  return <button className="report-row reports-list-row" onClick={onOpen}>
    <span className="report-icon"><Inbox size={19}/></span>
    <span className="row-main"><strong>{report.title}</strong><span>{report.address}</span><span className="reports-row-meta">{serviceName(report.service)} · № {shortId(report.id)}</span></span>
    <span className="reports-row-status"><span className={`badge ${stage === 'resolved' ? 'closed' : stage}`}>{complaintStageNames[stage]}</span>{priority !== 'normal' && <span className={`badge ${priority}`}>{priorityNames[priority]}</span>}</span>
    <time className="reports-row-date" dateTime={report.createdAt}>{formatDate(report.createdAt)}</time>
  </button>;
}
