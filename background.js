// Service worker: reads the calendar on a schedule, sets a one-shot alarm for
// each upcoming meeting at (start - leadMinutes), and opens the conference
// link(s) when the alarm fires.

import { getSettings } from './lib/settings.js';
import { parseICS } from './lib/ics.js';
import { fetchEvents, isAuthorized } from './lib/gcal.js';

const REFRESH_ALARM = 'refresh';
const OPEN_PREFIX = 'open:';
const GRACE_MS = 5 * 60 * 1000; // tolerate meetings that started up to 5 min ago

// --- lifecycle -----------------------------------------------------------

chrome.runtime.onInstalled.addListener(init);
chrome.runtime.onStartup.addListener(init);

async function init() {
  const s = await getSettings();
  chrome.alarms.create(REFRESH_ALARM, { periodInMinutes: Math.max(1, s.refreshMinutes) });
  await sync();
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) {
    sync();
  } else if (alarm.name.startsWith(OPEN_PREFIX)) {
    handleOpen(alarm.name.slice(OPEN_PREFIX.length));
  }
});

// Re-sync whenever the user changes settings.
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'sync') sync();
});

// Messages from the popup / options page.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'sync') {
    sync()
      .then((state) => sendResponse({ ok: true, state }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg?.type === 'authorize') {
    import('./lib/gcal.js')
      .then((m) => m.getToken(true))
      .then(() => sync())
      .then((state) => sendResponse({ ok: true, state }))
      .catch((e) => sendResponse({ ok: false, error: String(e) }));
    return true;
  }
  if (msg?.type === 'testOpen') {
    getSettings().then((s) => openLinks([{ kind: 'test', url: msg.url }], 'Test meeting', s));
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

// --- reading events ------------------------------------------------------

async function getEvents(s, windowStart, windowEnd) {
  if (s.source === 'api') {
    return fetchEvents(s, windowStart, windowEnd, false);
  }
  const urls = (s.icsUrls || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  const all = [];
  for (const u of urls) {
    let res;
    try {
      res = await fetch(u, { cache: 'no-store' });
    } catch (e) {
      throw new Error(`Could not fetch iCal feed: ${e.message || e}`);
    }
    if (!res.ok) throw new Error(`iCal feed returned HTTP ${res.status}`);
    const text = await res.text();
    all.push(...parseICS(text, s, new Date(windowStart), new Date(windowEnd)));
  }
  return all;
}

// --- scheduling ----------------------------------------------------------

async function sync() {
  const s = await getSettings();
  const now = Date.now();
  const windowStart = now - GRACE_MS;
  const windowEnd = now + s.lookaheadHours * 3600 * 1000;

  let events = [];
  let error = '';
  try {
    if (s.source === 'ics' && !(s.icsUrls || '').trim()) {
      error = 'No iCal URL set. Open Options and paste your Google Calendar "Secret address in iCal format".';
    } else {
      events = await getEvents(s, windowStart, windowEnd);
    }
  } catch (e) {
    error = String(e.message || e);
  }

  // Clear previously scheduled open-alarms; we rebuild them from fresh data.
  const alarms = await chrome.alarms.getAll();
  for (const a of alarms) {
    if (a.name.startsWith(OPEN_PREFIX)) await chrome.alarms.clear(a.name);
  }

  const { opened = {} } = await chrome.storage.local.get('opened');
  for (const k of Object.keys(opened)) {
    if (opened[k] < now - 12 * 3600 * 1000) delete opened[k];
  }

  const lead = s.leadMinutes * 60 * 1000;
  const pending = {};
  const scheduled = [];

  for (const ev of events) {
    if (opened[ev.id]) continue;
    if (ev.start < now - GRACE_MS) continue; // already well underway
    const openAt = ev.start - lead;
    const entry = { title: ev.title, links: ev.links, start: ev.start, openAt, source: ev.source };
    pending[ev.id] = entry;

    if (openAt <= now + 2000) {
      // Due now (or the window opened while the browser was closed) → open immediately.
      await openEvent(ev.id, entry, opened, pending);
    } else {
      chrome.alarms.create(OPEN_PREFIX + ev.id, { when: openAt });
      scheduled.push({ id: ev.id, ...entry });
    }
  }

  scheduled.sort((a, b) => a.openAt - b.openAt);
  const state = { pending, scheduled, opened, lastSync: now, lastError: error, source: s.source };
  await chrome.storage.local.set(state);
  await updateBadge(scheduled.length);
  return state;
}

// --- opening -------------------------------------------------------------

async function handleOpen(id) {
  const { pending = {}, opened = {} } = await chrome.storage.local.get(['pending', 'opened']);
  const entry = pending[id];
  if (!entry || opened[id]) return;
  await openEvent(id, entry, opened, pending);
  await chrome.storage.local.set({ opened, pending });
  await refreshScheduledState();
}

// Opens the links for one event and records it as opened. Mutates `opened`/`pending`.
async function openEvent(id, entry, opened, pending) {
  const s = await getSettings();
  await openLinks(entry.links, entry.title, s);
  opened[id] = Date.now();
  delete pending[id];
}

async function openLinks(links, title, s) {
  let firstTab = null;
  for (const link of links) {
    try {
      const tab = await chrome.tabs.create({ url: link.url, active: s.activateTab });
      if (!firstTab) firstTab = tab;
    } catch (e) {
      console.error('Failed to open link', link.url, e);
    }
  }
  if (s.focusWindow && firstTab && firstTab.windowId != null) {
    try {
      await chrome.windows.update(firstTab.windowId, { focused: true });
    } catch {
      /* window may be gone */
    }
  }
  if (s.notify) {
    try {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: 'Meeting starting soon',
        message: title,
        priority: 2,
      });
    } catch {
      /* notifications may be unavailable */
    }
  }
}

// --- misc ----------------------------------------------------------------

async function refreshScheduledState() {
  const { pending = {} } = await chrome.storage.local.get('pending');
  const scheduled = Object.entries(pending)
    .map(([id, e]) => ({ id, ...e }))
    .sort((a, b) => a.openAt - b.openAt);
  await chrome.storage.local.set({ scheduled });
  await updateBadge(scheduled.length);
}

async function updateBadge(n) {
  try {
    await chrome.action.setBadgeText({ text: n > 0 ? String(n) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#1a73e8' });
  } catch {
    /* action may be unavailable in some contexts */
  }
}
