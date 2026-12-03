// One place that assembles the briefing, used by the Today screen and by notifications.
import { get } from './store.js';
import { getWeather, daySummary, hoursRange, describe, weatherPlace } from './weather.js';
import { leaveBy } from './transit.js';
import { eventsOn, buildBag, topTodos } from './logic.js';
import { hm, pad, cap, fmtShort, parseKey } from './utils.js';

export async function composeBriefing(key) {
  const st = get();
  const s = st.settings;
  let wx = null, wxError = null;
  try { wx = await getWeather(); } catch (e) { wxError = e.message || 'Weather unavailable'; }

  const events = eventsOn(st, key);
  const bag = buildBag(st, key, wx);
  const leaveList = (await Promise.all(events.map((ev) => leaveBy(st, ev)))).filter(Boolean);
  const leaves = Object.fromEntries(leaveList.map((l) => [l.ev.id, l]));
  const firstLeave = leaveList.filter((l) => l.leave).sort((a, b) => a.leave - b.leave)[0];
  const day = daySummary(wx, key);
  const rainFrom = hoursRange(wx, key, 7, 22).find((h) => h.rain >= s.rainProb);
  const todos = topTodos(st, key);

  const timed = events.filter((e) => e.category !== 'holiday');
  const NUM = ['Nothing', 'One thing', 'Two things', 'Three things', 'Four things', 'Five things'];
  const parts = [timed.length ? `${NUM[timed.length] || timed.length + ' things'} booked` : 'Nothing booked'];
  if (firstLeave) parts.push(`Leave at ${hm(firstLeave.leave)} for ${firstLeave.ev.title}`);
  if (rainFrom) parts.push(`Rain likely from ${pad(rainFrom.h)}:00`);
  else if (day) parts.push(`${cap(describe(day.code).toLowerCase())}, up to ${Math.round(day.max)}°`);
  const summary = parts.join('. ') + '.';

  const allItems = bag.groups.flatMap((g) => g.items.map((i) => i.label));
  const itemsText = allItems.length ? allItems.slice(0, 5).join(', ') + (allItems.length > 5 ? ` +${allItems.length - 5}` : '') : '';
  const wxText = day ? `${Math.round(day.min)}–${Math.round(day.max)}°, ${describe(day.code).toLowerCase()}${rainFrom ? `, rain from ${pad(rainFrom.h)}:00` : ''}` : '';
  const leaveText = firstLeave ? `Leave ${firstLeave.fromLabel} at ${hm(firstLeave.leave)} for ${firstLeave.ev.title} (${firstLeave.how})` : '';

  const morningBody = [
    itemsText && `Bag: ${itemsText}`,
    leaveText,
    wxText,
    todos.length && `Todo: ${todos.slice(0, 3).map((t) => t.text).join(', ')}`,
  ].filter(Boolean).join('\n');

  const eveningBody = [
    timed.length ? `Tomorrow: ${timed.map((e) => `${e.title}${e.start ? ' ' + e.start : ''}`).join(', ')}` : 'Nothing booked tomorrow.',
    itemsText && `Prep tonight: ${itemsText}`,
    leaveText,
  ].filter(Boolean).join('\n');

  return {
    key, st, wx, wxError, wxPlace: weatherPlace(), day, rainFrom, events, bag, leaves, firstLeave, todos, summary,
    morningTitle: `Good morning · ${fmtShort(parseKey(key))}`,
    morningBody: morningBody || 'A clear day. Nothing to pack.',
    eveningBody,
  };
}
