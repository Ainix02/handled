// Pure-ish domain logic: events per day, the bag list, todos, training stats.
import { conditions } from './weather.js';
import { dateKey, parseKey, addDays } from './utils.js';

export const WHEN = { rain: 'Rain', cold: 'Cold', sun: 'Strong sun', evening: 'Evening' };
export const SCOPE = { day: 'Any day out', sport: 'Any sport session', outdoor: 'Outdoor sport only' };

export function eventsOn(st, key) {
  return st.events
    .filter((e) => e.date === key || (e.endDate && e.date <= key && key <= e.endDate))
    .sort((a, b) => (a.start || '').localeCompare(b.start || ''));
}

const hourOf = (t, fallback) => (t ? Number(t.slice(0, 2)) : fallback);

// Builds the bag list for a day: sport gear + "bring" lists + weather/evening rules.
export function buildBag(st, key, wx) {
  const s = st.settings;
  const groups = [];
  const seen = new Set();
  const flags = { rain: false, cold: false, sun: false, evening: false };
  const add = (arr, label, reason) => {
    const k = String(label).trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    arr.push({ key: k, label: String(label).trim(), reason });
  };
  // A holiday's bring list matters on departure day only.
  const events = eventsOn(st, key).filter((e) => !(e.category === 'holiday' && e.date !== key));

  for (const ev of events) {
    const items = [];
    if (ev.category === 'sport') {
      const sp = st.sports.find((x) => x.id === ev.sport);
      (sp?.gear || []).forEach((g) => add(items, g, null));
      const h0 = hourOf(ev.start, 9);
      const h1 = hourOf(ev.end, h0 + 1);
      const c = wx ? conditions(wx, key, h0 - 1, h1, s) : null; // include the commute hour
      const cond = { rain: !!c?.rain, cold: !!c?.cold, sun: !!c?.sun, evening: !!ev.start && ev.start >= s.eveningAfter };
      for (const r of st.rules) {
        if (!cond[r.when]) continue;
        if (r.scope === 'sport' || (r.scope === 'outdoor' && sp?.outdoor)) r.items.forEach((i) => add(items, i, WHEN[r.when]));
      }
      for (const f of Object.keys(flags)) if (cond[f]) flags[f] = true;
    }
    (ev.bring || []).forEach((b) => add(items, b, null));
    if (items.length) groups.push({ title: ev.title, time: ev.start, category: ev.category, items });
  }

  // Day-level rules (rain jacket, extra layer…) apply when you're heading out.
  const c = wx ? conditions(wx, key, 7, 22, s) : null;
  const dayCond = {
    rain: !!c?.rain, cold: !!c?.cold, sun: !!c?.sun,
    evening: events.some((e) => e.start && e.start >= s.eveningAfter),
  };
  const items = [];
  for (const r of st.rules) if (r.scope === 'day' && dayCond[r.when]) r.items.forEach((i) => add(items, i, WHEN[r.when]));
  if (items.length) groups.push({ title: 'For the weather', category: 'weather', items });
  for (const f of ['rain', 'cold', 'sun']) if (dayCond[f]) flags[f] = true;

  return { groups, flags, count: groups.reduce((n, g) => n + g.items.length, 0) };
}

// ---------- Todos ----------
export function advance(key, repeat) {
  const d = parseKey(key);
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'biweekly') d.setDate(d.getDate() + 14);
  else if (repeat === 'monthly') {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  return dateKey(d);
}

// Completing a recurring todo rolls it to its next date instead of closing it.
export function completeTodo(t) {
  const today = dateKey();
  if (t.repeat && t.repeat !== 'none' && t.due) {
    let n = advance(t.due, t.repeat);
    while (n <= today) n = advance(n, t.repeat);
    t.due = n;
    t.lastDone = today;
    return n;
  }
  t.done = true;
  t.doneAt = today;
  return null;
}

export function topTodos(st, key, max = 5) {
  return st.todos
    .filter((t) => !t.done && ((t.due && t.due <= key) || t.star))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
    .slice(0, max);
}

// ---------- Training ----------
export function weekStart(d = new Date()) {
  const x = new Date(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  x.setHours(0, 0, 0, 0);
  return x;
}

export function trainingStats(st) {
  const goal = Number(st.settings.weeklyGoal) || 1;
  const countIn = (start) => {
    const a = dateKey(start), b = dateKey(addDays(start, 7));
    return st.training.filter((l) => l.date >= a && l.date < b);
  };
  const ws = weekStart();
  const thisWeek = countIn(ws);
  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const w = addDays(ws, -7 * i);
    weeks.push({ start: w, count: countIn(w).length });
  }
  // Weekly streak: consecutive weeks hitting the goal. The current week counts once it's met.
  let streak = thisWeek.length >= goal ? 1 : 0;
  for (let w = addDays(ws, -7); ; w = addDays(w, -7)) {
    if (countIn(w).length >= goal) streak++;
    else break;
  }
  return {
    goal,
    thisWeek: thisWeek.length,
    minutes: thisWeek.reduce((n, l) => n + (Number(l.duration) || 0), 0),
    streak,
    weeks,
  };
}
