// Plan = calendar + agenda + training, on one screen.
import { get, update } from '../store.js';
import { eventsOn, trainingStats } from '../logic.js';
import { icon } from '../icons.js';
import { openEventForm, openLogForm } from '../ui.js';
import { dateKey, parseKey, addDays, esc, fmtDay, relDay, CATEGORIES, FEELS } from '../utils.js';

export function render(root, ctx) {
  const st = get();
  const todayK = dateKey();
  ctx.calSel ||= todayK;
  const sel = ctx.calSel;
  const m = ctx.calMonth ? new Date(ctx.calMonth) : (() => { const d = parseKey(sel); d.setDate(1); return d; })();
  ctx.calMonth = m.getTime();
  const gridStart = addDays(m, -((m.getDay() + 6) % 7));
  const sportName = (id) => st.sports.find((x) => x.id === id)?.name || '';

  // month counts per category
  const monthKey = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
  const inMonth = st.events.filter((e) => e.date.startsWith(monthKey));
  const tally = Object.keys(CATEGORIES).map((k) => [k, inMonth.filter((e) => e.category === k).length]);

  let cells = '';
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    const k = dateKey(d);
    const evs = eventsOn(st, k);
    const logged = st.training.some((l) => l.date === k);
    cells += `<button class="cell ${d.getMonth() === m.getMonth() ? '' : 'out'} ${k === todayK ? 'is-today' : ''} ${k === sel ? 'is-sel' : ''}" data-day="${k}">
      <span class="cn">${d.getDate()}${logged ? '<i class="lg" title="Session logged"></i>' : ''}</span>
      ${evs.slice(0, 3).map((e) => `<span class="ce cat-${e.category}">${e.start ? `<b>${e.start}</b>` : ''}${esc(e.title)}</span>`).join('')}${evs.length > 3 ? `<span class="cm">+${evs.length - 3} more</span>` : ''}
    </button>`;
  }

  const dayEvs = eventsOn(st, sel);
  const dayLogs = st.training.filter((l) => l.date === sel);
  const detail = `<section class="mod pad">
    <header class="mh"><h2>${fmtDay(parseKey(sel))}</h2><button class="ghost-btn sm" data-add>Add event</button></header>
    ${dayEvs.length ? `<ul class="agenda day">${dayEvs.map((e) => `<li data-edit="${e.id}"><span class="at">${e.start || (e.category === 'holiday' ? 'Trip' : 'Day')}</span><span class="ag"><i class="sq cat-${e.category}"></i>${esc(e.title)}
        <small>${[CATEGORIES[e.category].label, e.category === 'sport' && sportName(e.sport) !== e.title ? sportName(e.sport) : '', e.end ? 'until ' + e.end : '', e.bring?.length ? 'bring ' + e.bring.join(', ') : '', e.notes].filter(Boolean).map(esc).join('. ')}</small></span></li>`).join('')}</ul>`
      : '<p class="none">Free day.</p>'}
    ${dayLogs.map((l) => `<p class="logline">Logged: ${esc(sportName(l.sport))}, ${l.duration} min, ${FEELS[l.feel].toLowerCase()}${l.note ? `. ${esc(l.note)}` : ''}</p>`).join('')}
  </section>`;

  // agenda: next 21 days
  const rows = [];
  for (let i = 0; i < 21; i++) {
    const k = dateKey(addDays(new Date(), i));
    eventsOn(st, k).filter((e) => e.date === k).forEach((e) => rows.push({ k, e }));
  }
  let lastK = '';
  const agenda = `<section class="mod pad">
    <header class="mh"><h2>Next three weeks</h2><span class="num">${rows.length}</span></header>
    ${rows.length ? `<ul class="agenda">${rows.map(({ k, e }) => {
      const head = k !== lastK; lastK = k;
      return `<li data-edit="${e.id}" class="${head ? 'first' : ''}"><span class="ad">${head ? relDay(k) : ''}</span><span class="at">${e.start || ''}</span><span class="ag"><i class="sq cat-${e.category}"></i>${esc(e.title)}</span></li>`;
    }).join('')}</ul>` : '<p class="none">Nothing planned.</p>'}
  </section>`;

  // training
  const ts = trainingStats(st);
  const max = Math.max(ts.goal, ...ts.weeks.map((w) => w.count), 1);
  const logs = [...st.training].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const training = `<section class="mod week wide">
    <header class="mh"><h2>Training</h2><button class="ghost-btn sm" data-log-new>Log a session</button></header>
    <div class="tr-grid">
      <div class="tr-stats">
        <div><b>${ts.thisWeek}<small>/${ts.goal}</small></b><span>this week</span></div>
        <div><b>${ts.streak}</b><span>week streak</span></div>
        <div><b>${ts.minutes}</b><span>minutes</span></div>
      </div>
      <div class="bars" style="--goal:${ts.goal / max}">${ts.weeks.map((w, i) => `<div class="bar ${w.count >= ts.goal ? 'hit' : ''}"><b>${w.count}</b><i style="height:${(w.count / max) * 100}%"></i><span>${i === ts.weeks.length - 1 ? 'now' : w.start.getDate() + '/' + (w.start.getMonth() + 1)}</span></div>`).join('')}</div>
      <ul class="logs">${logs.length ? logs.map((l) => `<li><span class="ad">${relDay(l.date)}</span><span>${esc(sportName(l.sport))}, ${l.duration} min <em class="f${l.feel}">${FEELS[l.feel]}</em>${l.note ? `<small>${esc(l.note)}</small>` : ''}</span><button class="del" data-del-log="${l.id}" aria-label="Delete">×</button></li>`).join('') : '<li class="none">No sessions logged yet.</li>'}</ul>
    </div>
    <p class="wk-f">Whoop sync arrives with the hosted iPhone version.</p>
  </section>`;

  root.innerHTML = `<section class="band slim">
      <div class="band-top">
        <div><h1>${m.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h1>
          <p class="sum">${tally.map(([k, n]) => `<span class="tl"><i class="sq cat-${k}"></i>${n} ${CATEGORIES[k].label.toLowerCase()}${n === 1 || k === 'other' ? '' : 's'}</span>`).join('')}</p></div>
        <div class="switch">
          <button data-nav="-1" aria-label="Previous month">${icon('chevL', 16)}</button>
          <button data-nav="0">Today</button>
          <button data-nav="1" aria-label="Next month">${icon('chevR', 16)}</button>
          <button class="on" data-add>New event</button>
        </div>
      </div>
    </section>
    <div class="plan">
      <div class="plan-main">
        <section class="mod cal">
          <div class="cal-dow">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<span>${d}</span>`).join('')}</div>
          <div class="cal-grid">${cells}</div>
        </section>
        ${training}
      </div>
      <div class="plan-side">${detail}${agenda}</div>
    </div>`;

  root.onchange = root.onsubmit = null;
  root.onclick = (e) => {
    const t = e.target.closest('[data-day],[data-nav],[data-add],[data-edit],[data-log-new],[data-del-log]');
    if (!t) return;
    const d = t.dataset;
    if (d.day) { ctx.calSel = d.day; render(root, ctx); }
    else if (d.nav) {
      const n = Number(d.nav);
      if (n === 0) { ctx.calSel = todayK; ctx.calMonth = null; }
      else { const x = new Date(ctx.calMonth); x.setMonth(x.getMonth() + n); ctx.calMonth = x.getTime(); }
      render(root, ctx);
    } else if (t.hasAttribute('data-add')) openEventForm(null, { date: sel });
    else if (d.edit) openEventForm(get().events.find((x) => x.id === d.edit));
    else if (t.hasAttribute('data-log-new')) openLogForm({ date: sel <= todayK ? sel : todayK });
    else if (d.delLog) update((x) => { x.training = x.training.filter((y) => y.id !== d.delLog); });
  };
}
