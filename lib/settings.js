// Shared settings helpers. Used by the service worker, options page and popup.

export const DEFAULTS = {
  // Where to read events from: 'ics' (secret iCal URL, no setup) or 'api' (Google Calendar API via OAuth).
  source: 'ics',
  // Newline-separated list of secret iCal (.ics) URLs. Only used when source === 'ics'.
  icsUrls: '',
  // How many minutes before the meeting start to open the link(s).
  leadMinutes: 1,
  // How far ahead to look for meetings (hours).
  lookaheadHours: 24,
  // Which kinds of conference links to open.
  openZoom: true,
  openMeet: true,
  openTeams: false,
  // Show a desktop notification when a meeting is opened.
  notify: true,
  // Bring the browser window to the front when opening.
  focusWindow: true,
  // Make the opened tab the active tab.
  activateTab: true,
  // How often to re-read the calendar and re-schedule (minutes).
  refreshMinutes: 10,
};

export async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULTS);
  return { ...DEFAULTS, ...stored };
}

export async function setSettings(patch) {
  await chrome.storage.sync.set(patch);
}
