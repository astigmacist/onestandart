import test from 'node:test';
import assert from 'node:assert/strict';
import type {Incident, Report, Task} from '../packages/domain/src/index.ts';
import {complaintPriority, complaintStage, emptyReportFilters, queryReportIncidents, queryReports, reportFilterError} from '../apps/web/src/report-queries.ts';

const report: Report = {id:'report-a', title:'Мусор у площадки', description:'Контейнер переполнен несколько дней.', address:'улица Абай, 15', lat:44.85, lng:65.5, service:'waste', status:'linked', incidentId:'incident-a', createdAt:'2026-12-04T19:00:00.000Z', analysis:{provider:'rules', service:'waste', priority:'normal', reason:'', duplicates:[]}};
const incident: Incident = {id:'incident-a', title:report.title, description:report.description, address:report.address, lat:report.lat, lng:report.lng, service:'waste', priority:'high', status:'open', assetId:null, createdAt:report.createdAt, updatedAt:report.createdAt};
const task: Task = {id:'task-a', incidentId:incident.id, title:'Вывезти мусор', service:'waste', assignee:'Бригада', status:'review', completionNote:'Площадка очищена.', createdAt:report.createdAt, updatedAt:report.createdAt};

test('complaint stages follow all related tasks and incident acceptance, including reopening', () => {
  assert.equal(complaintStage({...report, status:'new', incidentId:null}, {incidents:[incident], tasks:[task]}), 'new');
  assert.equal(complaintStage(report, {incidents:[incident], tasks:[]}), 'in_progress');
  assert.equal(complaintStage(report, {incidents:[incident], tasks:[task]}), 'review');
  assert.equal(complaintStage(report, {incidents:[incident], tasks:[task, {...task, id:'task-b', status:'in_progress'}]}), 'in_progress');
  assert.equal(complaintStage(report, {incidents:[incident], tasks:[task, {...task, id:'task-b', status:'closed'}]}), 'review');
  assert.equal(complaintStage(report, {incidents:[{...incident, status:'resolved'}], tasks:[{...task, status:'closed'}]}), 'resolved');
  assert.equal(complaintStage(report, {incidents:[incident], tasks:[{...task, status:'in_progress'}]}), 'in_progress');
});

test('report filters combine search, service, review stage, current incident priority and address', () => {
  const state = {incidents:[incident], tasks:[task]};
  const reports = [report, {...report, id:'report-other', service:'water' as const, incidentId:null, status:'new' as const}];
  const filters = {...emptyReportFilters, query:' ПЕРЕПОЛНЕН ', service:'waste', stage:'review', priority:'high', address:'АБАЙ'};
  assert.deepEqual(queryReports(reports, state, filters).map(item => item.id), ['report-a']);
  assert.equal(complaintPriority(report, state), 'high');
  assert.equal(queryReports(reports, state, {...filters, priority:'normal'}).length, 0);
  assert.equal(queryReports(reports, state, {...emptyReportFilters, query:'REPORT-A'}).length, 1);
  assert.equal(queryReports(reports, state, {...filters, address:'Ауэзов'}).length, 0);
  assert.equal(queryReports(reports, {...state, tasks:[]}, {...filters, stage:'active'}).length, 1);
});

test('inclusive date filters use the city day independently of device time zone', () => {
  const previous = process.env.TZ;
  const reports = [
    {...report, id:'before', createdAt:'2026-12-04T18:59:59.999Z'},
    {...report, id:'start', createdAt:'2026-12-04T19:00:00.000Z'},
    {...report, id:'end', createdAt:'2026-12-05T18:59:59.999Z'},
    {...report, id:'after', createdAt:'2026-12-05T19:00:00.000Z'},
  ];
  try {
    for (const zone of ['UTC', 'America/New_York', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      assert.deepEqual(queryReports(reports, {incidents:[], tasks:[]}, {...emptyReportFilters, from:'2026-12-05', to:'2026-12-05', sort:'oldest'}).map(item => item.id), ['start', 'end']);
    }
    assert.equal(queryReports(reports, {incidents:[], tasks:[]}, {...emptyReportFilters, from:'2026-12-06', to:'2026-12-05'}).length, 0);
    assert.match(reportFilterError({from:'2026-02-30', to:''}), /даты/);
    assert.equal(reportFilterError({from:'2028-02-29', to:'2028-02-29'}), '');
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test('priority sorting is stable and does not mutate input; incident tab uses its own status', () => {
  const critical: Report = {...report, id:'critical', incidentId:null, createdAt:'2026-12-01T00:00:00Z', analysis:{...report.analysis, priority:'critical'}};
  const later: Report = {...report, id:'later', createdAt:'2026-12-06T00:00:00Z'};
  const reports = [report, critical, later];
  assert.deepEqual(queryReports(reports, {incidents:[incident], tasks:[]}, {...emptyReportFilters, sort:'priority'}).map(item => item.id), ['critical', 'later', 'report-a']);
  assert.deepEqual(reports.map(item => item.id), ['report-a', 'critical', 'later']);
  const resolved = {...incident, id:'done', status:'resolved' as const};
  assert.deepEqual(queryReportIncidents([incident, resolved], {...emptyReportFilters, stage:'resolved', query:'переполнен', service:'waste', priority:'high', from:'2026-12-05', to:'2026-12-05'}).map(item => item.id), ['done']);
});
