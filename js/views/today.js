import { get, update } from '../store.js';
import { composeBriefing } from '../briefing.js';
import { departures, whereAmI } from '../transit.js';
import { hoursRange, describe } from '../weather.js';
import { completeTodo, eventsOn, trainingStats, weekStart } from '../logic.js';
import { openEventForm, openLogForm, toast } from '../ui.js';
import { openChat, unsortedCount } from '../chat.js';
import { setPos } from '../where.js';
import { dateKey, addDays, hm, pad, esc, fmtDay, parseKey, atTime, relDay, daysBetween, uid, REPEATS, FEELS, locate } from '../utils.js';

const hOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h + m / 60; };
const hDate = (d) => d.getHours() + d.getMinutes() / 60;
const guessHere = (d) => (d.getDay() >= 1 && d.getDay() <= 5 && d.getHours() >= 8 && d.getHours() < 17 ? 'work' : 'home');
const short = (k) => fmtDay(parseKey(k), { weekday: 'short', day: 'numeric' });

async function autoLocate(ctx) {
  if (ctx.locTried) return;
  ctx.locTried = true;
  try {
    const perm = await navigator.permissions?.query({ name: 'geolocation' });
    if (perm?.state !== 'granted') return;
    const pos = await locate();
    setPos(pos);
    const here = whereAmI(get(), pos);
    if (here) ctx.here = here;
    ctx.hereSource = 'gps';
    update(() => {});
  } catch {}
}

// The day as one strip from 06:00 to midnight: events, leave-by marks, rain hours, now.
// Computer only; on a phone the band shows Morning / Afternoon columns instead.
function dayStrip(b, key, mode, now, s) {
  const evs = b.events.filter((e) => e.start && e.category !== 'holiday').sort((x, y) => x.start.localeCompare(y.start));
  const H0 = 6, H1 = 24, SPAN = H1 - H0;
  const pos = (h) => Math.max(0, Math.min(100, ((h - H0) / SPAN) * 100));
  // Blocks are at least as wide as their label, so titles are never cut.
  const stripPx = Math.max(600, innerWidth - 64);
  const lanes = [];
  const blocks = evs.map((e) => {
    let a = pos(hOf(e.start));
    const z = e.end ? pos(hOf(e.end)) : pos(hOf(e.start) + 1);
    const labelPx = 66 + e.title.length * 8.2; // generous: used to keep lanes apart
    const w = Math.min(100, Math.max(z - a, (labelPx / stripPx) * 100));
    if (a + w > 100) a = 100 - w;
    let lane = 0;
    while (lanes[lane] != null && lanes[lane] > a) lane++;
    lanes[lane] = a + w;
    return `<button class="blk cat-${e.category}" data-edit="${e.id}" style="left:${a}%;width:${w}%;top:${lane * 34}px"><b>${e.start}</b>${esc(e.title)}</button>`;
  });
  const rain = hoursRange(b.wx, key, H0, Math.min(23, H1 - 1)).filter((h) => h.rain >= s.rainProb)
    .map((h) => `<i class="rain" style="left:${pos(h.h)}%;width:${100 / SPAN}%" title="Rain ${h.rain}% at ${h.h}h"></i>`).join('');
  const leaves = Object.values(b.leaves).filter((l) => l.leave).map((l) => `<span class="lv" style="left:${pos(hDate(l.leave))}%">leave ${hm(l.leave)}</span>`).join('');
  const step = 3;
  const tickHours = [];
  for (let h = H0; h < H1; h += step) tickHours.push(h);
  if (H1 - tickHours[tickHours.length - 1] < step * 0.6) tickHours.pop();
  tickHours.push(H1);
  const nowH = mode === 'today' ? hDate(now) : -99;
  const ticks = tickHours.map((h) => `<span style="left:${pos(h)}%${h > nowH - 0.1 && (pos(h) - pos(nowH)) * stripPx / 100 < 52 ? ';visibility:hidden' : ''}">${pad(h % 24)}</span>`).join('');
  const nowMark = mode === 'today' && hDate(now) >= H0 && hDate(now) <= H1 ? `<i class="now" style="left:${pos(hDate(now))}%"><b>${hm(now)}</b></i>` : '';
  return `<div class="strip"><div class="strip-in">
    <div class="strip-ev" style="height:${Math.max(1, lanes.length) * 34}px">${blocks.join('') || '<span class="free">Nothing booked. A free day.</span>'}</div>
    <div class="strip-lv">${leaves}</div>
    <div class="strip-ax">${rain}${ticks}</div>
    ${nowMark}
  </div></div>`;
}

export async function render(root, ctx, { first, alive }) {
  const st = get();
  const s = st.settings;
  const now = new Date();
  const today = dateKey(now);
  if (!ctx.todayMode) ctx.todayMode = hm(now) >= s.eveningTime ? 'tomorrow' : 'today';
  const mode = ctx.todayMode;
  const key = mode === 'today' ? today : dateKey(addDays(now, 1));
  autoLocate(ctx);

  if (first) root.innerHTML = `<section class="band"><p class="band-wait">Getting your day together…</p></section>`;
  const here = ctx.here || guessHere(now);
  const herePlace = s.places[here] || s.places.home;
  const [b, deps] = await Promise.all([
    composeBriefing(key),
    departures(herePlace, now, 7).catch(() => null),
  ]);
  if (!alive()) return;

  const packed = st.packed[key] || {};
  const packedCount = b.bag.groups.reduce((n, g) => n + g.items.filter((i) => packed[i.key]).length, 0);
  const inbox = unsortedCount();

  // ---------- band ----------
  const MODE_WORD = { transit: '', walk: 'On foot. ', bike: 'Bike. ', car: 'Car. ' };
  const travel = b.events.filter((e) => b.leaves[e.id]).map((e) => {
    const l = b.leaves[e.id];
    return `<li data-edit="${e.id}"><span class="tv-t">${e.start} ${esc(e.title)}${l.toLabel && l.toLabel !== e.title ? `, ${esc(l.toLabel)}` : ''}</span>
      ${l.leave ? `<span class="tv-l">Leave ${esc(l.fromLabel)} <b>${hm(l.leave)}</b></span><span class="tv-h">${MODE_WORD[l.mode]}${esc(l.how)}${l.live ? ' <i>live</i>' : ''}${l.gps ? ' <i>GPS</i>' : ''}</span>`
        : `<span class="tv-h">${esc(l.missing)}</span>`}</li>`;
  }).join('');

  // Phone: the day in two columns, each event with its own leave-by line (replaces strip + travel).
  const item = (e) => {
    const l = b.leaves[e.id];
    const where = l?.toLabel && l.toLabel !== e.title ? l.toLabel : '';
    return `<li class="hv cat-${e.category}" data-edit="${e.id}">
      <span class="hv-t"><b>${e.start || 'All day'}</b>${esc(e.title)}</span>
      ${where ? `<span class="hv-w">${esc(where)}</span>` : ''}
      ${l?.leave ? `<span class="hv-l">Leave ${esc(l.fromLabel)} <b>${hm(l.leave)}</b>${l.live ? ' <i>live</i>' : ''}</span><span class="hv-h">${MODE_WORD[l.mode]}${esc(l.how)}</span>`
        : l?.missing ? `<span class="hv-h">${esc(l.missing)}</span>` : ''}</li>`;
  };
  const am = b.events.filter((e) => !e.start || e.start < '12:00');
  const pm = b.events.filter((e) => e.start && e.start >= '12:00');
  const half = (title, list) => `<div class="half"><h3>${title}</h3>${list.length ? `<ul>${list.map(item).join('')}</ul>` : '<p class="hv-free">Free</p>'}</div>`;
  const halves = `<div class="halves">${half('Morning', am)}${half('Afternoon', pm)}</div>`;

  const notes = [];
  if (mode === 'tomorrow' && b.bag.count > packedCount) notes.push(`<span class="pip">Pack tonight: ${b.bag.count - packedCount} items left</span>`);
  if (mode === 'today') b.events.filter((e) => e.category === 'sport' && e.start && atTime(key, e.end || e.start) <= now && !st.training.some((l) => l.eventId === e.id))
    .forEach((e) => notes.push(`<button class="pip act" data-log="${e.id}">How did ${esc(e.title)} go? Log it</button>`));
  if (inbox) notes.push(`<button class="pip act" data-chat>${inbox} unsorted note${inbox > 1 ? 's' : ''}</button>`);

  const band = `<section class="band">
    <div class="band-top">
      <div>
        <h1>${fmtDay(parseKey(key), { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
        <p class="sum">${esc(b.summary)}</p>
      </div>
      <div class="switch" role="tablist">
        <button class="${mode === 'today' ? 'on' : ''}" data-mode="today">Today</button>
        <button class="${mode === 'tomorrow' ? 'on' : ''}" data-mode="tomorrow">Tomorrow</button>
      </div>
    </div>
    ${dayStrip(b, key, mode, now, s)}
    ${travel ? `<ul class="travel">${travel}</ul>` : ''}
    ${halves}
    ${notes.length ? `<div class="pips">${notes.join('')}</div>` : ''}
  </section>`;

  // ---------- bag: a luggage tag ----------
  const bag = `<section class="mod tag">
    <i class="tag-hole"></i>
    <header class="mh"><h2>Bag for ${mode === 'today' ? 'today' : 'tomorrow'}</h2><span class="num">${packedCount}/${b.bag.count}</span></header>
    ${b.bag.count ? b.bag.groups.map((g) => `<div class="grp"><h3><i class="sq cat-${g.category}"></i>${esc(g.title)}${g.time ? `<span class="num">${g.time}</span>` : ''}</h3>
      <ul class="ticks">${g.items.map((i) => `<li><label class="ck"><input type="checkbox" data-pack="${esc(i.key)}" ${packed[i.key] ? 'checked' : ''}><span class="bx"></span><span class="tx">${esc(i.label)}</span>${i.reason ? `<em>${esc(i.reason)}</em>` : ''}</label></li>`).join('')}</ul></div>`).join('')
      : '<p class="none">Nothing to pack.</p>'}
  </section>`;

  // ---------- trams: departure board ----------
  const trams = `<section class="mod board">
    <header class="mh"><h2>Departures</h2><span class="stop">${esc(herePlace.stop || herePlace.label)}</span></header>
    <nav class="board-tabs">${Object.entries(s.places).map(([id, p]) => `<button class="${id === here ? 'on' : ''}" data-here="${id}">${esc(p.label)}</button>`).join('')}<button data-locate title="Use GPS">GPS</button></nav>
    ${!herePlace.stop ? `<p class="none">No stop for ${esc(herePlace.label)}. <a href="#/settings">Set one</a></p>`
      : deps === null ? '<p class="none">TPG live data unavailable.</p>'
      : !deps.length ? `<p class="none">No ${esc(herePlace.lines)} soon.</p>`
      : `<ol class="deps">${deps.map((d) => {
          const m = Math.round((d.time - now) / 60000);
          return `<li><span class="ln l${esc(d.line)}">${esc(d.line)}</span><span class="dest">${esc(d.destination)}</span><span class="flap">${m <= 0 ? '0' : m}</span><span class="clk">${hm(d.time)}${d.delay ? `<em>+${d.delay}</em>` : ''}</span></li>`;
        }).join('')}</ol>`}
    <p class="board-f">${ctx.hereSource === 'gps' ? 'Located by GPS' : 'Guessed from the time of day'}. Minutes, live from TPG.</p>
  </section>`;

  // ---------- weather ----------
  let wx = '';
  if (b.wx && b.day) {
    const hrs = hoursRange(b.wx, key, 7, 22);
    const cur = mode === 'today' ? hoursRange(b.wx, key, now.getHours(), now.getHours())[0] : null;
    const tmin = Math.min(...hrs.map((h) => h.temp)), tmax = Math.max(...hrs.map((h) => h.temp));
    const f = b.bag.flags;
    wx = `<section class="mod wx">
      <header class="mh"><h2>Weather</h2><span>${esc(b.wxPlace.label)}</span></header>
      <div class="wx-main"><span class="wx-t">${Math.round(cur ? cur.temp : b.day.max)}°</span>
        <div><b>${describe(b.day.code)}</b><br>High ${Math.round(b.day.max)}°, low ${Math.round(b.day.min)}°<br>Rain ${b.day.rain}%, UV ${Math.round(b.day.uv)}</div></div>
      <div class="wx-chart">${hrs.map((h) => `<div class="${h.rain >= s.rainProb ? 'wet' : ''}"><i class="t" style="bottom:${tmax === tmin ? 50 : ((h.temp - tmin) / (tmax - tmin)) * 70 + 10}%"></i><i class="r" style="height:${h.rain * 0.6}%"></i>${h.h % 3 === 1 ? `<span>${h.h}</span><b>${Math.round(h.temp)}°</b>` : ''}</div>`).join('')}</div>
      <p class="wx-f">${[f.rain && 'Rain gear', f.cold && 'Extra layer', f.sun && 'Sunscreen'].filter(Boolean).join(', ') || 'Nothing extra'} added to your bag.</p>
    </section>`;
  } else {
    wx = `<section class="mod wx"><header class="mh"><h2>Weather</h2></header><p class="none">${esc(b.wxError || 'Unavailable')}</p></section>`;
  }

  // ---------- todos: every open todo, grouped ----------
  const week = dateKey(addDays(now, 7));
  const open = st.todos.filter((t) => !t.done).sort((a, c) => (a.due || '9999').localeCompare(c.due || '9999'));
  const groups = [
    ['Overdue', open.filter((t) => t.due && t.due < today), 'late'],
    ['Today', open.filter((t) => t.due === today)],
    ['This week', open.filter((t) => t.due && t.due > today && t.due <= week)],
    ['Later', open.filter((t) => t.due && t.due > week)],
    ['Anytime', open.filter((t) => !t.due)],
  ].filter((g) => g[1].length);
  const todoRow = (t) => `<li><label class="ck"><input type="checkbox" data-todo="${t.id}"><span class="bx"></span><span class="tx">${esc(t.text)}</span></label>
    <span class="when">${t.due && t.due > today ? short(t.due) : ''}${t.repeat && t.repeat !== 'none' ? ' ↻' : ''}</span>
    <button class="star ${t.star ? 'on' : ''}" data-star="${t.id}" aria-label="Star">★</button><button class="del" data-del="${t.id}" aria-label="Delete">×</button></li>`;
  const todos = `<section class="mod pad">
    <header class="mh"><h2>Todos</h2><span class="num">${open.length}</span></header>
    <form class="add" data-form="todo">
      <input name="text" placeholder="Add a todo…" autocomplete="off" required>
      <input type="date" name="due" aria-label="Due">
      <select name="repeat" aria-label="Repeat">${Object.entries(REPEATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <button aria-label="Add">+</button>
    </form>
    ${groups.map(([title, list, cls]) => `<h3 class="${cls || ''}">${title}</h3><ul class="ticks">${list.map(todoRow).join('')}</ul>`).join('') || '<p class="none">All clear.</p>'}
  </section>`;

  // ---------- training week ----------
  const ts = trainingStats(st);
  const ws = weekStart(now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const k = dateKey(addDays(ws, i));
    const logs = st.training.filter((l) => l.date === k);
    const planned = st.events.some((e) => e.date === k && e.category === 'sport');
    return `<div class="d ${logs.length ? 'done' : planned ? 'planned' : ''} ${k === today ? 'is-today' : ''}"><span>${'MTWTFSS'[i]}</span><b>${logs.length ? logs.reduce((n, l) => n + (l.duration || 0), 0) : planned ? '·' : ''}</b></div>`;
  }).join('');
  const last = [...st.training].sort((a, c) => c.date.localeCompare(a.date))[0];
  const train = `<section class="mod week">
    <header class="mh"><h2>Training</h2><span class="num">${ts.thisWeek}/${ts.goal}</span></header>
    <div class="days">${days}</div>
    <p class="wk-f">${ts.streak ? `${ts.streak}-week streak.` : 'No streak yet.'} ${ts.minutes} min this week.${last ? ` Last: ${esc(st.sports.find((x) => x.id === last.sport)?.name || '')}, ${relDay(last.date).toLowerCase()}, felt ${FEELS[last.feel].toLowerCase()}.` : ''}</p>
    <button class="ghost-btn" data-log-new>Log a session</button>
  </section>`;

  // ---------- coming up ----------
  const ahead = [];
  for (let i = 1; i <= 10 && ahead.length < 8; i++) {
    const k = dateKey(addDays(parseKey(key), i));
    eventsOn(st, k).filter((e) => e.date === k).forEach((e) => ahead.push({ k, e }));
  }
  const upcoming = `<section class="mod pad">
    <header class="mh"><h2>Coming up</h2><a href="#/plan">Plan</a></header>
    ${ahead.length ? `<ul class="agenda">${ahead.map(({ k, e }) => `<li data-edit="${e.id}"><span class="ad">${short(k)}</span><span class="at">${e.start || ''}</span><span class="ag"><i class="sq cat-${e.category}"></i>${esc(e.title)}</span></li>`).join('')}</ul>` : '<p class="none">Nothing in the next 10 days.</p>'}
  </section>`;

  // ---------- next trip: boarding pass ----------
  const trip = st.events.filter((e) => e.category === 'holiday' && e.date >= today).sort((a, c) => a.date.localeCompare(c.date))[0];
  const pass = trip ? (() => {
    const n = daysBetween(today, trip.date);
    return `<section class="mod pass" data-edit="${trip.id}">
      <div class="pass-l"><span class="k">Trip</span><b>${esc(trip.title)}</b>
        <span class="k">Dates</span><span>${fmtDay(parseKey(trip.date), { day: 'numeric', month: 'short' })}${trip.endDate ? ' to ' + fmtDay(parseKey(trip.endDate), { day: 'numeric', month: 'short' }) : ''}</span>
        ${trip.notes ? `<span class="k">To do</span><span>${esc(trip.notes)}</span>` : ''}</div>
      <div class="pass-r"><b>${n}</b><span>${n === 1 ? 'day' : 'days'}</span></div>
    </section>`;
  })() : '';

  root.innerHTML = `${band}<div class="mods">${bag}${trams}${wx}${todos}${train}${upcoming}${pass}</div>`;

  // ---------- handlers ----------
  root.onsubmit = (e) => {
    if (e.target.dataset.form !== 'todo') return;
    e.preventDefault();
    const f = e.target;
    const repeat = f.repeat.value;
    const due = f.due.value || (repeat !== 'none' ? today : null);
    update((x) => x.todos.push({ id: uid(), text: f.text.value.trim(), due, repeat, star: false, done: false }));
  };
  root.onchange = (e) => {
    const el = e.target;
    if (el.dataset.pack != null) update((x) => { (x.packed[key] ||= {})[el.dataset.pack] = el.checked; });
    if (el.dataset.todo) {
      let next = null;
      update((x) => { const t = x.todos.find((y) => y.id === el.dataset.todo); if (t) next = completeTodo(t); });
      toast(next ? `Done. Next: ${relDay(next)}` : 'Done');
    }
  };
  root.onclick = async (e) => {
    const t = e.target.closest('[data-mode],[data-here],[data-edit],[data-locate],[data-log],[data-log-new],[data-chat],[data-star],[data-del]');
    if (!t) return;
    const d = t.dataset;
    if (d.mode) { ctx.todayMode = d.mode; update(() => {}); }
    else if (d.here) { ctx.here = d.here; ctx.hereSource = 'manual'; update(() => {}); }
    else if (d.star) update((x) => { const y = x.todos.find((z) => z.id === d.star); if (y) y.star = !y.star; });
    else if (d.del) update((x) => { x.todos = x.todos.filter((z) => z.id !== d.del); });
    else if (t.hasAttribute('data-chat')) openChat();
    else if (t.hasAttribute('data-log-new')) openLogForm();
    else if (d.log) {
      const ev = get().events.find((x) => x.id === d.log);
      const dur = ev?.end ? Math.max(0, (atTime(ev.date, ev.end) - atTime(ev.date, ev.start)) / 60000) : 60;
      openLogForm({ date: ev.date, sport: ev.sport, duration: dur, eventId: ev.id });
    } else if (d.edit) { const ev = get().events.find((x) => x.id === d.edit); if (ev) openEventForm(ev); }
    else if (t.hasAttribute('data-locate')) {
      try {
        const pos = await locate();
        setPos(pos);
        const id = whereAmI(get(), pos);
        if (id) { ctx.here = id; ctx.hereSource = 'gps'; } else toast('Not near a saved place. Leave-by will use your exact position.');
        update(() => {});
      } catch (err) { toast(err.message); }
    }
  };
}
