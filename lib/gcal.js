// Google Calendar API source. Uses chrome.identity for OAuth and asks Google to
// expand recurring events (singleEvents=true), so this path is more accurate and
// up-to-date than the iCal feed. Requires a one-time OAuth client setup — see
// README.md ("Option B").

import { extractLinks } from './links.js';

export function getToken(interactive) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive: !!interactive }, (token) => {
      if (chrome.runtime.lastError || !token) {
        reject(new Error(chrome.runtime.lastError?.message || 'No auth token'));
      } else {
        resolve(token);
      }
    });
  });
}

function removeToken(token) {
  return new Promise((resolve) => {
    chrome.identity.removeCachedAuthToken({ token }, () => resolve());
  });
}

export async function isAuthorized() {
  try {
    await getToken(false);
    return true;
  } catch {
    return false;
  }
}

// Fetch timed events containing a conference link in [windowStart, windowEnd]
// (epoch ms). Set interactive=true to allow the consent popup.
export async function fetchEvents(opts, windowStart, windowEnd, interactive = false) {
  let token = await getToken(interactive);
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: new Date(windowStart).toISOString(),
    timeMax: new Date(windowEnd).toISOString(),
    maxResults: '50',
  });
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`;

  let res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    await removeToken(token);
    token = await getToken(interactive);
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  }
  if (!res.ok) {
    throw new Error(`Calendar API error ${res.status}: ${await res.text()}`);
  }

  const data = await res.json();
  const out = [];
  for (const ev of data.items || []) {
    if (ev.status === 'cancelled') continue;
    if (!ev.start || !ev.start.dateTime) continue; // skip all-day events
    const start = new Date(ev.start.dateTime).getTime();

    const parts = [];
    if (ev.hangoutLink) parts.push(ev.hangoutLink);
    if (ev.conferenceData?.entryPoints) {
      for (const e of ev.conferenceData.entryPoints) {
        if (e.uri) parts.push(e.uri);
      }
    }
    if (ev.location) parts.push(ev.location);
    if (ev.description) parts.push(ev.description);

    const links = extractLinks(parts.join('\n'), opts);
    if (links.length === 0) continue;

    out.push({
      id: `${ev.id}@${start}`,
      title: ev.summary || '(no title)',
      start,
      links,
      source: 'api',
    });
  }
  return out;
}
