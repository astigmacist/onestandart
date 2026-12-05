import type {AppState,Asset,WastePoint} from '../../../packages/domain/src/index.ts';

/** Only synthetic fleet records; existing assets and operational records are never replaced. */
export function wasteSeed(assets:Asset[],now=new Date().toISOString()):Pick<AppState,'wastePoints'|'wasteVehicles'|'wasteCollections'|'vehicleLocations'>{
 const base={status:'active' as const,createdAt:now,updatedAt:now};
 const wastePoints:WastePoint[]=assets.filter(asset=>asset.service==='waste').sort((a,b)=>a.id.localeCompare(b.id)).map((asset,index)=>({
  ...base,id:'waste-point-'+asset.id,assetId:asset.id,code:'WST-'+String(index+1).padStart(3,'0'),qrToken:'waste_demo_'+asset.id,
  kind:asset.id==='asset-waste-dump'?'dump':'containers',containerCount:asset.id==='asset-waste-dump'?0:4,scheduleNote:'Учебная площадка. График уточняет диспетчер.'
 }));
 return {wastePoints,wasteVehicles:[{...base,id:'vehicle-demo-1',name:'Учебный мусоровоз 01',plate:'DEMO-01'},{...base,id:'vehicle-demo-2',name:'Учебный мусоровоз 02',plate:'DEMO-02'}],wasteCollections:[],vehicleLocations:[]};
}
