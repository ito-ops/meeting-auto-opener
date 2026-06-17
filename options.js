import { DEFAULTS, getSettings, setSettings } from './lib/settings.js';

const fields = {
  icsUrls: document.getElementById('icsUrls'),
  leadMinutes: document.getElementById('leadMinutes'),
  lookaheadHours: document.getElementById('lookaheadHours'),
  refreshMinutes: document.getElementById('refreshMinutes'),
  openZoom: document.getElementById('openZoom'),
  openMeet: document.getElementById('openMeet'),
  openTeams: document.getElementById('openTeams'),
  activateTab: document.getElementById('activateTab'),
  focusWindow: document.getElementById('focusWindow'),
  notify: document.getElementById('notify'),
};

const icsBlock = document.getElementById('ics-block');
const apiBlock = document.getElementById('api-block');
const authStatus = document.getElementById('auth-status');
const savedEl = document.getElementById('saved');

function selectedSource() {
  return document.querySelector('input[name="source"]:checked')?.value || 'ics';
}

function reflectSource() {
  const src = selectedSource();
  icsBlock.classList.toggle('disabled', src !== 'ics');
  apiBlock.classList.toggle('disabled', src !== 'api');
}

async function load() {
  const s = await getSettings();
  document.querySelector(`input[name="source"][value="${s.source}"]`).checked = true;
  fields.icsUrls.value = s.icsUrls;
  fields.leadMinutes.value = s.leadMinutes;
  fields.lookaheadHours.value = s.lookaheadHours;
  fields.refreshMinutes.value = s.refreshMinutes;
  fields.openZoom.checked = s.openZoom;
  fields.openMeet.checked = s.openMeet;
  fields.openTeams.checked = s.openTeams;
  fields.activateTab.checked = s.activateTab;
  fields.focusWindow.checked = s.focusWindow;
  fields.notify.checked = s.notify;

  document.getElementById('ext-id').textContent = chrome.runtime.id;
  reflectSource();
  refreshAuthStatus();
}

async function refreshAuthStatus() {
  try {
    const { isAuthorized } = await import('./lib/gcal.js');
    const ok = await isAuthorized();
    authStatus.textContent = ok ? '✓ Connected' : 'Not connected';
    authStatus.classList.toggle('error', !ok);
  } catch {
    authStatus.textContent = '';
  }
}

document.querySelectorAll('input[name="source"]').forEach((el) =>
  el.addEventListener('change', reflectSource)
);

document.getElementById('authorize').addEventListener('click', async () => {
  authStatus.textContent = 'Connecting…';
  authStatus.classList.remove('error');
  const res = await chrome.runtime.sendMessage({ type: 'authorize' });
  if (res?.ok) {
    authStatus.textContent = '✓ Connected';
    authStatus.classList.remove('error');
  } else {
    authStatus.textContent = `Failed: ${res?.error || 'unknown error'}`;
    authStatus.classList.add('error');
  }
});

document.getElementById('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const patch = {
    source: selectedSource(),
    icsUrls: fields.icsUrls.value.trim(),
    leadMinutes: clamp(+fields.leadMinutes.value, 0, 60, DEFAULTS.leadMinutes),
    lookaheadHours: clamp(+fields.lookaheadHours.value, 1, 168, DEFAULTS.lookaheadHours),
    refreshMinutes: clamp(+fields.refreshMinutes.value, 1, 120, DEFAULTS.refreshMinutes),
    openZoom: fields.openZoom.checked,
    openMeet: fields.openMeet.checked,
    openTeams: fields.openTeams.checked,
    activateTab: fields.activateTab.checked,
    focusWindow: fields.focusWindow.checked,
    notify: fields.notify.checked,
  };
  await setSettings(patch);
  savedEl.textContent = '✓ Saved';
  setTimeout(() => (savedEl.textContent = ''), 2000);
});

function clamp(n, min, max, fallback) {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

load();
