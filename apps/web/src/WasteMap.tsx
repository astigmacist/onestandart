import {useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type {AppState,VehicleLocation} from '../../../packages/domain/src/index';
import {formatDate} from './data';
import './waste-tools.css';

export function latestVehicleLocations(state:Pick<AppState,'vehicleLocations'>):VehicleLocation[]{
  const latest=new Map<string,VehicleLocation>();
  for(const entry of state.vehicleLocations){
    const old=latest.get(entry.vehicleId);
    if(!old||Date.parse(entry.gps.capturedAt)>Date.parse(old.gps.capturedAt))latest.set(entry.vehicleId,entry);
  }
  return [...latest.values()];
}

export function WasteMap({state,pointId,vehicleId,onSelectPoint}:{state:AppState;pointId?:string;vehicleId?:string;onSelectPoint?:(id:string)=>void}){
  const element=useRef<HTMLDivElement>(null),map=useRef<L.Map|null>(null),layers=useRef<L.LayerGroup|null>(null),select=useRef(onSelectPoint),focus=useRef<string|null>(null);
  const [tileError,setTileError]=useState(false),[now,setNow]=useState(Date.now());select.current=onSelectPoint;
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer)},[]);
  useEffect(()=>{
    if(!element.current)return;
    const next=L.map(element.current,{zoomControl:false,scrollWheelZoom:false}).setView([44.849,65.505],13);map.current=next;
    L.control.zoom({position:'bottomright'}).addTo(next);
    L.tileLayer(import.meta.env.VITE_MAP_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).on('tileerror',()=>setTileError(true)).addTo(next);
    layers.current=L.layerGroup().addTo(next);
    const resize=new ResizeObserver(()=>next.invalidateSize());resize.observe(element.current);
    return()=>{resize.disconnect();next.remove();map.current=null;layers.current=null};
  },[]);
  useEffect(()=>{
    const group=layers.current,current=map.current;if(!group||!current)return;group.clearLayers();
    const bounds:L.LatLngTuple[]=[];
    for(const point of state.wastePoints){
      const asset=state.assets.find(item=>item.id===point.assetId);if(!asset)continue;
      const coords:L.LatLngTuple=[asset.lat,asset.lng];bounds.push(coords);
      const marker=L.circleMarker(coords,{radius:point.id===pointId?10:7,fillColor:point.status==='inactive'?'#8893a3':point.kind==='dump'?'#cc8732':'#1b48e8',color:'#fff',weight:2,fillOpacity:1}).addTo(group);
      const tip=document.createElement('div');tip.textContent=`${point.code} · ${asset.name} · ${asset.address}`;marker.bindTooltip(tip);marker.on('click',()=>select.current?.(point.id));
    }
    const locations=latestVehicleLocations(state);
    for(const location of locations){
      const stale=now-Date.parse(location.gps.capturedAt)>5*60*1000;
      const tip=document.createElement('div');tip.textContent=`${location.vehicleName} · ${location.vehiclePlate}\n${formatDate(location.gps.capturedAt)} · ±${Math.round(location.gps.accuracy)} м${stale?' · Последняя отметка':''}`;
      const marker=L.marker([location.gps.lat,location.gps.lng],{icon:L.divIcon({className:`waste-marker-truck ${stale?'stale':''}`,html:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 3h14v13H1zM15 8h4l3 4v4h-7"/><circle cx="5.5" cy="18" r="2.5"/><circle cx="18.5" cy="18" r="2.5"/></svg>',iconSize:[32,32],iconAnchor:[16,16]}),keyboard:true,title:tip.textContent}).addTo(group);marker.bindTooltip(tip);
      if(location.vehicleId===vehicleId)L.circle([location.gps.lat,location.gps.lng],{radius:Math.min(location.gps.accuracy,10000),weight:1,color:stale?'#8893a3':'#117a62',fillOpacity:.08}).addTo(group);
    }
    // Focus changes are deliberate; incoming updates do not interrupt map panning.
    const focusKey=`${pointId||''}:${vehicleId||''}`;
    if(focus.current!==focusKey){
      const point=state.wastePoints.find(item=>item.id===pointId),asset=state.assets.find(item=>item.id===point?.assetId),location=locations.find(item=>item.vehicleId===vehicleId);
      if(location)current.setView([location.gps.lat,location.gps.lng],16);
      else if(asset)current.setView([asset.lat,asset.lng],17);
      else if(bounds.length)current.fitBounds(bounds,{padding:[32,32],maxZoom:14});
      focus.current=focusKey;
    }
  },[state,pointId,vehicleId,now]);
  return <div><div className="waste-tracking-map"><div ref={element} className="map-canvas" role="region" aria-label="Карта площадок и последних GPS-отметок мусоровозов"/>{tileError&&<div className="map-warning">Подложка недоступна. Адреса и GPS-отметки сохранены в карточках.</div>}</div><div className="waste-map-legend"><span><i/>Площадка</span><span><i className="vehicle"/>GPS мусоровоза</span><span><i className="stale"/>Отметка старше 5 минут</span></div><p className="waste-map-caption">Мусоровоз отображается после передачи координат. Положение обновляется по действию сотрудника.</p></div>;
}
