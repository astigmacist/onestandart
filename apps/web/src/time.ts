export const CITY_TIME_ZONE = 'Asia/Qyzylorda';
const cityParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: CITY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function cityLocalInput(value: string | number | Date): string {
  const parts = Object.fromEntries(cityParts.formatToParts(new Date(value)).map(part => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
export function cityNowLocalInput(): string { return cityLocalInput(Date.now()); }

/** datetime-local contains no timezone. Interpret it as city time, on every device. */
export function cityLocalInputToIso(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw new Error('Укажите дату и время в Кызылорде.');
  const target = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0, 16) !== value) throw new Error('Проверьте дату и время.');
  let instant = target;
  for (let attempt = 0; attempt < 3; attempt++) {
    const represented = Date.parse(`${cityLocalInput(instant)}:00Z`);
    instant += target - represented;
  }
  if (cityLocalInput(instant) !== value) throw new Error('Это время недоступно в часовом поясе города.');
  return new Date(instant).toISOString();
}
