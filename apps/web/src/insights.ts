import {budgetTotals, isActiveStaff, type AppState, type Priority, type Role, type ServiceId, type WasteCollection} from '../../../packages/domain/src/index';
import {CITY_TIME_ZONE, cityLocalInput} from './time';
import {ruCount} from './russian';

export type InsightCategory = 'works' | 'reports' | 'waste' | 'finance';
export type InsightAction =
  | {kind: 'task'; id: string; label: string}
  | {kind: 'incident'; id: string; label: string}
  | {kind: 'plans'; id: string; label: string}
  | {kind: 'waste'; id: string; label: string}
  | {kind: 'finance'; id: string; label: string};
export interface OperationalInsight {
  id: string;
  category: InsightCategory;
  rule: string;
  title: string;
  evidence: string;
  priority: Priority;
  service: ServiceId;
  occurredAt: string;
  ageMs: number;
  action: InsightAction;
  assetId?: string;
}
export interface InsightContext {role: Role; staffId?: string; now: number}
const hour = 3_600_000;
const priorityOrder: Record<Priority, number> = {critical: 3, high: 2, normal: 1};
const formatter = new Intl.DateTimeFormat('ru-RU', {dateStyle:'medium', timeStyle:'short', timeZone:CITY_TIME_ZONE});
const amount = (value: number) => `${new Intl.NumberFormat('ru-RU', {maximumFractionDigits:0}).format(value)} ₸`;
const stamp = (value: string) => formatter.format(new Date(value));
const elapsed = (value: number) => value < hour ? 'менее часа' : value < hour * 24
  ? ruCount(Math.floor(value / hour), 'час', 'часа', 'часов')
  : ruCount(Math.floor(value / (hour * 24)), 'день', 'дня', 'дней');
const brief = (value: string) => value.length > 180 ? `${value.slice(0, 177).trimEnd()}…` : value;

/** A recorded fix describes the visit, not the vehicle's position now. */
export function collectionGpsNeedsCheck(collection: WasteCollection): boolean {
  const {gps, distanceMeters} = collection;
  if (!gps || distanceMeters === undefined || !Number.isFinite(distanceMeters) || distanceMeters < 0 || !Number.isFinite(gps.accuracy) || gps.accuracy < 0) return false;
  if (!Number.isFinite(gps.lat) || !Number.isFinite(gps.lng) || Math.abs(gps.lat) > 90 || Math.abs(gps.lng) > 180) return false;
  const recorded = Date.parse(collection.createdAt), captured = Date.parse(gps.capturedAt);
  if (!Number.isFinite(recorded) || !Number.isFinite(captured)) return false;
  // Mirrors the capture window accepted by the collection endpoint. Old browser
  // fixes cannot be presented as evidence of being outside the collection point.
  const lag = recorded - captured;
  if (lag < -30_000 || lag > 300_000) return false;
  return distanceMeters > Math.max(200, gps.accuracy * 2);
}

/** Read-only rules over the same records shown in the operational modules. */
export function buildInsights(state: AppState, context: InsightContext): OperationalInsight[] {
  const {role, staffId, now} = context;
  if (!Number.isFinite(now) || role === 'resident' || role === 'admin') return [];
  if (role === 'crew') {
    const member = state.staff.find(item => item.id === staffId);
    if (!member || member.role !== 'crew' || !isActiveStaff(member, state)) return [];
  }
  const results: OperationalInsight[] = [];
  for (const task of state.tasks) {
    if (task.status === 'closed' || !task.dueAt || (role === 'crew' && task.assigneeId !== staffId)) continue;
    const due = Date.parse(task.dueAt);
    if (!Number.isFinite(due) || due >= now) continue;
    const incident = state.incidents.find(item => item.id === task.incidentId);
    const age = now - due;
    results.push({
      id:`task-overdue:${task.id}`, category:'works', rule:'Истёк срок', title:task.title,
      evidence:`Срок: ${stamp(task.dueAt)}. Просрочка: ${elapsed(age)}.${task.status === 'review' ? ' Отчёт ожидает приёмки.' : ''}`,
      priority:incident?.priority === 'critical' || age >= 24 * hour ? 'critical' : 'high',
      service:task.service, occurredAt:task.dueAt, ageMs:age,
      action:{kind:'task', id:task.id, label:'Открыть задание'}, assetId:task.assetId || incident?.assetId || undefined,
    });
  }
  // Execution roles receive only their own assignment reminders.
  if (role === 'crew') return sortInsights(results);
  for (const plan of state.plans) {
    const due = Date.parse(plan.dueAt);
    if (plan.status !== 'active' || !Number.isFinite(due) || due > now || state.tasks.some(task => task.planId === plan.id && task.status !== 'closed')) continue;
    const age = now - due;
    results.push({
      id:`plan-due:${plan.id}`, category:'works', rule:'План без наряда', title:plan.title,
      evidence:`Срок плана: ${stamp(plan.dueAt)}. Открытого наряда нет.`,
      priority:age >= 24 * hour ? 'high' : 'normal', service:plan.service, occurredAt:plan.dueAt, ageMs:age,
      action:{kind:'plans', id:plan.id, label:'Открыть планы'}, assetId:plan.assetId,
    });
  }
  for (const incident of state.incidents) {
    if (incident.status !== 'open') continue;
    const reports = state.reports.filter(report => report.status === 'linked' && report.incidentId === incident.id && Number.isFinite(Date.parse(report.createdAt)) && Date.parse(report.createdAt) <= now);
    if (reports.length < 2) continue;
    const dates = reports.map(report => report.createdAt).sort((a,b) => Date.parse(b) - Date.parse(a));
    if (!dates.length) continue;
    results.push({
      id:`incident-repeat:${incident.id}`, category:'reports', rule:'Повторные обращения', title:incident.title,
      evidence:`${ruCount(reports.length, 'обращение связано', 'обращения связаны', 'обращений связаны')} с этим открытым инцидентом. Последнее: ${stamp(dates[0])}.`,
      priority:incident.priority === 'critical' ? 'critical' : reports.length >= 5 ? 'high' : 'normal',
      service:incident.service, occurredAt:dates[0], ageMs:now - Date.parse(dates[0]),
      action:{kind:'incident', id:incident.id, label:'Открыть инцидент'}, assetId:incident.assetId || undefined,
    });
  }
  for (const point of state.wastePoints || []) {
    if (point.status !== 'active') continue;
    const collection = (state.wasteCollections || []).filter(item => item.pointId === point.id && Number.isFinite(Date.parse(item.createdAt)) && Date.parse(item.createdAt) <= now)
      .sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id))[0];
    if (!collection) continue;
    const base = {
      category:'waste' as const, service:'waste' as const, title:collection.pointName, occurredAt:collection.createdAt,
      ageMs:now - Date.parse(collection.createdAt), action:{kind:'waste' as const, id:point.code, label:'Открыть площадку'}, assetId:point.assetId,
    };
    if (collection.outcome !== 'collected') results.push({
      ...base, id:`waste-incomplete:${point.id}`, rule:collection.outcome === 'blocked' ? 'Вывоз не выполнен' : 'Частичный вывоз',
      evidence:`Последняя запись: ${stamp(collection.createdAt)}. ${brief(collection.note) || 'Откройте запись о вывозе для проверки.'}`,
      priority:collection.outcome === 'blocked' ? 'high' : 'normal',
    });
    const acceptedTask = collection.taskId && state.tasks.some(task => task.id === collection.taskId && task.status === 'closed');
    if (!acceptedTask && collectionGpsNeedsCheck(collection)) results.push({
      ...base, id:`waste-gps:${point.id}`, rule:'Проверить координаты выезда',
      evidence:`В записи от ${stamp(collection.createdAt)} расстояние до площадки — ${Math.round(collection.distanceMeters!)} м, точность GPS ±${Math.round(collection.gps!.accuracy)} м. Сопоставьте с отчётом бригады.`,
      priority:'high',
    });
  }
  const currentYear = Number(cityLocalInput(now).slice(0,4));
  for (const budget of state.budgets || []) {
    if (budget.year !== currentYear || budget.allocatedKzt <= 0) continue;
    const totals = budgetTotals(state, budget.id);
    const committed = totals.submittedKzt + totals.approvedKzt;
    if (committed < totals.allocatedKzt * 0.9) continue;
    const full = totals.availableKzt <= 0;
    results.push({
      id:`budget-limit:${budget.id}`, category:'finance', rule:full ? 'Лимит зарезервирован' : 'Бюджет близок к лимиту',
      title:`Бюджет на ${budget.year} год`,
      evidence:`Согласовано: ${amount(totals.approvedKzt)}. На согласовании: ${amount(totals.submittedKzt)}. Доступно: ${amount(totals.availableKzt)} из ${amount(totals.allocatedKzt)}.`,
      priority:full ? 'critical' : 'high', service:budget.service, occurredAt:budget.updatedAt, ageMs:0,
      action:{kind:'finance', id:budget.id, label:'Открыть бюджет'},
    });
  }
  return sortInsights(results);
}

function sortInsights(items: OperationalInsight[]): OperationalInsight[] {
  return items.sort((a,b) => priorityOrder[b.priority] - priorityOrder[a.priority] || b.ageMs - a.ageMs || a.id.localeCompare(b.id));
}
