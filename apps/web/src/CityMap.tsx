import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Asset, Incident } from '../../../packages/domain/src/index';
import { serviceName } from './data';
type Props={incidents:Incident[];assets:Asset[];onSelect:(id:string)=>void;onSelectAsset?:(id:string)=>void;showAssets?:boolean;compact?:boolean};
export default function CityMap({incidents,assets,onSelect,onSelectAsset,showAssets=true,compact=false}:Props){
 const element=useRef<HTMLDivElement>(null), map=useRef<L.Map|null>(null), layers=useRef<L.LayerGroup|null>(null), select=useRef(onSelect),selectAsset=useRef(onSelectAsset);const [tileError,setTileError]=useState(false);
 select.current=onSelect;selectAsset.current=onSelectAsset;
 useEffect(()=>{if(!element.current)return;const m=L.map(element.current,{zoomControl:false,scrollWheelZoom:!compact}).setView([44.849,65.505],compact?13:14);map.current=m;
 L.control.zoom({position:'bottomright'}).addTo(m);
 L.tileLayer(import.meta.env.VITE_MAP_TILE_URL||'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).on('tileerror',()=>setTileError(true)).addTo(m);
 layers.current=L.layerGroup().addTo(m);const resize=new ResizeObserver(()=>m.invalidateSize());resize.observe(element.current);return()=>{resize.disconnect();m.remove();map.current=null;};},[compact]);
 useEffect(()=>{const group=layers.current;if(!group)return;group.clearLayers();
 if(showAssets)assets.forEach(a=>{const marker=L.circleMarker([a.lat,a.lng],{radius:5,color:'#fff',weight:2,fillColor:a.status==='normal'?'#7797ee':'#d99d3a',fillOpacity:1}).addTo(group);const text=document.createElement('div');text.textContent=`${a.name} · ${serviceName(a.service)}`;marker.bindTooltip(text);marker.on('click',()=>selectAsset.current?.(a.id));});
 incidents.forEach(i=>{const color=i.status==='resolved'?'#8a97b5':i.priority==='critical'?'#c14a51':i.priority==='high'?'#d59a32':'#1B48E8';const marker=L.circleMarker([i.lat,i.lng],{radius:compact?9:11,color:'#fff',weight:3,fillColor:color,fillOpacity:1}).addTo(group);const text=document.createElement('div');text.textContent=i.title;marker.bindTooltip(text);marker.on('click',()=>select.current(i.id));});
 },[incidents,assets,showAssets,compact]);
 return <div className={`city-map ${compact?'compact':''}`}><div ref={element} className="map-canvas" role="region" aria-label="Карта объектов и инцидентов Кызылорды"/>{tileError&&<div className="map-warning">Подложка карты временно недоступна. Список объектов доступен рядом.</div>}</div>;
}
