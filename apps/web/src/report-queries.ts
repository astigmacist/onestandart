import type {AppState, Incident, Priority, Report} from '../../../packages/domain/src/index';
import {cityLocalInput} from './time';

export type ComplaintStage = 'new' | 'in_progress' | 'review' | 'resolved';
export const complaintStageNames: Record<ComplaintStage, string> = {
  new: 'На разборе', in_progress: 'В работе', review: 'На проверке', resolved: 'Решено',
};
type ReportContext = Pick<AppState, 'incidents' | 'tasks'>;
export interface ReportFilters {
  query: string;
  service: string;
  stage: string;
  priority: string;
  address: string;
  from: string;
  to: string;
  sort: string;
}
export const emptyReportFilters: ReportFilters = {
  query: '', service: 'all', stage: 'all', priority: 'all', address: '', from: '', to: '', sort: 'newest',
};
const priorityRank: Record<Priority, number> = {normal: 0, high: 1, critical: 2};
const normalize = (value: string) => value.trim().toLocaleLowerCase('ru');

/** A complaint stays in progress while any linked assignment still needs execution. */
export function complaintStage(report: Report, state: ReportContext): ComplaintStage {
  if (report.status === 'new' || !report.incidentId) return 'new';
  const incident = state.incidents.find(item => item.id === report.incidentId);
  if (incident?.status === 'resolved') return 'resolved';
  const unfinished = state.tasks.filter(task => task.incidentId === report.incidentId && task.status !== 'closed');
  return unfinished.length > 0 && unfinished.every(task => task.status === 'review') ? 'review' : 'in_progress';
}

export function complaintPriority(report: Report, state: Pick<AppState, 'incidents'>): Priority {
  return state.incidents.find(item => item.id === report.incidentId)?.priority || report.analysis.priority;
}

function validDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function reportFilterError(filters: Pick<ReportFilters, 'from' | 'to'>): string {
  if ((filters.from && !validDay(filters.from)) || (filters.to && !validDay(filters.to))) return 'Проверьте даты в фильтре.';
  if (filters.from && filters.to && filters.from > filters.to) return 'Начало периода должно быть не позже окончания.';
  return '';
}

function matchesDay(createdAt: string, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!Number.isFinite(Date.parse(createdAt))) return false;
  // Calendar days belong to Kyzylorda, regardless of the device time zone.
  const day = cityLocalInput(createdAt).slice(0, 10);
  return (!from || day >= from) && (!to || day <= to);
}

function compare<T extends {id: string; createdAt: string}>(a: T, b: T, sort: string, priority: (item: T) => Priority): number {
  const newest = Date.parse(b.createdAt) - Date.parse(a.createdAt);
  const order = sort === 'priority' ? priorityRank[priority(b)] - priorityRank[priority(a)] || newest
    : sort === 'oldest' ? -newest : newest;
  return order || a.id.localeCompare(b.id);
}

export function queryReports(reports: Report[], state: ReportContext, filters: ReportFilters): Report[] {
  if (reportFilterError(filters)) return [];
  const query = normalize(filters.query), address = normalize(filters.address);
  const stage = filters.stage === 'active' ? 'in_progress' : filters.stage;
  return reports.filter(report =>
    (stage === 'all' || complaintStage(report, state) === stage) &&
    (filters.service === 'all' || report.service === filters.service) &&
    (filters.priority === 'all' || complaintPriority(report, state) === filters.priority) &&
    normalize(`${report.title} ${report.description} ${report.address} ${report.id}`).includes(query) &&
    normalize(report.address).includes(address) &&
    matchesDay(report.createdAt, filters.from, filters.to)
  ).sort((a, b) => compare(a, b, filters.sort, item => complaintPriority(item, state)));
}

export function queryReportIncidents(incidents: Incident[], filters: ReportFilters): Incident[] {
  if (reportFilterError(filters)) return [];
  const query = normalize(filters.query), address = normalize(filters.address);
  return incidents.filter(incident =>
    (filters.stage === 'all' || incident.status === filters.stage) &&
    (filters.service === 'all' || incident.service === filters.service) &&
    (filters.priority === 'all' || incident.priority === filters.priority) &&
    normalize(`${incident.title} ${incident.description} ${incident.address} ${incident.id}`).includes(query) &&
    normalize(incident.address).includes(address) &&
    matchesDay(incident.createdAt, filters.from, filters.to)
  ).sort((a, b) => compare(a, b, filters.sort, item => item.priority));
}
