// Last known GPS position, shared by the Today screen and leave-by planning.
const KEY = 'handled.pos';

export function setPos(p) {
  localStorage.setItem(KEY, JSON.stringify({ lat: p.lat, lon: p.lon, at: Date.now() }));
}

export function getPos(maxAgeMin = 30) {
  try {
    const p = JSON.parse(localStorage.getItem(KEY));
    if (p && Date.now() - p.at < maxAgeMin * 60000) return p;
  } catch {}
  return null;
}
