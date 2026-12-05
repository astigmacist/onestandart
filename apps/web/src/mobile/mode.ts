import {Capacitor} from '@capacitor/core';
export const portable=Capacitor.isNativePlatform()||import.meta.env.VITE_PORTABLE==='true'||/^\/demo(?:\/|$)/.test(location.pathname);
