// Morning briefing, evening preview and leave-by alerts.
// While the app is open (tab or installed app) this checks every 30s and fires system notifications.
// True background push on iPhone needs the app hosted online + a push server (next phase).
import { get, update } from './store.js';
import { composeBriefing } from './briefing.js';
import { dateKey, addDays, hm } from './utils.js';

export async function show(title, body, tag) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  const opts = { body, tag, icon: 'icons/icon.svg' };
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) await reg.showNotification(title, opts);
  else new Notification(title, opts);
  return true;
}

export async function enableNotifications() {
  if (!('Notification' in window)) throw new Error('This browser does not support notifications');
  const p = await Notification.requestPermission();
  if (p !== 'granted') throw new Error('Notifications were blocked. Allow them in your browser settings.');
  update((s) => { s.settings.notifications = true; });
}

let busy = false;
async function check() {
  const st = get();
  const s = st.settings;
  if (busy || !s.notifications || !('Notification' in window) || Notification.permission !== 'granted') return;
  busy = true;
  try {
    const now = new Date();
    const k = dateKey(now);
    const t = hm(now);
    const sent = st.notified[k] || {};
    const mark = (id) => update((x) => {
      (x.notified[k] ||= {})[id] = true;
      for (const day of Object.keys(x.notified)) if (day < dateKey(addDays(now, -7))) delete x.notified[day];
    }, { silent: true });

    // Morning briefing (also catches up if the app opens later in the morning).
    if (t >= s.briefingTime && t < '12:00' && !sent.morning) {
      mark('morning');
      const b = await composeBriefing(k);
      await show(b.morningTitle, b.morningBody, 'morning');
    }
    // Evening preview of tomorrow.
    if (t >= s.eveningTime && !sent.evening) {
      mark('evening');
      const b = await composeBriefing(dateKey(addDays(now, 1)));
      await show('Tomorrow, sorted', b.eveningBody, 'evening');
    }
    // Leave-by alerts.
    const b = await composeBriefing(k);
    for (const l of Object.values(b.leaves).filter((x) => x.leave)) {
      const id = `leave:${l.ev.id}`;
      const alertAt = l.leave.getTime() - (Number(s.leaveAlertMin) || 10) * 60000;
      if (!sent[id] && now >= alertAt && now <= l.leave.getTime() + 2 * 60000) {
        mark(id);
        await show(`Leave at ${hm(l.leave)}`, `${l.how}. For ${l.ev.title} at ${l.ev.start}${l.toLabel ? ', ' + l.toLabel : ''}.`, id);
      }
    }
  } catch (e) {
    console.warn('notification check failed', e);
  } finally {
    busy = false;
  }
}

export function startScheduler() {
  check();
  setInterval(check, 30000);
}
