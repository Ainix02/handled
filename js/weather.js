import { get } from './store.js';
import { pad } from './utils.js';

// Open-Meteo: free, no API key. Falls back to Geneva until Home is set.
const GENEVA = { lat: 46.2044, lon: 6.1432 };
const CACHE = 'handled.wx';

export function weatherPlace() {
  const h = get().settings.places.home;
  return h && h.lat != null ? { lat: h.lat, lon: h.lon, label: 'Home', exact: true } : { ...GENEVA, label: 'Geneva', exact: false };
}

export async function getWeather() {
  const p = weatherPlace();
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(CACHE)); } catch {}
  if (cached && cached.lat === p.lat && cached.lon === p.lon && Date.now() - cached.at < 30 * 60000) return cached.data;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}`
    + '&hourly=temperature_2m,apparent_temperature,precipitation_probability,uv_index,weather_code'
    + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,weather_code'
    + '&timezone=auto&forecast_days=7';
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Weather unavailable');
    const data = await r.json();
    localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), lat: p.lat, lon: p.lon, data }));
    return data;
  } catch (e) {
    if (cached) return cached.data; // offline: use the last forecast we have
    throw e;
  }
}

export function hoursRange(wx, key, h0, h1) {
  const out = [];
  if (!wx) return out;
  for (let h = Math.max(0, h0); h <= Math.min(23, h1); h++) {
    const i = wx.hourly.time.indexOf(`${key}T${pad(h)}:00`);
    if (i < 0) continue;
    out.push({
      h,
      temp: wx.hourly.temperature_2m[i],
      feels: wx.hourly.apparent_temperature[i],
      rain: wx.hourly.precipitation_probability[i] ?? 0,
      uv: wx.hourly.uv_index[i] ?? 0,
      code: wx.hourly.weather_code[i],
    });
  }
  return out;
}

export function conditions(wx, key, h0, h1, s) {
  const hs = hoursRange(wx, key, h0, h1);
  if (!hs.length) return null;
  return {
    rain: Math.max(...hs.map((x) => x.rain)) >= s.rainProb,
    cold: Math.min(...hs.map((x) => x.feels)) < s.coldBelow,
    sun: Math.max(...hs.map((x) => x.uv)) >= s.uvAbove,
    hours: hs,
  };
}

export function daySummary(wx, key) {
  if (!wx) return null;
  const i = wx.daily.time.indexOf(key);
  if (i < 0) return null;
  return {
    max: wx.daily.temperature_2m_max[i],
    min: wx.daily.temperature_2m_min[i],
    rain: wx.daily.precipitation_probability_max[i] ?? 0,
    uv: wx.daily.uv_index_max[i] ?? 0,
    code: wx.daily.weather_code[i],
  };
}

export function describe(code) {
  if (code == null) return '';
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code <= 48) return 'Foggy';
  if (code <= 57) return 'Drizzle';
  if (code <= 65) return 'Rain';
  if (code <= 67) return 'Freezing rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Showers';
  if (code <= 86) return 'Snow showers';
  return 'Thunderstorms';
}
