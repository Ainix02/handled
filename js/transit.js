// Getting places: live TPG departures + journeys (transport.opendata.ch), address search
// (geo.admin.ch for Switzerland, OpenStreetMap Nominatim as fallback for France),
// and walk / bike / car times (routing.openstreetmap.de). All free, no keys.
import { dateKey, hm, atTime, parseIso, haversine } from './utils.js';
import { getPos } from './where.js';

const API = 'https://transport.opendata.ch/v1';
const OSRM = { walk: 'routed-foot', bike: 'routed-bike', car: 'routed-car' };
export const MODES = { transit: 'Public transport', walk: 'On foot', car: 'Car' };
const cache = new Map();
const enc = encodeURIComponent;

async function getJSON(url, ttl = 30000) {
  const c = cache.get(url);
  if (c && Date.now() - c.at < ttl) return c.data;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const data = await r.json();
  cache.set(url, { at: Date.now(), data });
  return data;
}

export const parseLines = (s) => String(s || '').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
const shortStation = (n) => String(n || '').replace(/^(Genève|Carouge GE|Lancy|Meyrin|Thônex|Onex|Vernier),\s*/, '');

export function lineLabel(category, number) {
  if (/^L\d/.test(String(number || ''))) return `Léman Express ${number}`;
  const kind = { T: 'Tram', B: 'Bus', S: 'S', IR: 'IR', IC: 'IC', RE: 'RE', R: 'R', BAT: 'Boat' }[category] || category || '';
  return `${kind} ${number || ''}`.trim();
}

// ---------- search ----------
export async function searchStops(q) {
  if (!q || q.trim().length < 2) return [];
  const j = await getJSON(`${API}/locations?query=${enc(q)}&type=station`, 300000);
  return (j.stations || []).filter((s) => s.id).slice(0, 8).map((s) => ({ id: s.id, name: s.name, lat: s.coordinate?.x ?? null, lon: s.coordinate?.y ?? null }));
}

// Swiss addresses from geo.admin.ch, French ones from the French national address base (Géoplateforme),
// searched together. OpenStreetMap only if both find nothing.
export async function searchAddress(q) {
  if (!q || q.trim().length < 3) return [];
  const swiss = getJSON(`https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${enc(q)}&type=locations&sr=4326&limit=6`, 300000)
    .then((j) => (j.results || []).map((r) => ({ label: r.attrs.label.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), lat: r.attrs.lat, lon: r.attrs.lon, country: 'CH' })))
    .catch(() => []);
  const french = getJSON(`https://data.geopf.fr/geocodage/search?q=${enc(q)}&limit=4`, 300000)
    .then((j) => (j.features || []).filter((f) => f.properties.score > 0.4).map((f) => ({ label: f.properties.label, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], country: 'FR' })))
    .catch(() => []);
  // geo.admin matches words loosely ("Rue de Lausanne, Genève" can come back as "Rue de Genève, Lausanne"),
  // so also search the street alone, and ask OpenStreetMap, then rank everything below.
  // "Rue X 10, Town" or "Rue X 10 Town": split street from town
  const m = q.includes(',') ? null : q.match(/^(.*?\d+[a-z]?)\s+(\D.*)$/i);
  const [streetPart, townPart] = q.includes(',') ? [q.split(',')[0], q.split(',').slice(1).join(' ')] : m ? [m[1], m[2]] : [q, ''];
  const streetOnly = townPart ? getJSON(`https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${enc(streetPart)}&type=locations&sr=4326&limit=50`, 300000)
    .then((j) => (j.results || []).map((r) => ({ label: r.attrs.label.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), lat: r.attrs.lat, lon: r.attrs.lon, country: 'CH' })))
    .catch(() => []) : Promise.resolve([]);
  const osm = getJSON(`https://nominatim.openstreetmap.org/search?q=${enc(q)}&format=jsonv2&limit=3&countrycodes=ch,fr&addressdetails=1`, 300000)
    .then((j) => j.map((r) => {
      const a = r.address || {};
      const town = a.city || a.town || a.village || a.municipality || '';
      const label = [[a.road, a.house_number].filter(Boolean).join(' '), [a.postcode, town].filter(Boolean).join(' ')].filter(Boolean).join(', ') || r.display_name.split(', ').slice(0, 3).join(', ');
      return { label, lat: Number(r.lat), lon: Number(r.lon), country: (a.country_code || '').toUpperCase() };
    }))
    .catch(() => []);
  const [ch, fr, ch2, os] = await Promise.all([swiss, french, streetOnly, osm]);
  // a 5-digit postcode, "France" or a nearby French town puts French results first
  const frenchFirst = /\b\d{5}\b|france|annemasse|gaillard|ambilly|saint-julien|ferney|thonon|annecy|divonne|gex|archamps|collonges|vetraz|étrembières|etrembieres/i.test(q);
  const seen = new Set();
  let out = (frenchFirst ? [...fr, ...ch, ...ch2, ...os] : [...ch, ...fr, ...ch2, ...os])
    .filter((r) => { const k = r.label.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  // Rank by how well the label matches what was typed: the street as typed first, then the town.
  const norm = (x) => String(x).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const street = norm(streetPart).replace(/\b\d+[a-z]?\b/g, '').replace(/\s+/g, ' ').trim();
  const number = (norm(streetPart).match(/\b\d+[a-z]?\b/) || [])[0];
  const town = norm(townPart).replace(/\b\d{4,5}\b/g, '').trim();
  const score = (r) => {
    const l = norm(r.label);
    let sc = 0;
    if (street && l.replace(/\b\d+[a-z]?\b/g, '').replace(/\s+/g, ' ').trim().startsWith(street)) sc += 4;
    else if (street && l.includes(street)) sc += 2;
    if (town && town.split(' ').every((w) => l.includes(w))) sc += 3;
    if (number && new RegExp(`\\b${number}\\b`).test(l)) sc += 1;
    return sc;
  };
  out = out.map((r, i) => ({ r, i, s: score(r) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.r);
  return out.slice(0, 7);
}

// ---------- departure board ----------
export async function departures(place, from = new Date(), count = 6) {
  if (!place?.stop) return [];
  const lines = parseLines(place.lines);
  const dt = `${dateKey(from)} ${hm(from)}`;
  const param = place.stopId ? `id=${enc(place.stopId)}` : `station=${enc(place.stop)}`;
  const j = await getJSON(`${API}/stationboard?${param}&limit=60&datetime=${enc(dt)}`);
  return (j.stationboard || [])
    .filter((x) => !lines.length || lines.includes(String(x.number)))
    .map((x) => {
      const planned = parseIso(x.stop.departure);
      const prog = parseIso(x.stop.prognosis?.departure);
      return { line: String(x.number), category: x.category, destination: x.to, planned, time: prog || planned, delay: x.stop.delay || 0, realtime: !!prog };
    })
    .filter((d) => d.time >= new Date(from.getTime() - 60000))
    .sort((a, b) => a.time - b.time)
    .slice(0, count);
}

// ---------- where from, where to ----------
const hasXY = (p) => p && p.lat != null && p.lon != null;

// "auto" = where you are now (GPS) if the event is within 3 hours, else where you'd usually be beforehand.
export function resolveOrigin(st, ev) {
  const P = st.settings.places;
  if (ev.from && ev.from !== 'auto') return P[ev.from] ? { label: P[ev.from].label, place: P[ev.from] } : null;
  const start = atTime(ev.date, ev.start);
  const now = new Date();
  const pos = getPos(30);
  if (pos && start > now && start - now < 3 * 3600e3) {
    const id = whereAmI(st, pos);
    if (id) return { label: P[id].label, place: P[id], gps: true };
    return { label: 'where you are', place: { lat: pos.lat, lon: pos.lon }, gps: true };
  }
  const before = new Date(start - 3600e3);
  const workday = before.getDay() >= 1 && before.getDay() <= 5 && before.getHours() >= 8 && before.getHours() < 18;
  const id = workday && P.work ? 'work' : 'home';
  return P[id] ? { label: P[id].label, place: P[id] } : null;
}

// Explicit "going to", else the sport's usual place, else a place named in the title.
export function resolveDestination(st, ev) {
  const P = st.settings.places;
  if (ev.to && P[ev.to]) return P[ev.to];
  if (ev.category === 'sport') {
    const sp = st.sports.find((s) => s.id === ev.sport);
    if (sp?.place && P[sp.place]) return P[sp.place];
  }
  const t = (ev.title || '').toLowerCase();
  const words = t.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 5);
  const hit = Object.entries(P).find(([id, p]) => {
    if (['home', 'work'].includes(id) || !p.label) return false;
    const label = p.label.toLowerCase();
    return t.includes(label) || words.some((w) => label.includes(w));
  });
  return hit ? hit[1] : null;
}

// ---------- leave-by ----------
export async function leaveBy(st, ev) {
  if (!ev.start || ev.from === 'none' || ev.category === 'holiday') return null;
  const s = st.settings;
  const origin = resolveOrigin(st, ev);
  if (!origin) return null;
  const dest = resolveDestination(st, ev);
  // the event's own choice, else how you usually get to that place
  let mode = ev.mode || dest?.mode || s.defaultMode || 'transit';
  if (!MODES[mode]) mode = 'transit';
  const start = atTime(ev.date, ev.start);
  const buffer = Number(s.bufferMin) || 0;
  const arriveBy = new Date(start - buffer * 60000);
  const base = { ev, mode, fromLabel: origin.label, toLabel: dest?.label || '', gps: !!origin.gps };
  const o = origin.place;

  if (dest && o === dest) return null; // already there

  try {
    if (mode !== 'transit') {
      if (!hasXY(o) || !hasXY(dest)) return { ...base, missing: !hasXY(dest) ? `Add an address${dest ? ' to ' + dest.label : ''} to time this` : `Add an address to ${origin.label}` };
      const j = await getJSON(`https://routing.openstreetmap.de/${OSRM[mode]}/route/v1/driving/${o.lon},${o.lat};${dest.lon},${dest.lat}?overview=false`, 3600e3);
      const raw = (j.routes?.[0]?.duration || 0) / 60;
      const extra = mode === 'car' ? raw * 0.25 + (Number(s.carExtraMin) || 0) : mode === 'bike' ? Number(s.bikeExtraMin) || 0 : 0;
      const mins = Math.round(raw + extra);
      const leave = new Date(arriveBy - mins * 60000);
      const verb = { walk: 'walk', bike: 'by bike', car: 'by car' }[mode];
      return { ...base, leave, arrive: arriveBy, how: `${mins} min ${verb}${mode === 'car' ? ', incl. traffic and parking' : ''}`, live: false };
    }

    // public transport: door to door when we have coordinates, stop to stop otherwise
    const ref = (p) => (hasXY(p) && !p.coordsFromStop ? `${p.lat},${p.lon}` : p.stopId || p.stop || (hasXY(p) ? `${p.lat},${p.lon}` : ''));
    const fromRef = ref(o);
    const toRef = dest ? ref(dest) : '';
    if (fromRef && toRef) {
      const fromIsStop = !(hasXY(o) && !o.coordsFromStop) && (o.stopId || o.stop);
      const toIsStop = !(hasXY(dest) && !dest.coordsFromStop) && (dest.stopId || dest.stop);
      const target = new Date(arriveBy - (toIsStop ? (Number(dest.walkMin) || 0) * 60000 : 0));
      const j = await getJSON(`${API}/connections?from=${enc(fromRef)}&to=${enc(toRef)}&date=${dateKey(target)}&time=${hm(target)}&isArrivalTime=1&limit=4`, 60000);
      const best = (j.connections || [])
        .map((c) => ({ c, dep: parseIso(c.from.prognosis?.departure || c.from.departure), arr: parseIso(c.to.prognosis?.arrival || c.to.arrival) }))
        .filter((x) => x.dep && x.arr && x.arr <= target)
        .sort((a, b) => b.dep - a.dep)[0];
      if (best) {
        const secs = best.c.sections || [];
        const rides = secs.filter((x) => x.journey);
        const ride = rides[0];
        // minutes of a walking section: its own duration, else the gap between its times
        const walkMins = (x) => {
          if (!x || x.journey || !x.walk) return 0;
          const d = x.walk.duration;
          let m = typeof d === 'number' ? d / 60
            : typeof d === 'string' && /\d+:\d+/.test(d) ? d.split(':').map(Number).reduce((a, n, i, arr) => a + n * 60 ** (arr.length - 1 - i), 0) / 60
            : 0;
          if (!m) {
            const a = parseIso(x.departure?.departure), b = parseIso(x.arrival?.arrival);
            if (a && b) m = (b - a) / 60000;
          }
          return Math.round(m);
        };
        const parts = [];
        if (!ride) parts.push('Walk all the way, it is quicker');
        else {
          const w1 = walkMins(secs[0]) || (fromIsStop ? Number(o.walkMin) || 0 : 0);
          if (w1) parts.push(`${w1} min walk to ${shortStation(ride.departure.station?.name)}`);
          parts.push(`${lineLabel(ride.journey.category, ride.journey.number)} at ${hm(parseIso(ride.departure.prognosis?.departure || ride.departure.departure))}`);
          if (rides.length > 1) parts.push(`change to ${rides.slice(1).map((r) => `${lineLabel(r.journey.category, r.journey.number)} at ${shortStation(r.departure.station?.name)}`).join(', then ')}`);
          const last = rides[rides.length - 1];
          const w2 = walkMins(secs[secs.length - 1]) || (toIsStop ? Number(dest.walkMin) || 0 : 0);
          parts.push(`off at ${shortStation(last.arrival.station?.name)}${w2 ? `, ${w2} min walk` : ''}`);
        }
        const how = parts.join(', ');
        return {
          ...base,
          leave: new Date(best.dep - (fromIsStop ? (Number(o.walkMin) || 0) * 60000 : 0)),
          arrive: best.arr, how, live: !!ride?.departure?.prognosis?.departure,
        };
      }
    }
    // no destination known: next tram from the origin stop + the event's ride estimate
    if (o.stop) {
      const ride = Number(ev.rideMin ?? s.defaultRideMin) || 0;
      const latest = new Date(arriveBy - (ride + 5) * 60000);
      const deps = await departures(o, new Date(latest - 45 * 60000), 40);
      const dep = deps.filter((d) => d.time <= latest).pop();
      if (dep) return { ...base, leave: new Date(dep.time - (Number(o.walkMin) || 0) * 60000), arrive: new Date(dep.time.getTime() + ride * 60000), how: `${lineLabel(dep.category, dep.line)} at ${hm(dep.time)}, about ${ride} min ride`, live: dep.realtime };
    }
    return { ...base, missing: 'Pick where it is to time this' };
  } catch (e) {
    console.warn('leaveBy failed', e);
    return null;
  }
}

export function whereAmI(st, pos) {
  let best = null;
  for (const [id, p] of Object.entries(st.settings.places)) {
    if (!hasXY(p)) continue;
    const d = haversine(pos, { lat: p.lat, lon: p.lon });
    if (d < 400 && (!best || d < best.d)) best = { id, d };
  }
  return best?.id || null;
}
