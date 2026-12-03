// Chat-style capture: a floating panel available on every screen.
// You type anything; Handled reads dates/times/keywords and offers to turn it into an event or a todo.
import { get, update, subscribe } from './store.js';
import { icon, logo } from './icons.js';
import { openEventForm, toast } from './ui.js';
import { dateKey, addDays, parseKey, esc, uid, relDay, pad, cap } from './utils.js';

// ---------- Understanding a message ----------
const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DOW_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const TODOISH = /^(buy|call|email|text|book|pay|renew|remember|fix|clean|send|order|cancel|check|ask|pick up|get|return|sign|print|reply|acheter|appeler|payer|réserver|envoyer)\b/i;

export function understand(text) {
  const t = text.toLowerCase();
  const now = new Date();
  let date = null, time = null;
  const strip = [];

  const rel = t.match(/\b(today|tonight|this evening|aujourd'hui|ce soir|tomorrow|demain)\b/);
  if (rel) {
    date = dateKey(/tomorrow|demain/.test(rel[1]) ? addDays(now, 1) : now);
    strip.push(rel[0]);
  } else {
    for (let i = 0; i < 7; i++) {
      const m = t.match(new RegExp(`\\b((?:next|this|on)\\s+)?(${DOW[i]}|${DOW_FR[i]})\\b`));
      if (m) { date = dateKey(addDays(now, (i - now.getDay() + 7) % 7 || 7)); strip.push(m[0]); break; }
    }
  }
  if (!date) {
    const m = t.match(/\b(?:on\s+)?(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/);
    if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31) {
      let y = m[3] ? Number(m[3].length === 2 ? '20' + m[3] : m[3]) : now.getFullYear();
      let k = `${y}-${pad(m[2])}-${pad(m[1])}`;
      if (!m[3] && k < dateKey(now)) k = `${y + 1}-${pad(m[2])}-${pad(m[1])}`;
      date = k;
      strip.push(m[0]);
    }
  }
  let tm = t.match(/\b(?:at\s+|à\s+)?(\d{1,2})(?::|h)(\d{2})\b/);
  if (tm && Number(tm[1]) < 24) { time = `${pad(tm[1])}:${tm[2]}`; strip.push(tm[0]); }
  else if ((tm = t.match(/\b(?:at\s+)?(\d{1,2})\s*(am|pm)\b/))) {
    let h = Number(tm[1]) % 12 + (tm[2] === 'pm' ? 12 : 0);
    time = `${pad(h)}:00`; strip.push(tm[0]);
  } else if ((tm = t.match(/\b(?:at\s+|à\s+)?(\d{1,2})h\b/)) && Number(tm[1]) < 24) {
    time = `${pad(tm[1])}:00`; strip.push(tm[0]);
  }
  if (time && !date) date = dateKey(now);

  const st = get();
  let category = 'other', sport = '';
  const sp = st.sports.find((s) => t.includes(s.name.toLowerCase()) || t.includes(s.id));
  if (sp || /\b(gym|run|running|swim|climb|yoga|workout|training|match|foot|tennis|padel)\b/.test(t)) {
    category = 'sport';
    sport = sp?.id || st.sports[0]?.id || '';
  } else if (/\b(dentist|doctor|dr\.?|appointment|rdv|rendez-vous|meeting|physio|haircut|hairdresser|vet|bank)\b/.test(t)) category = 'appointment';
  else if (/\b(trip|flight|holiday|vacation|vacances|weekend away)\b/.test(t)) category = 'holiday';

  let title = text;
  for (const s of strip) title = title.replace(new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ');
  title = title.replace(/\s{2,}/g, ' ').replace(/\s+(on|at|à|le)\s*$/i, '').trim();
  title = cap(title) || text;

  return { date, time, category, sport, title, todoish: TODOISH.test(text.trim()) };
}

// ---------- Replies ----------
const when = (date, time) => `${relDay(date).toLowerCase()}${time ? ` at ${time}` : ''}`;

function reply(item) {
  const p = understand(item.text);
  if (item.status === 'todo') return { text: `Added to your todos${item.due ? `, due ${relDay(item.due).toLowerCase()}` : ''}. ✓` };
  if (item.status === 'event') return { text: `On your calendar for ${when(item.eventDate, item.eventTime)}. ✓` };
  if (item.status === 'done') return { text: 'Cleared. One less thing on your mind.' };
  if (p.date) {
    const lead = p.category === 'sport' ? 'Nice, a session' : p.category === 'appointment' ? 'An appointment' : 'Sounds like a plan';
    return { text: `${lead} ${when(p.date, p.time)}. Shall I put it in your calendar?`, acts: ['event', 'todo', 'done'] };
  }
  if (p.todoish) return { text: 'Want me to add that to your todos?', acts: ['todo', 'event', 'done'] };
  return { text: "Noted. I'll keep it here until you decide what to do with it.", acts: ['todo', 'event', 'done'] };
}

const ACT_LABEL = { event: ['calendar', 'Calendar'], todo: ['todos', 'Todo'], done: ['x', 'Clear'] };
const timeOf = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

// ---------- UI ----------
let panel, fab, log, input;

export const unsortedCount = () => get().inbox.filter((i) => !i.status).length;

function renderLog() {
  if (!panel || panel.hidden) return;
  const items = [...get().inbox].sort((a, b) => a.created.localeCompare(b.created));
  let lastDay = '';
  const parts = [`<div class="msg bot"><div class="bubble">Type a plan, a todo or a thought. For example <em>dentist friday 10:30</em> or <em>buy a gift for Léa</em>.</div></div>`];
  for (const it of items) {
    const day = it.created.slice(0, 10);
    if (day !== lastDay) { parts.push(`<div class="msg-day">${relDay(dateKey(new Date(it.created)))}</div>`); lastDay = day; }
    const r = reply(it);
    parts.push(`<div class="msg me"><div class="bubble">${esc(it.text)}</div><span class="msg-t">${timeOf(it.created)}</span></div>`);
    parts.push(`<div class="msg bot ${it.status ? 'settled' : ''}"><div class="bubble">${esc(r.text)}</div>
      ${r.acts ? `<div class="msg-acts">${r.acts.map((a, i) => `<button class="chip-btn ${i === 0 ? 'main' : ''}" data-act="${a}" data-id="${it.id}">${icon(ACT_LABEL[a][0], 15)} ${ACT_LABEL[a][1]}</button>`).join('')}</div>` : ''}</div>`);
  }
  log.innerHTML = parts.join('');
  log.scrollTop = log.scrollHeight;
}

function renderFab() {
  const n = unsortedCount();
  fab.innerHTML = `${icon('chat', 26)}${n ? `<b class="badge">${n}</b>` : ''}`;
  fab.setAttribute('aria-label', n ? `Open chat, ${n} to sort` : 'Open chat');
}

export function openChat() {
  panel.hidden = false;
  document.body.classList.add('chat-open');
  fab.setAttribute('aria-expanded', 'true');
  renderLog();
  setTimeout(() => input.focus(), 30);
}
export function closeChat() {
  panel.hidden = true;
  document.body.classList.remove('chat-open');
  fab.setAttribute('aria-expanded', 'false');
}

function send() {
  const text = input.value.trim();
  if (!text) return;
  update((s) => s.inbox.push({ id: uid(), text, created: new Date().toISOString() }));
  input.value = '';
  input.style.height = '';
}

function act(kind, id) {
  const it = get().inbox.find((x) => x.id === id);
  if (!it) return;
  const p = understand(it.text);
  if (kind === 'todo') {
    update((s) => {
      s.todos.push({ id: uid(), text: p.date ? p.title : it.text, due: p.date, repeat: 'none', star: false, done: false });
      Object.assign(s.inbox.find((x) => x.id === id), { status: 'todo', due: p.date });
    });
    toast('Added to todos');
  } else if (kind === 'event') {
    openEventForm(null, { title: p.title, date: p.date || dateKey(), start: p.time || '', category: p.category, sport: p.sport || get().sports[0]?.id },
      (ev) => update((s) => Object.assign(s.inbox.find((x) => x.id === id), { status: 'event', eventDate: ev.date, eventTime: ev.start })));
  } else if (kind === 'done') {
    update((s) => { s.inbox.find((x) => x.id === id).status = 'done'; });
  }
}

export function mountChat() {
  fab = document.createElement('button');
  fab.className = 'chat-fab';
  fab.setAttribute('aria-expanded', 'false');
  panel = document.createElement('aside');
  panel.className = 'chat';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Chat with Handled');
  panel.innerHTML = `<header class="chat-h">${logo(20)}<div><strong>Handled</strong><span>Dump anything, sort it later</span></div>
      <button class="icon-btn" data-close-chat aria-label="Close chat">${icon('x')}</button></header>
    <div class="chat-log" role="log" aria-live="polite"></div>
    <form class="chat-in"><textarea rows="1" placeholder="Message Handled…" aria-label="Message"></textarea>
      <button class="send" aria-label="Send">${icon('send', 20)}</button></form>`;
  document.body.append(panel, fab);
  log = panel.querySelector('.chat-log');
  input = panel.querySelector('textarea');

  fab.addEventListener('click', () => (panel.hidden ? openChat() : closeChat()));
  panel.querySelector('[data-close-chat]').addEventListener('click', closeChat);
  panel.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  input.addEventListener('input', () => { input.style.height = ''; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; });
  log.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset.act, b.dataset.id); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); panel.hidden ? openChat() : closeChat(); }
    else if (e.key === 'Escape' && !panel.hidden && !document.getElementById('modal').open) closeChat();
  });
  subscribe(() => { renderFab(); renderLog(); });
  renderFab();
}
