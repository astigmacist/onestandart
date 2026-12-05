export interface WastePosition {lat:number;lng:number;accuracy:number;capturedAt:string}

/** Requested only by an explicit user action; no background location subscription. */
export function getWastePosition(): Promise<WastePosition> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      reject(new Error('Геолокация недоступна. Откройте приложение по HTTPS или укажите причину отсутствия GPS.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(position => {
      const {latitude:lat,longitude:lng,accuracy} = position.coords;
      if (![lat,lng,accuracy,position.timestamp].every(Number.isFinite) || accuracy < 0) {
        reject(new Error('Устройство вернуло некорректные координаты. Повторите определение GPS.'));
        return;
      }
      resolve({lat,lng,accuracy,capturedAt:new Date(position.timestamp).toISOString()});
    }, error => reject(new Error(error.code === 1
      ? 'Доступ к геолокации не разрешён. Разрешите его в настройках браузера или укажите причину отсутствия GPS.'
      : error.code === 3 ? 'Не удалось определить координаты за 15 секунд. Повторите попытку или укажите причину отсутствия GPS.'
      : 'Устройство не определило координаты. Проверьте геолокацию и повторите попытку.')),
    {enableHighAccuracy:true,timeout:15000,maximumAge:0});
  });
}
