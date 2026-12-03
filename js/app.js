import { load, subscribe } from './store.js';
import { icon, logo } from './icons.js';
import { startScheduler } from './notify.js';
import { mountChat, openChat } from './chat.js';
import * as today from './views/today.js';
import * as plan from './views/plan.js';
import * as settings from './views/settings.js';

const routes = { today, plan, settings };
const NAV = [['today', 'today', 'Today'], ['plan', 'calendar', 'Plan'], ['settings', 'settings', 'Setup']];
const ALIAS = { calendar: 'plan', training: 'plan', todos: 'today' };
const ctx = {};
let current = null;
let seq = 0;

const routeName = () => {
  const r = location.hash.replace(/^#\/?/, '').split('?')[0];
  return routes[r] ? r : ALIAS[r] || 'today';
};

function renderNav() {
  const n = routeName();
  const links = NAV.map(([id, ic, label]) => `<a href="#/${id}" class="nav-i ${id === n ? 'on' : ''}" ${id === n ? 'aria-current="page"' : ''}>${icon(ic, 18)}<span>${label}</span></a>`).join('');
  document.getElementById('mast').innerHTML = `<a class="brand" href="#/today">${logo(32)}<span>Handled</span></a><nav class="mast-nav" aria-label="Main">${links}</nav>`;
  document.getElementById('tabbar').innerHTML = links;
}

async function draw(first = false) {
  const name = routeName();
  if (name !== current) { first = true; current = name; window.scrollTo(0, 0); }
  renderNav();
  const my = ++seq;
  try {
    await routes[name].render(document.getElementById('view'), ctx, { first, alive: () => my === seq });
  } catch (e) {
    console.error(e);
    document.getElementById('view').innerHTML = `<p class="err">Something went wrong: ${String(e.message || e)}</p>`;
  }
}

load();
mountChat();
const chatLink = () => { if (/^#\/?(inbox|chat)/.test(location.hash)) { history.replaceState(null, '', '#/today'); openChat(); } };
chatLink();
window.addEventListener('hashchange', () => { chatLink(); draw(true); });
subscribe(() => draw(false));
document.getElementById('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') e.target.close(); });
draw(true);
startScheduler();
// Keep tram times and leave-by current.
setInterval(() => { if (routeName() === 'today' && !document.getElementById('modal').open) draw(false); }, 60000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
