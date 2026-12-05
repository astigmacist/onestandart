import {useState} from 'react';
import {ArrowUpRight, CheckCircle2, ClipboardCheck, Clock3, MapPin} from 'lucide-react';
import type {AppState, Role} from '../../../packages/domain/src/index';
import {serviceName} from './data';
import {buildInsights, type InsightAction, type InsightCategory} from './insights';
import {ruCount} from './russian';
import './insights.css';

const categories: {id: 'all' | InsightCategory; label: string}[] = [
  {id:'all',label:'Все'}, {id:'works',label:'Работы'}, {id:'reports',label:'Обращения'},
  {id:'waste',label:'Вывоз'}, {id:'finance',label:'Финансы'},
];
interface Props {
  state: AppState; role: Role; staffId?: string; now?: number;
  openTask: (id: string) => void;
  openIncident: (id: string) => void;
  openAsset: (id: string) => void;
  openPlans: (planId?: string) => void;
  openWaste: (pointCode?: string) => void;
  openFinance?: (budgetId?: string) => void;
}

export function InsightsPanel({state, role, staffId, now = Date.now(), openTask, openIncident, openAsset, openPlans, openWaste, openFinance}: Props) {
  const [category, setCategory] = useState<'all' | InsightCategory>('all');
  const [expanded, setExpanded] = useState(false);
  if (role === 'resident' || role === 'admin') return null;
  const all = buildInsights(state, {role, staffId, now});
  const availableCategories = categories.filter(item => item.id === 'all' || all.some(insight => insight.category === item.id));
  const selected = availableCategories.some(item => item.id === category) ? category : 'all';
  const items = all.filter(item => selected === 'all' || item.category === selected);
  const shown = expanded ? items : items.slice(0,6);
  function open(action: InsightAction) {
    if (action.kind === 'task') openTask(action.id);
    else if (action.kind === 'incident') openIncident(action.id);
    else if (action.kind === 'plans') openPlans(action.id);
    else if (action.kind === 'waste') openWaste(action.id);
    else openFinance?.(action.id);
  }
  return <section className="panel insights-panel" aria-label="Требует проверки">
    <div className="panel-heading insights-heading"><div><h2>{role === 'crew' ? 'Сроки моих заданий' : 'Требует проверки'}</h2></div><span className="insights-total"><ClipboardCheck size={17}/>{ruCount(all.length,'сигнал','сигнала','сигналов')}</span></div>
    {availableCategories.length > 2 && <div className="insights-filters" role="group" aria-label="Тип проверки">{availableCategories.map(item => <button key={item.id} aria-pressed={selected === item.id} className={selected === item.id ? 'active' : ''} onClick={() => {setCategory(item.id);setExpanded(false)}}>{item.label}</button>)}</div>}
    {shown.length > 0 ? <ol className="insights-list">{shown.map(item => <li key={item.id} className="insight-row">
      <span className={`insight-marker ${item.priority}`} aria-hidden="true"><Clock3 size={17}/></span>
      <div className="insight-content"><span className="insight-kicker">{item.rule} · {serviceName(item.service)}</span><h3>{item.title}</h3><p>{item.evidence}</p><div className="insight-actions"><button className="text-button" onClick={() => open(item.action)} disabled={item.action.kind === 'finance' && !openFinance}>{item.action.label}<ArrowUpRight size={15}/></button>{item.assetId && <button className="text-button insight-asset" onClick={() => openAsset(item.assetId!)}><MapPin size={14}/>Объект</button>}</div></div>
    </li>)}</ol> : <div className="insights-empty"><CheckCircle2 size={22}/><p>{role === 'crew' ? 'Заданий с истёкшим сроком нет.' : 'По текущим срокам, обращениям и вывозам нет сигналов для проверки.'}</p></div>}
    {items.length > 6 && <div className="insights-footer"><button className="text-button" onClick={() => setExpanded(value => !value)}>{expanded ? 'Показать меньше' : `Показать ещё ${items.length - 6}`}</button></div>}
  </section>;
}
