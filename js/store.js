import { uid, dateKey, addDays } from './utils.js';

const KEY = 'handled.v1';
let state = null;
const subs = new Set();

const PILATES = { id: 'pilates', name: 'Pilates', outdoor: false, place: '', gear: ['Grip socks', 'Leggings', 'Fitted top', 'Small towel', 'Water bottle'] };

function nextDow(dow) {
  const d = new Date();
  return dateKey(addDays(d, (dow - d.getDay() + 7) % 7));
}

export const place = (label, extra = {}) => ({ label, category: 'other', mode: 'transit', address: '', lat: null, lon: null, stop: '', stopId: '', walkMin: 5, lines: '12, 17', ...extra });

export function seed() {
  const t = new Date();
  const k = (n) => dateKey(addDays(t, n));
  return {
    version: 1,
    settings: {
      name: '',
      briefingTime: '07:00',
      eveningTime: '20:30',
      eveningAfter: '18:00',
      notifications: false,
      leaveAlertMin: 10,
      bufferMin: 5,
      defaultRideMin: 20,
      defaultMode: 'transit',
      carExtraMin: 10,
      bikeExtraMin: 3,
      coldBelow: 8,
      rainProb: 40,
      uvAbove: 5,
      weeklyGoal: 3,
      places: {
        home: place('Home', { category: 'base', walkMin: 5 }),
        work: place('Work', { category: 'base', walkMin: 4 }),
        gym: place('Gym', { category: 'sport', walkMin: 3 }),
      },
    },
    sports: [
      { id: 'gym', name: 'Gym', outdoor: false, gear: ['Gym shoes', 'Shorts or leggings', 'Sports top', 'Socks', 'Towel', 'Water bottle', 'Padlock'] },
      { id: 'run', name: 'Running', outdoor: true, gear: ['Running shoes', 'Running top', 'Shorts or tights', 'Socks', 'Headphones', 'Water bottle'] },
      { id: 'swim', name: 'Swimming', outdoor: false, gear: ['Swimsuit', 'Goggles', 'Swim cap', 'Towel', 'Flip-flops', 'Shampoo', 'Padlock'] },
      { id: 'climb', name: 'Climbing', outdoor: false, gear: ['Climbing shoes', 'Chalk bag', 'Harness', 'Water bottle', 'Snack'] },
      { id: 'yoga', name: 'Yoga', outdoor: false, gear: ['Yoga mat', 'Comfortable clothes', 'Water bottle'] },
      PILATES,
    ],
    rules: [
      { id: uid(), when: 'rain', scope: 'day', items: ['Rain jacket', 'Umbrella'] },
      { id: uid(), when: 'rain', scope: 'outdoor', items: ['Spare dry socks', 'Bag for wet kit'] },
      { id: uid(), when: 'cold', scope: 'day', items: ['Extra layer', 'Gloves'] },
      { id: uid(), when: 'cold', scope: 'outdoor', items: ['Thermal base layer', 'Beanie'] },
      { id: uid(), when: 'sun', scope: 'day', items: ['Sunscreen', 'Sunglasses'] },
      { id: uid(), when: 'sun', scope: 'outdoor', items: ['Cap'] },
      { id: uid(), when: 'evening', scope: 'sport', items: ['Snack for after'] },
      { id: uid(), when: 'evening', scope: 'outdoor', items: ['Head torch', 'Reflective vest'] },
    ],
    events: [
      { id: uid(), sample: true, title: 'Gym', category: 'sport', sport: 'gym', date: k(0), start: '18:30', end: '19:30', from: 'work', to: 'gym', rideMin: 15, bring: [], notes: '' },
      { id: uid(), sample: true, title: 'Dentist', category: 'appointment', date: k(1), start: '10:00', end: '10:45', from: 'work', to: '', rideMin: 12, bring: ['ID card', 'Health insurance card'], notes: '' },
      { id: uid(), sample: true, title: 'Evening run', category: 'sport', sport: 'run', date: k(1), start: '19:00', end: '19:45', from: 'none', to: '', bring: [], notes: 'Lakeside loop' },
      { id: uid(), sample: true, title: 'Dinner with friends', category: 'other', date: k(2), start: '20:00', end: '', from: 'home', to: '', rideMin: 15, bring: ['Bottle of wine'], notes: '' },
      { id: uid(), sample: true, title: 'Swim', category: 'sport', sport: 'swim', date: k(3), start: '07:30', end: '08:15', from: 'home', to: '', rideMin: 10, bring: [], notes: '' },
      { id: uid(), sample: true, title: 'Lisbon', category: 'holiday', date: k(24), endDate: k(31), start: '', end: '', from: 'none', to: '', bring: ['Passport', 'Travel adapter', 'Phone charger'], notes: 'Confirm hotel + airport transfer' },
    ],
    todos: [
      { id: uid(), sample: true, text: 'Take the bins out', due: nextDow(2), repeat: 'weekly', star: false, done: false },
      { id: uid(), sample: true, text: 'Laundry', due: nextDow(6), repeat: 'weekly', star: false, done: false },
      { id: uid(), sample: true, text: 'Water the plants', due: k(0), repeat: 'weekly', star: false, done: false },
      { id: uid(), sample: true, text: 'Book the hairdresser', due: null, repeat: 'none', star: true, done: false },
    ],
    inbox: [],
    training: [],
    packed: {},
    notified: {},
  };
}

export function load() {
  try { state = JSON.parse(localStorage.getItem(KEY)); } catch { state = null; }
  if (!state || state.version !== 1) state = seed();
  const s = seed();
  for (const k of Object.keys(s)) if (state[k] === undefined) state[k] = s[k];
  state.settings = { ...s.settings, ...state.settings };
  const sportWords = state.sports.map((x) => x.name.toLowerCase());
  for (const [id, p] of Object.entries(state.settings.places)) {
    if (p.address === undefined) p.address = '';
    if (!p.category) {
      const l = (p.label || '').toLowerCase();
      p.category = ['home', 'work'].includes(id) ? 'base'
        : sportWords.some((w) => l.includes(w)) || /gym|studio|pool|piscine|club|salle|stade|fitness/.test(l) ? 'sport'
        : /doctor|dentist|clinic|hospital|médecin|medecin|dentiste|cabinet|hôpital|hopital|physio|kiné|kine|pharma/.test(l) ? 'appointment'
        : /airport|aéroport|aeroport|hotel|hôtel|gare/.test(l) ? 'holiday' : 'other';
    }
    if (!p.mode || p.mode === 'bike') p.mode = 'transit';
  }
  if (!state.sports.some((x) => x.id === 'pilates' || /pilates/i.test(x.name))) state.sports.push({ ...PILATES });
  save();
  return state;
}

export const get = () => state;
export const save = () => localStorage.setItem(KEY, JSON.stringify(state));
export const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn); };

// update(fn) mutates state, saves, and re-renders. Pass {silent:true} to skip the re-render
// (used for form fields so focus isn't lost while typing).
export function update(fn, { silent = false } = {}) {
  fn(state);
  save();
  if (!silent) subs.forEach((s) => s(state));
}

export function replace(next) { state = next; save(); subs.forEach((s) => s(state)); }

export function removeSamples() {
  update((st) => {
    st.events = st.events.filter((e) => !e.sample);
    st.todos = st.todos.filter((t) => !t.sample);
  });
}

export function resetAll() { replace(seed()); }
