import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { services, type AppState, type AuditEvent, type Role } from '../../../packages/domain/src/index.ts';

export type Table = 'reports' | 'incidents' | 'tasks' | 'assets' | 'events' | 'cases' | 'dependencies' | 'observations' | 'simulations' | 'plans' | 'organizations' | 'departments' | 'positions' | 'staff' | 'wastePoints' | 'wasteVehicles' | 'wasteCollections' | 'vehicleLocations' | 'budgets' | 'expenses';
export class Store {
  readonly db: DatabaseSync;
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');
    this.db.exec(`CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
    for (const table of ['reports','incidents','tasks','assets','events','cases','dependencies','observations','simulations','plans','organizations','departments','positions','staff','wastePoints','wasteVehicles','wasteCollections','vehicleLocations','budgets','expenses']) {
      this.db.exec(`CREATE TABLE IF NOT EXISTS ${table} (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)));`);
    }
  }
  all<T>(table: Table): T[] {
    return (this.db.prepare(`SELECT data FROM ${table} ORDER BY rowid DESC`).all() as {data:string}[]).map(row => JSON.parse(row.data));
  }
  get<T>(table: Table, id: string): T | undefined {
    const row = this.db.prepare(`SELECT data FROM ${table} WHERE id=?`).get(id) as {data:string}|undefined;
    return row ? JSON.parse(row.data) : undefined;
  }
  put<T extends {id:string}>(table: Table, item: T): T {
    this.db.prepare(`INSERT INTO ${table}(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`).run(item.id,JSON.stringify(item));
    return item;
  }
  remove(table: Table, id: string): void {
    this.db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
  }
  transaction<T>(action: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value=action(); this.db.exec('COMMIT'); return value; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  event(entityId: string, action: string, actor: Role, details: string, identity?:Pick<AuditEvent,'actorId'|'actorName'>): AuditEvent {
    return this.put('events',{id:randomUUID(),entityId,action,actor,details,...identity,createdAt:new Date().toISOString()});
  }
  state(): AppState {
    return {mode:'demo',services,reports:this.all('reports'),incidents:this.all('incidents'),tasks:this.all('tasks'),assets:this.all('assets'),events:this.all('events'),cases:this.all('cases'),dependencies:this.all('dependencies'),observations:this.all('observations'),simulations:this.all('simulations'),plans:this.all('plans'),organizations:this.all('organizations'),departments:this.all('departments'),positions:this.all('positions'),staff:this.all('staff'),wastePoints:this.all('wastePoints'),wasteVehicles:this.all('wasteVehicles'),wasteCollections:this.all('wasteCollections'),vehicleLocations:this.all('vehicleLocations'),budgets:this.all('budgets'),expenses:this.all('expenses')};
  }
  close() { this.db.close(); }
}
