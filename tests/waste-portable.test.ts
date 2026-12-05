import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../apps/api/src/app.ts';
import {createPortableClient} from '../apps/web/src/mobile/PortableClient.ts';
import {BrowserStore} from '../apps/web/src/mobile/BrowserStore.ts';
import type {AppState,WasteCollection} from '../packages/domain/src/index.ts';
async function seed(){const app=createApp({dbPath:':memory:',serveStatic:false});const state=(await app.inject('/api/state')).json<AppState>();await app.close();return state;}
const payload={requestId:'portable-collection',pointId:'waste-point-asset-1',vehicleId:'vehicle-demo-1',outcome:'collected',note:'',confirmed:true,gpsMissingReason:'Разрешение геолокации не выдано на устройстве.'};

test('portable v3 waste migration preserves all prior tables and rolls back on quota failure',async()=>{
 const initial=await seed();let saved:string|null=null;
 const storage={getItem:()=>saved,setItem:(_key:string,value:string)=>{saved=value;}};
 new BrowserStore(initial,storage);const old=JSON.parse(saved!);old.version=3;
 for(const key of ['wastePoints','wasteVehicles','wasteCollections','vehicleLocations'])delete old.rows[key];
 saved=JSON.stringify(old);const original=saved;
 assert.throws(()=>new BrowserStore(initial,{getItem:()=>saved,setItem:()=>{throw new Error('quota');}}),/quota/);assert.equal(saved,original);
 const store=new BrowserStore(initial,storage);assert.equal(JSON.parse(saved).version,5);
 for(const key of Object.keys(old.rows))assert.deepEqual(JSON.parse(saved).rows[key],old.rows[key]);
 assert.equal(store.state().wastePoints.length,3);
 const second=new BrowserStore(initial,storage);assert.deepEqual(second.state(),store.state());
 const corrupt=JSON.parse(saved);delete corrupt.rows.vehicleLocations;saved=JSON.stringify(corrupt);const corrupted=saved;
 assert.throws(()=>new BrowserStore(initial,storage),/прочитать/);assert.equal(saved,corrupted);
});

test('portable collection and GPS share HTTP validation, persist immutable receipts and roll back all related writes',async()=>{
 const initial=await seed();let saved:string|null=null,full=false;
 const storage={getItem:()=>saved,setItem:(_key:string,value:string)=>{if(full)throw new Error('quota');saved=value;}};
 const client=createPortableClient(initial,storage);
 await assert.rejects(()=>client.request('/waste/collections','resident','POST',payload),/недоступно/);
 await assert.rejects(()=>client.request('/waste/collections','crew','POST',payload,'staff-demo-roads'),/не обслуживает/);
 const gps={lat:44.843,lng:65.487,accuracy:15,capturedAt:new Date().toISOString()},withGps={...payload,gps};delete (withGps as {gpsMissingReason?:string}).gpsMissingReason;
 const before=saved;full=true;
 await assert.rejects(()=>client.request('/waste/collections','crew','POST',withGps,'staff-demo-waste'),/quota/);assert.equal(saved,before);
 full=false;
 const {collection}=await client.request<{collection:WasteCollection}>('/waste/collections','crew','POST',withGps,'staff-demo-waste');
 const reopened=createPortableClient(initial,storage),state=await reopened.request<AppState>('/state','manager');
 assert.deepEqual(state.wasteCollections,[collection]);assert.equal(state.vehicleLocations[0].collectionId,collection.id);
 assert.deepEqual((await reopened.request<{collection:WasteCollection}>('/waste/collections','crew','POST',withGps,'staff-demo-waste')).collection,collection);
 assert.equal((await reopened.request<AppState>('/state','manager')).wasteCollections.length,1);
 await assert.rejects(()=>client.request('/waste/collections','crew','POST',{...withGps,note:'Изменение прежней записи'},'staff-demo-waste'),/уже использован/);
 await assert.rejects(()=>client.request('/waste/vehicles/vehicle-demo-1/location','crew','POST',{gps:{...gps,accuracy:-1}},'staff-demo-waste'),/Проверьте/);
});
