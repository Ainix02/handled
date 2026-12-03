export const pad = (n) => String(n).padStart(2, '0');
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const atTime = (key, hhmm) => { const d = parseKey(key); const [h, m] = (hhmm || '00:00').split(':').map(Number); d.setHours(h, m, 0, 0); return d; };
export const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);

export const fmtDay = (d, opts) => d.toLocaleDateString('en-GB', opts || { weekday: 'long', day: 'numeric', month: 'long' });
export const fmtShort = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

export function relDay(key) {
  if (!key) return '';
  const diff = daysBetween(dateKey(), key);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff < 0) return `${-diff} days ago`;
  return fmtShort(parseKey(key));
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

// Swiss transport API returns "+0100"; Safari needs "+01:00".
export const parseIso = (s) => (s ? new Date(String(s).replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) : null);

export function haversine(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const CATEGORIES = {
  sport: { label: 'Sport' },
  appointment: { label: 'Appointment' },
  holiday: { label: 'Holiday' },
  other: { label: 'Other' },
};

export const REPEATS = { none: 'Once', daily: 'Every day', weekly: 'Every week', biweekly: 'Every 2 weeks', monthly: 'Every month' };
export const FEELS = { 1: 'Rough', 2: 'Meh', 3: 'Okay', 4: 'Good', 5: 'Great' };

export function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location is not available in this browser'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(new Error(e.message || 'Could not get your location')),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 }
    );
  });
}
