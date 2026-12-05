import test from 'node:test';
import assert from 'node:assert/strict';
import {cityLocalInput, cityLocalInputToIso} from '../apps/web/src/time.ts';
import {queryTasks, reportStage, taskIsOverdue} from '../apps/web/src/task-queries.ts';
import {services, type Task, type StaffMember} from '../packages/domain/src/index.ts';

test('city date entry round-trips independently of device timezone and rejects invalid calendar dates', () => {
  const previous = process.env.TZ;
  try {
    for (const zone of ['America/New_York', 'Asia/Tokyo', 'UTC']) {
      process.env.TZ = zone;
      assert.equal(cityLocalInputToIso('2026-12-05T09:00'), '2026-12-05T04:00:00.000Z');
      assert.equal(cityLocalInput('2026-12-05T04:00:00.000Z'), '2026-12-05T09:00');
    }
    for (const value of ['2026-02-30T09:00', '2026-12-05T25:00', '', '2026-12-05']) assert.throws(() => cityLocalInputToIso(value));
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test('work queue uses current employee name, combines filters and excludes closed work from overdue', () => {
  const base: Task = {id:'a',incidentId:null,title:'Осмотреть арык',service:'drainage',assignee:'Старое имя',assigneeId:'person',status:'in_progress',completionNote:'',createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-05T00:00:00Z',dueAt:'2026-12-04T00:00:00Z'};
  const tasks = [base, {...base,id:'b',status:'closed' as const}, {...base,id:'c',dueAt:undefined,assigneeId:undefined}];
  const state = {services,staff:[{id:'person',fullName:'Новое имя'} as StaffMember]};
  const filters = {status:'all',service:'drainage',assignee:'person',query:'Новое имя',deadline:'overdue',sort:'deadline'};
  assert.deepEqual(queryTasks(tasks,state,filters,Date.parse('2026-12-05T00:00:00Z')).map(task=>task.id),['a']);
  assert.equal(taskIsOverdue(tasks[1],Date.now()),false);
  assert.deepEqual(queryTasks(tasks,state,{...filters,query:'',assignee:'unassigned',deadline:'undated'},Date.now()).map(task=>task.id),['c']);
});

test('linked report status follows resolution and reopening of its incident', () => {
  const report = {status:'linked',incidentId:'incident'} as Parameters<typeof reportStage>[0];
  assert.equal(reportStage(report,{incidents:[{id:'incident',status:'resolved'} as never]}),'resolved');
  assert.equal(reportStage(report,{incidents:[{id:'incident',status:'open'} as never]}),'active');
});
