/** Saved in the browser. Raise VERSION when the shape changes. */
const KEY = 'hollowmarket.settings', VERSION = 1;
export interface Settings { sensitivity: number; invertY: boolean; quality: 'high' | 'low' }
const DEFAULTS: Settings = { sensitivity: 1, invertY: false, quality: 'high' };

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return raw?.version === VERSION ? { ...DEFAULTS, ...raw.data } : { ...DEFAULTS };
  } catch { return { ...DEFAULTS }; }
}
export function saveSettings(data: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify({ version: VERSION, data })); } catch { /* private window */ }
}
