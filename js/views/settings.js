import { get, update, replace, removeSamples, resetAll, place } from '../store.js';
import { WHEN, SCOPE } from '../logic.js';
import { searchStops, searchAddress, MODES } from '../transit.js';
import { enableNotifications, show } from '../notify.js';
import { composeBriefing } from '../briefing.js';
import { icon } from '../icons.js';
import { toast } from '../ui.js';
import { esc, uid, lines, dateKey, locate, CATEGORIES } from '../utils.js';

const opt = (obj, sel) => Object.entries(obj).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');

function setPath(obj, path, val) {
  const ks = path.split('.');
  let o = obj;
  for (const k of ks.slice(0, -1)) o = o[k];
  o[ks.at(-1)] = val;
}
const valueOf = (el) => (el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value);

// Place cards that are open stay open across re-renders.
const openPlaces = new Set();

export function render(root) {
  const st = get();
  const s = st.settings;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';

  // One column per way of getting there; each place sits in the column of its usual mode.
  const placeCard = (id, p) => {
    const showStop = p.mode === 'transit' || ['home', 'work'].includes(id);
    const located = p.lat != null && !p.coordsFromStop;
    return `<details class="place" data-place="${id}" ${openPlaces.has(id) ? 'open' : ''}>
      <summary><span class="pl-n"><i class="pl-dot ${located ? 'ok' : ''}" title="${located ? 'Located' : 'No address yet'}"></i>${esc(p.label)}${p.category && p.category !== 'base' ? `<span class="pl-c"><i class="sq cat-${p.category}"></i>${CATEGORIES[p.category]?.label || ''}</span>` : ''}</span>
        <span class="pl-a">${esc(p.address || 'No address yet')}${showStop && p.stop ? `<br>Stop: ${esc(p.stop.replace(/^Genève,\s*/, ''))}${p.lines ? `, lines ${esc(p.lines)}` : ''}` : ''}</span></summary>
      <div class="row">
        <label class="field"><span>Name</span><input data-path="places.${id}.label" value="${esc(p.label)}"></label>
        ${p.category === 'base' ? '' : `<label class="field"><span>Category</span><select data-place-cat="${id}">${opt(Object.fromEntries(Object.entries(CATEGORIES).map(([k, c]) => [k, c.label])), p.category)}</select></label>`}
      </div>
      <label class="field stop-field"><span>Address</span>
        <input data-addr-search="${id}" value="${esc(p.address || '')}" placeholder="Street and number, town" autocomplete="off">
        <div class="suggest" data-suggest-addr="${id}"></div></label>
      ${showStop ? `<label class="field stop-field"><span>Nearest stop <small>for departures</small></span>
        <input data-stop-search="${id}" value="${esc(p.stop)}" placeholder="e.g. Plainpalais" autocomplete="off">
        <div class="suggest" data-suggest="${id}"></div></label>
      <div class="row">
        <label class="field"><span>Lines</span><input data-path="places.${id}.lines" value="${esc(p.lines)}" placeholder="12, 17"></label>
        ${located ? '' : `<label class="field"><span title="Minutes on foot between this place and its stop. Used both ways: to the stop when you leave from here, from the stop when you come here.">Stop ↔ door, min</span><input type="number" min="0" max="60" data-path="places.${id}.walkMin" value="${p.walkMin ?? ''}"></label>`}
      </div>` : ''}
      <p class="place-s">${p.lat != null ? (p.coordsFromStop ? 'Located at its stop. Add the address for door-to-door times.' : 'Located. The walk to and from the stop is worked out from the address, both ways.') : 'Add the address to get leave-by times.'}</p>
      <div class="place-f">
        <select data-move="${id}" aria-label="Move to">${Object.entries(MODES).map(([k, v]) => `<option value="${k}" ${k === p.mode ? 'selected' : ''}>${k === p.mode ? v : 'Move to ' + v.toLowerCase()}</option>`).join('')}</select>
        <button class="txt-btn" data-here="${id}">I'm here now</button>
        ${['home', 'work'].includes(id) ? '' : `<button class="txt-btn danger" data-del-place="${id}">Remove</button>`}
      </div>
    </details>`;
  };
  const MODE_ICON = { transit: 'tram', walk: 'walk', car: 'car' };
  const modeCols = Object.entries(MODES).map(([m, label]) => {
    const list = Object.entries(s.places).filter(([, p]) => (p.mode || 'transit') === m);
    return `<section class="mcol m-${m}">
      <header class="mcol-h">${icon(MODE_ICON[m], 20)}<h2>${label}</h2><span class="num">${list.length}</span></header>
      ${list.map(([id, p]) => placeCard(id, p)).join('') || '<p class="none">No places yet.</p>'}
      <form class="add-place" data-form="place" data-mode="${m}"><input name="label" placeholder="Add a place…" required aria-label="New ${label.toLowerCase()} place">
        <select name="category" aria-label="Category">${Object.entries(CATEGORIES).map(([k, c]) => `<option value="${k}">${c.label}</option>`).join('')}</select><button aria-label="Add">+</button></form>
    </section>`;
  }).join('');

  const sports = st.sports.map((sp) => `<div class="sport">
      <div class="row">
        <label class="field grow"><span>Sport</span><input data-sport="${sp.id}" data-field="name" value="${esc(sp.name)}"></label>
        <label class="toggle"><input type="checkbox" data-sport="${sp.id}" data-field="outdoor" ${sp.outdoor ? 'checked' : ''}><span>Outdoor</span></label>
        <button class="icon-btn" data-del-sport="${sp.id}" aria-label="Delete sport">${icon('trash', 18)}</button>
      </div>
      <label class="field"><span>Usual place</span><select data-sport="${sp.id}" data-field="place"><option value="">Varies</option>${Object.entries(s.places).map(([pid, p]) => `<option value="${pid}" ${sp.place === pid ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
      <label class="field"><span>Gear <small>one per line</small></span><textarea rows="3" data-sport="${sp.id}" data-field="gear">${esc(sp.gear.join('\n'))}</textarea></label>
    </div>`).join('');

  const rules = st.rules.map((r) => `<div class="rule">
      <span>When</span><select data-rule="${r.id}" data-field="when">${opt(WHEN, r.when)}</select>
      <span>for</span><select data-rule="${r.id}" data-field="scope">${opt(SCOPE, r.scope)}</select>
      <span>add</span><input class="grow" data-rule="${r.id}" data-field="items" value="${esc(r.items.join(', '))}" placeholder="Rain jacket, Umbrella">
      <button class="icon-btn" data-del-rule="${r.id}" aria-label="Delete rule">${icon('trash', 18)}</button>
    </div>`).join('');

  root.innerHTML = `<section class="band slim"><div class="band-top"><div><h1>Setup</h1>
    <p class="sum">Your places by how you get there, sports and their gear, packing rules, briefing times.</p></div></div></section>
  <div class="places-h">
    <div><h2>Places</h2><p>Put each place in the column of how you usually get there. Events there are timed that way, from wherever you are. You can still pick another way on a single event.</p></div>
    <div class="row">
      <label class="field"><span>Arrive early by (min)</span><input type="number" min="0" max="60" data-path="bufferMin" value="${s.bufferMin}"></label>
      <label class="field"><span>Car: parking (min)</span><input type="number" min="0" max="60" data-path="carExtraMin" value="${s.carExtraMin}"></label>    </div>
  </div>
  <div class="modes">${modeCols}</div>
  <div class="setup">
    <section class="card">
      <header class="card-h"><h2>${icon('today')} Briefings</h2></header>
      <div class="row">
        <label class="field"><span>Your first name</span><input data-path="name" value="${esc(s.name)}" placeholder="For the greeting"></label>
        <label class="field"><span>Morning briefing</span><input type="time" data-path="briefingTime" value="${s.briefingTime}"></label>
        <label class="field"><span>Evening preview</span><input type="time" data-path="eveningTime" value="${s.eveningTime}"></label>
        <label class="field"><span>Leave-by alert (min before)</span><input type="number" min="0" max="60" data-path="leaveAlertMin" value="${s.leaveAlertMin}"></label>
      </div>
      <div class="notif">
        <div>${icon('bell')} <strong>Notifications</strong>
          <span class="muted small">${perm === 'granted' && s.notifications ? 'On. They fire while Handled is open in a tab or installed as an app.' : perm === 'denied' ? 'Blocked in browser settings.' : perm === 'unsupported' ? 'Not supported in this browser.' : 'Off'}</span></div>
        ${perm === 'granted' && s.notifications
          ? `<button class="btn small ghost" data-test>Send a test briefing</button><button class="btn small ghost" data-notif-off>Turn off</button>`
          : `<button class="btn small primary" data-notif-on>Turn on</button>`}
      </div>
    </section>

    <section class="card">
      <header class="card-h"><h2>${icon('bag')} Sports &amp; gear</h2><button class="btn small" data-add-sport>${icon('plus', 16)} Add sport</button></header>
      <div class="sports">${sports}</div>
    </section>

    <section class="card">
      <header class="card-h"><h2>${icon('cloud')} Smart packing rules</h2><button class="btn small" data-add-rule>${icon('plus', 16)} Add rule</button></header>
      <div class="row">
        <label class="field"><span>Rain if chance ≥ (%)</span><input type="number" min="0" max="100" data-path="rainProb" value="${s.rainProb}"></label>
        <label class="field"><span>Cold if feels below (°C)</span><input type="number" min="-20" max="30" data-path="coldBelow" value="${s.coldBelow}"></label>
        <label class="field"><span>Strong sun if UV ≥</span><input type="number" min="0" max="12" data-path="uvAbove" value="${s.uvAbove}"></label>
        <label class="field"><span>Evening session from</span><input type="time" data-path="eveningAfter" value="${s.eveningAfter}"></label>
      </div>
      <div class="rules">${rules}</div>
    </section>

    <section class="card">
      <header class="card-h"><h2>${icon('training')} Training</h2></header>
      <label class="field narrow"><span>Weekly goal (sessions)</span><input type="number" min="1" max="14" data-path="weeklyGoal" value="${s.weeklyGoal}"></label>
    </section>

    <section class="card">
      <header class="card-h"><h2>Your data</h2></header>
      <p class="muted small">Everything is stored in this browser only. Export a backup now and then.</p>
      <div class="row wrap">
        <button class="btn small" data-export>Export backup</button>
        <label class="btn small">Import backup<input type="file" accept="application/json" data-import hidden></label>
        <button class="btn small ghost" data-samples>Remove sample events &amp; todos</button>
        <button class="btn small ghost danger" data-reset>Reset everything</button>
      </div>
    </section>
  </div>`;

  // ---------- handlers ----------
  root.onchange = async (e) => {
    const el = e.target;
    if (el.dataset.path) {
      update((x) => setPath(x.settings, el.dataset.path, valueOf(el)), { silent: true });
      toast('Saved');
    } else if (el.dataset.sport) {
      const f = el.dataset.field;
      update((x) => {
        const sp = x.sports.find((y) => y.id === el.dataset.sport);
        if (sp) sp[f] = f === 'gear' ? lines(el.value) : valueOf(el);
      }, { silent: true });
      toast('Saved');
    } else if (el.dataset.rule) {
      const f = el.dataset.field;
      update((x) => {
        const r = x.rules.find((y) => y.id === el.dataset.rule);
        if (r) r[f] = f === 'items' ? el.value.split(',').map((v) => v.trim()).filter(Boolean) : el.value;
      }, { silent: true });
      toast('Saved');
    } else if (el.dataset.placeCat) {
      update((x) => { x.settings.places[el.dataset.placeCat].category = el.value; });
    } else if (el.dataset.move) {
      update((x) => { x.settings.places[el.dataset.move].mode = el.value; });
      toast(`Moved to ${MODES[el.value].toLowerCase()}`);
    } else if (el.dataset.addrSearch) {
      // typed an address without picking a suggestion: take the best match
      const id = el.dataset.addrSearch;
      setTimeout(async () => {
        if (get().settings.places[id]?.address === el.value || !el.isConnected) return;
        const [r] = await searchAddress(el.value);
        if (r) { setAddress(id, r); toast(`Address found: ${r.label}`); } else toast('Address not found. Try adding the town.');
      }, 300);
    } else if (el.dataset.import != null && el.files?.[0]) {
      try {
        const data = JSON.parse(await el.files[0].text());
        if (data.version !== 1 || !data.settings) throw new Error('Not a Handled backup');
        replace(data);
        toast('Backup restored');
      } catch (err) { toast(err.message); }
    }
  };

  root.querySelectorAll('details.place').forEach((d) => d.addEventListener('toggle', () => {
    if (d.open) openPlaces.add(d.dataset.place); else openPlaces.delete(d.dataset.place);
  }));

  let timer;
  const setAddress = (id, r) => update((x) => Object.assign(x.settings.places[id], { address: r.label, lat: r.lat, lon: r.lon, coordsFromStop: false }));
  root.oninput = (e) => {
    const aid = e.target.dataset.addrSearch;
    if (aid) {
      clearTimeout(timer);
      const box = root.querySelector(`[data-suggest-addr="${aid}"]`);
      const q = e.target.value;
      timer = setTimeout(async () => {
        const res = await searchAddress(q);
        box.innerHTML = res.map((r) => `<button type="button" data-pick-addr="${aid}" data-label="${esc(r.label)}" data-lat="${r.lat}" data-lon="${r.lon}">${r.country ? `<b class="cc">${r.country}</b>` : ''}${esc(r.label)}</button>`).join('') || '<span class="sg-none">No address found. Try adding the town or postcode.</span>';
      }, 400);
      return;
    }
    const id = e.target.dataset.stopSearch;
    if (!id) return;
    clearTimeout(timer);
    const box = root.querySelector(`[data-suggest="${id}"]`);
    const q = e.target.value;
    timer = setTimeout(async () => {
      try {
        const res = await searchStops(q);
        box.innerHTML = res.map((r) => `<button type="button" data-pick="${id}" data-id="${r.id}" data-name="${esc(r.name)}" data-lat="${r.lat ?? ''}" data-lon="${r.lon ?? ''}">${esc(r.name)}</button>`).join('');
      } catch { box.innerHTML = '<span class="muted small">Stop search unavailable</span>'; }
    }, 250);
  };

  root.onsubmit = (e) => {
    if (e.target.dataset.form !== 'place') return;
    e.preventDefault();
    const label = e.target.label.value.trim();
    if (!label) return;
    let id = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || uid();
    if (get().settings.places[id]) id += '-' + uid().slice(0, 4);
    openPlaces.add(id);
    update((x) => { x.settings.places[id] = place(label, { mode: e.target.dataset.mode || 'transit', category: e.target.category.value }); });
    setTimeout(() => root.querySelector(`[data-addr-search="${id}"]`)?.focus(), 50);
  };

  root.onclick = async (e) => {
    const t = e.target.closest('button,[data-pick]');
    if (!t) return;
    const d = t.dataset;
    if (d.pickAddr) {
      clearTimeout(timer);
      setAddress(d.pickAddr, { label: d.label, lat: Number(d.lat), lon: Number(d.lon) });
      toast('Address saved');
    } else if (d.pick) {
      update((x) => {
        const p = x.settings.places[d.pick];
        p.stop = d.name; p.stopId = d.id;
        if (d.lat && (p.lat == null || p.coordsFromStop)) { p.lat = Number(d.lat); p.lon = Number(d.lon); p.coordsFromStop = true; }
      });
      toast(`Stop set: ${d.name}`);
    } else if (d.here) {
      try {
        const pos = await locate();
        update((x) => Object.assign(x.settings.places[d.here], { lat: pos.lat, lon: pos.lon, coordsFromStop: false }));
        toast('Location saved');
      } catch (err) { toast(err.message); }
    } else if (d.delPlace) {
      update((x) => { delete x.settings.places[d.delPlace]; });
    } else if (t.hasAttribute('data-add-sport')) {
      update((x) => x.sports.push({ id: uid(), name: 'New sport', outdoor: false, gear: [] }));
    } else if (d.delSport) {
      update((x) => { x.sports = x.sports.filter((y) => y.id !== d.delSport); });
    } else if (t.hasAttribute('data-add-rule')) {
      update((x) => x.rules.push({ id: uid(), when: 'rain', scope: 'day', items: [] }));
    } else if (d.delRule) {
      update((x) => { x.rules = x.rules.filter((y) => y.id !== d.delRule); });
    } else if (t.hasAttribute('data-notif-on')) {
      try { await enableNotifications(); toast('Notifications on'); } catch (err) { toast(err.message); }
    } else if (t.hasAttribute('data-notif-off')) {
      update((x) => { x.settings.notifications = false; });
    } else if (t.hasAttribute('data-test')) {
      const b = await composeBriefing(dateKey());
      await show(b.morningTitle, b.morningBody, 'test');
    } else if (t.hasAttribute('data-export')) {
      const blob = new Blob([JSON.stringify(get(), null, 2)], { type: 'application/json' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `handled-backup-${dateKey()}.json` });
      a.click();
      URL.revokeObjectURL(a.href);
    } else if (t.hasAttribute('data-samples')) {
      removeSamples();
      toast('Sample data removed');
    } else if (t.hasAttribute('data-reset')) {
      if (confirm('Reset Handled to a fresh start? This deletes everything in this browser.')) { resetAll(); toast('Reset done'); }
    }
  };
}
