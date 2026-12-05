const tokenPattern = /^[A-Za-z0-9_-]{1,80}$/;
export const WASTE_PUBLIC_ORIGIN = 'https://one.ctandart.kz';

/** QR is an object reference, never a command or an arbitrary navigation target. */
export function parseWasteCode(raw: string, currentOrigin = WASTE_PUBLIC_ORIGIN): string | null {
  const input = raw.trim();
  if (tokenPattern.test(input)) return input;
  try {
    const url = new URL(input);
    if (![WASTE_PUBLIC_ORIGIN, currentOrigin].includes(url.origin) || !['http:', 'https:'].includes(url.protocol)) return null;
    if (!/^\/(app|demo)\/?$/.test(url.pathname) || url.username || url.password || url.hash) return null;
    if (url.searchParams.getAll('waste').length !== 1) return null;
    const token = url.searchParams.get('waste') || '';
    return tokenPattern.test(token) ? token : null;
  } catch { return null; }
}

export function wastePointUrl(token: string, origin = WASTE_PUBLIC_ORIGIN): string {
  if (!tokenPattern.test(token)) throw new Error('Некорректный код площадки.');
  return new URL(`/app/?waste=${encodeURIComponent(token)}`, /^https?:\/\//.test(origin) ? origin : WASTE_PUBLIC_ORIGIN).href;
}
