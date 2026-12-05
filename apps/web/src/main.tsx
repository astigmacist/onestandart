import React, {Suspense,lazy} from 'react';
import {createRoot} from 'react-dom/client';
import {Capacitor} from '@capacitor/core';
import './styles.css';
const App=lazy(()=>import('./App'));
const Landing=lazy(()=>import('./landing/Landing'));
const product=Capacitor.isNativePlatform()||/^\/(app|demo)(\/|$)/.test(location.pathname);
createRoot(document.getElementById('root')!).render(<React.StrictMode><Suspense fallback={<div className="startup-screen" role="status">One Standart · Загружаем пространство…</div>}>{product?<App/>:<Landing/>}</Suspense></React.StrictMode>);
if(import.meta.env.PROD&&!Capacitor.isNativePlatform()&&'serviceWorker' in navigator){window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js').catch(()=>{/* The app remains usable if browser policy disallows installation. */});});}
