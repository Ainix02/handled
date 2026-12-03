import { get, update, place } from './store.js';
import { icon } from './icons.js';
import { esc, uid, dateKey, lines, CATEGORIES, FEELS } from './utils.js';
import { MODES, searchAddress } from './transit.js';

const dlg = () => document.getElementById('modal');

export function openModal(html, onMount) {
  const d = dlg();
  d.innerHTML = html;
  d.showModal();
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => d.close()));
  onMount?.(d);
}
export const closeModal = () => dlg().close();

export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2800);
}

const optionList = (list, sel) => list.map(([id, p]) => `<option value="${id}" ${id === sel ? 'selected' : ''}>${esc(p.label)}${p.lat != null || p.stop ? '' : ' (no address yet)'}</option>`).join('');

// Every place, grouped by category (for "Leaving from").
const placeOptions = (sel) => {
  const P = Object.entries(get().settings.places);
  const groups = [['base', 'Home & work'], ...Object.entries(CATEGORIES).map(([k, c]) => [k, c.label])];
  return groups.map(([k, label]) => {
    const list = P.filter(([, p]) => (p.category || 'other') === k);
    return list.length ? `<optgroup label="${label}">${optionList(list, sel)}</optgroup>` : '';
  }).join('');
};

// Places of one category (for "Going to"), with Home & work after them.
const destOptions = (cat, sel) => {
  const P = Object.entries(get().settings.places);
  const mine = P.filter(([, p]) => (p.category || 'other') === cat);
  const base = P.filter(([, p]) => p.category === 'base');
  return `<option value="">${mine.length ? 'Choose a place' : `No ${CATEGORIES[cat].label.toLowerCase()} places yet`}</option>`
    + (mine.length ? `<optgroup label="${CATEGORIES[cat].label} places">${optionList(mine, sel)}</optgroup>` : '')
    + (base.length ? `<optgroup label="Home & work">${optionList(base, sel)}</optgroup>` : '');
};

const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || uid();

// Create or edit an event. onSaved(ev) is called after saving.
export function openEventForm(ev = null, defaults = {}, onSaved) {
  const st = get();
  const e = ev ? { ...ev } : {
    title: '', category: 'sport', date: dateKey(), start: '', end: '', sport: st.sports[0]?.id,
    from: 'auto', to: '', mode: '', rideMin: st.settings.defaultRideMin, bring: [], notes: '', ...defaults,
  };
  const html = `<form class="sheet" id="evf" data-cat="${e.category}">
    <header class="sheet-h"><h2>${ev ? 'Edit event' : 'New event'}</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <label class="field"><span>Title</span><input name="title" required value="${esc(e.title)}" placeholder="Climbing, dentist, Lisbon…" autocomplete="off"></label>
    <div class="seg cats" role="radiogroup" aria-label="Category">
      ${Object.entries(CATEGORIES).map(([k, c]) => `<label class="seg-i"><input type="radio" name="category" value="${k}" ${e.category === k ? 'checked' : ''}><span><i class="dot cat-${k}"></i>${c.label}</span></label>`).join('')}
    </div>
    <div class="row">
      <label class="field"><span>Date</span><input type="date" name="date" required value="${e.date}"></label>
      <label class="field only-holiday"><span>Until</span><input type="date" name="endDate" value="${e.endDate || ''}"></label>
      <label class="field not-holiday"><span>Start</span><input type="time" name="start" value="${e.start || ''}"></label>
      <label class="field not-holiday"><span>End</span><input type="time" name="end" value="${e.end || ''}"></label>
    </div>
    <label class="field only-sport"><span>Sport <small>its gear list goes in your bag automatically</small></span>
      <select name="sport">${st.sports.map((s) => `<option value="${s.id}" ${s.id === e.sport ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
    <div class="field">
      <span>Where</span>
      <div class="where"><select name="to">${destOptions(e.category, e.to)}</select><button type="button" class="add-pl" data-add-place>+ Add a place</button></div>
    </div>
    <div class="new-place" hidden>
      <p class="np-h">New <b data-np-cat>${CATEGORIES[e.category].label.toLowerCase()}</b> place</p>
      <div class="row">
        <label class="field"><span>Name</span><input name="np_label" placeholder="Pilates Studio, Dr Martin…" autocomplete="off"></label>
        <label class="field"><span>Getting there</span><select name="np_mode">${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${k === st.settings.defaultMode ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      </div>
      <label class="field stop-field"><span>Address</span><input name="np_addr" placeholder="Street and number, town" autocomplete="off"><div class="suggest" data-np-suggest></div></label>
      <div class="np-f"><button type="button" class="btn small primary" data-np-save>Save place</button><button type="button" class="btn small" data-np-cancel>Cancel</button></div>
    </div>
    <div class="row not-holiday">
      <label class="field"><span>Leaving from</span><select name="from"><option value="auto" ${e.from === 'auto' ? 'selected' : ''}>Wherever I am</option><option value="none" ${e.from === 'none' ? 'selected' : ''}>No travel needed</option>${placeOptions(e.from)}</select></label>
      <label class="field"><span>Getting there</span><select name="mode"><option value="">As usual for the place</option>${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${k === e.mode ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    </div>
    <p class="hint not-holiday">"Wherever I am" uses your GPS when the event is soon, otherwise where you usually are at that time. Public transport uses live TPG times; car includes a margin for traffic and parking.</p>
    <label class="field"><span><span class="not-holiday">Bring</span><span class="only-holiday">Packing checklist</span> <small>one per line</small></span>
      <textarea name="bring" rows="3" placeholder="ID card&#10;Paperwork">${esc((e.bring || []).join('\n'))}</textarea></label>
    <label class="field"><span>Notes</span><textarea name="notes" rows="2">${esc(e.notes || '')}</textarea></label>
    <footer class="sheet-f">
      ${ev ? `<button type="button" class="btn ghost danger" data-del>${icon('trash', 18)} Delete</button>` : ''}
      <span class="sp"></span>
      <button type="button" class="btn ghost" data-close>Cancel</button>
      <button class="btn primary" type="submit">Save</button>
    </footer>
  </form>`;

  openModal(html, (d) => {
    const f = d.querySelector('#evf');
    const toSel = f.elements.to;
    const np = f.querySelector('.new-place');
    const cat = () => f.elements.category.value;
    const refreshPlaces = (selectId) => {
      const keep = selectId ?? toSel.value;
      toSel.innerHTML = destOptions(cat(), keep);
      if (keep && ![...toSel.options].some((o) => o.value === keep)) toSel.value = '';
    };
    f.addEventListener('change', (x) => {
      if (x.target.name === 'category') {
        f.dataset.cat = x.target.value;
        f.querySelector('[data-np-cat]').textContent = CATEGORIES[x.target.value].label.toLowerCase();
        refreshPlaces();
      }
      // a sport with a usual place fills "Where" when it's empty
      if (x.target.name === 'sport' && !toSel.value) {
        const sp = get().sports.find((s) => s.id === x.target.value);
        if (sp?.place && get().settings.places[sp.place]) refreshPlaces(sp.place);
      }
    });
    if (!ev && e.category === 'sport' && !e.to) {
      const sp = st.sports.find((s) => s.id === e.sport);
      if (sp?.place && st.settings.places[sp.place]) refreshPlaces(sp.place);
    }

    // inline "+ Add a place"
    let picked = null;
    let timer;
    const addr = f.elements.np_addr;
    const box = f.querySelector('[data-np-suggest]');
    f.querySelector('[data-add-place]').addEventListener('click', () => { np.hidden = false; f.elements.np_label.focus(); });
    f.querySelector('[data-np-cancel]').addEventListener('click', () => { np.hidden = true; });
    addr.addEventListener('input', () => {
      picked = null;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const res = await searchAddress(addr.value);
        box.innerHTML = res.map((r, i) => `<button type="button" data-i="${i}">${r.country ? `<b class="cc">${r.country}</b>` : ''}${esc(r.label)}</button>`).join('');
        box._res = res;
      }, 400);
    });
    box.addEventListener('click', (x) => {
      const b = x.target.closest('[data-i]');
      if (!b) return;
      picked = box._res[Number(b.dataset.i)];
      addr.value = picked.label;
      box.innerHTML = '';
    });
    np.addEventListener('keydown', (x) => { if (x.key === 'Enter') { x.preventDefault(); f.querySelector('[data-np-save]').click(); } });
    f.querySelector('[data-np-save]').addEventListener('click', async () => {
      const label = f.elements.np_label.value.trim();
      if (!label) { f.elements.np_label.focus(); return; }
      if (!picked && addr.value.trim()) picked = (await searchAddress(addr.value))[0] || null;
      let id = slug(label);
      if (get().settings.places[id]) id += '-' + uid().slice(0, 4);
      update((s) => {
        s.settings.places[id] = place(label, {
          category: cat(), mode: f.elements.np_mode.value,
          address: picked?.label || addr.value.trim(), lat: picked?.lat ?? null, lon: picked?.lon ?? null,
        });
      });
      refreshPlaces(id);
      np.hidden = true;
      f.elements.np_label.value = ''; addr.value = ''; picked = null; box.innerHTML = '';
      toast(get().settings.places[id].lat != null ? `${label} added` : `${label} added. Address not found, add it in Setup.`);
    });
    d.querySelector('[data-del]')?.addEventListener('click', () => {
      update((s) => { s.events = s.events.filter((x) => x.id !== ev.id); });
      closeModal();
      toast('Event deleted');
    });
    f.addEventListener('submit', (x) => {
      x.preventDefault();
      const fd = new FormData(f);
      const cat = fd.get('category');
      const out = {
        id: ev?.id || uid(),
        title: fd.get('title').trim(),
        category: cat,
        date: fd.get('date'),
        endDate: cat === 'holiday' ? (fd.get('endDate') || '') : '',
        start: cat === 'holiday' ? '' : fd.get('start'),
        end: cat === 'holiday' ? '' : fd.get('end'),
        sport: cat === 'sport' ? fd.get('sport') : '',
        from: cat === 'holiday' ? 'none' : fd.get('from'),
        to: fd.get('to') || '',
        mode: fd.get('mode') || '',
        rideMin: e.rideMin ?? null,
        bring: lines(fd.get('bring')),
        notes: fd.get('notes').trim(),
      };
      update((s) => {
        const i = s.events.findIndex((y) => y.id === out.id);
        if (i >= 0) s.events[i] = out; else s.events.push(out);
      });
      closeModal();
      toast(ev ? 'Event updated' : 'Event added');
      onSaved?.(out);
    });
  });
}

export function openLogForm(defaults = {}) {
  const st = get();
  const l = { date: dateKey(), sport: st.sports[0]?.id, duration: 60, feel: 4, note: '', eventId: '', ...defaults };
  const html = `<form class="sheet" id="logf">
    <header class="sheet-h"><h2>Log a session</h2><button type="button" class="icon-btn" data-close aria-label="Close">${icon('x')}</button></header>
    <div class="row">
      <label class="field"><span>Date</span><input type="date" name="date" value="${l.date}" required></label>
      <label class="field"><span>Sport</span><select name="sport">${st.sports.map((s) => `<option value="${s.id}" ${s.id === l.sport ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      <label class="field narrow"><span>Minutes</span><input type="number" name="duration" min="0" max="600" value="${l.duration}"></label>
    </div>
    <fieldset class="field"><span>How did it feel?</span>
      <div class="seg feel">${Object.entries(FEELS).map(([v, lab]) => `<label class="seg-i"><input type="radio" name="feel" value="${v}" ${Number(v) === Number(l.feel) ? 'checked' : ''}><span>${lab}</span></label>`).join('')}</div>
    </fieldset>
    <label class="field"><span>Note</span><textarea name="note" rows="2" placeholder="New PB on deadlift, knee a bit sore…">${esc(l.note)}</textarea></label>
    <footer class="sheet-f"><span class="sp"></span><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></footer>
  </form>`;
  openModal(html, (d) => {
    const f = d.querySelector('#logf');
    f.addEventListener('submit', (x) => {
      x.preventDefault();
      const fd = new FormData(f);
      update((s) => s.training.push({
        id: uid(), date: fd.get('date'), sport: fd.get('sport'), duration: Number(fd.get('duration')) || 0,
        feel: Number(fd.get('feel')) || 3, note: fd.get('note').trim(), eventId: l.eventId || '',
      }));
      closeModal();
      toast('Session logged. Nice work.');
    });
  });
}
