export const rad = Math.PI / 180;
export const proxy = location.hostname === 'wp.local' ? 'https://adsbproxy.local' : '/proxy';
let resting = false;
export const rest = on => { resting = on; };
export const away = () => resting || document.hidden;

export const wait = ms => new Promise(r => setTimeout(r, ms));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
export const num = n => whole.format(n);

export const prefs = { imperial: false, h12: false, light: false };
export const distance = k => (prefs.imperial ? `${num(k * 0.621371)} mi` : `${num(k)} km`);
export const speed = kmh => (prefs.imperial ? `${num(kmh * 0.621371)} mph` : `${num(kmh)} km/h`);
export const heat = c => Math.round(prefs.imperial ? c * 1.8 + 32 : c);

export const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export const post = m => window.chrome?.webview?.postMessage(JSON.stringify(m));

export function recall(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

export function remember(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export async function json(url, options) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000), ...options });
  if (!r.ok) throw Object.assign(new Error(String(r.status)), { status: r.status, retry: +r.headers.get('Retry-After') || 0 });
  return r.json();
}

export function angle(lat1, lon1, lat2, lon2) {
  const a = Math.sin(lat1 * rad) * Math.sin(lat2 * rad) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
  return Math.acos(clamp(a, -1, 1)) / rad;
}

export const km = (lat1, lon1, lat2, lon2) => angle(lat1, lon1, lat2, lon2) * 111.195;

export const degrees = (lat, lon) => `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`;

const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = d => points[Math.round(d / 45) % 8];

export function span(minutes) {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

export const about = m => (m < 300 ? span(m) : m < 2880 ? `${Math.round(m / 60)} hours` : `${Math.round(m / 1440)} days`);

export function since(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 2 * 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}
