import type {AppState, Report, Task} from '../../../packages/domain/src/index';

export type ReportStage = 'new' | 'active' | 'resolved';
export function reportStage(report: Report, state: Pick<AppState, 'incidents'>): ReportStage {
  if (report.status === 'new') return 'new';
  return state.incidents.find(incident => incident.id === report.incidentId)?.status === 'resolved' ? 'resolved' : 'active';
}
export const reportStageNames: Record<ReportStage, string> = {new: 'На разборе', active: 'В работе', resolved: 'Решено'};
export function taskIsOverdue(task: Task, now: number): boolean {
  return !!task.dueAt && task.status !== 'closed' && Date.parse(task.dueAt) < now;
}
export function taskAssigneeName(task: Task, state: Pick<AppState, 'staff'>): string {
  return state.staff.find(member => member.id === task.assigneeId)?.fullName || task.assignee;
}
export function queryTasks(tasks: Task[], state: Pick<AppState, 'staff' | 'services'>, filters: {
  status: string; service: string; assignee: string; query: string; deadline: string; sort: string;
}, now: number): Task[] {
  const search = filters.query.trim().toLocaleLowerCase('ru');
  return tasks.filter(task =>
    (filters.status === 'all' || task.status === filters.status) &&
    (filters.service === 'all' || task.service === filters.service) &&
    (filters.assignee === 'all' || (filters.assignee === 'unassigned' ? !task.assigneeId : task.assigneeId === filters.assignee)) &&
    (filters.deadline === 'all' || (filters.deadline === 'overdue' ? taskIsOverdue(task, now) : !task.dueAt)) &&
    `${task.title} ${taskAssigneeName(task, state)} ${state.services.find(service => service.id === task.service)?.name || ''}`.toLocaleLowerCase('ru').includes(search)
  ).sort((a, b) => filters.sort === 'deadline'
    ? (Date.parse(a.dueAt || '') || Infinity) - (Date.parse(b.dueAt || '') || Infinity) || b.updatedAt.localeCompare(a.updatedAt)
    : b.updatedAt.localeCompare(a.updatedAt));
}
