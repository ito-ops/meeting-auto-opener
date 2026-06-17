const listEl = document.getElementById('list');
const statusEl = document.getElementById('status');
const sourceBadge = document.getElementById('source-badge');

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function fmtRelative(ts) {
  const diff = ts - Date.now();
  const min = Math.round(diff / 60000);
  if (min <= 0) return 'now';
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `in ${h}h ${m}m` : `in ${h}h`;
}

function render(state) {
  state = state || {};
  sourceBadge.textContent = state.source === 'api' ? 'Calendar API' : 'iCal';

  if (state.lastError) {
    statusEl.textContent = state.lastError;
    statusEl.classList.add('error');
  } else {
    const when = state.lastSync ? `Last checked ${fmtTime(state.lastSync)}` : 'Not synced yet';
    const n = (state.scheduled || []).length;
    statusEl.textContent = `${when} · ${n} meeting${n === 1 ? '' : 's'} queued`;
    statusEl.classList.remove('error');
  }

  const scheduled = (state.scheduled || []).slice().sort((a, b) => a.openAt - b.openAt);
  listEl.innerHTML = '';
  if (scheduled.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'No upcoming meetings with conference links.';
    listEl.appendChild(li);
    return;
  }

  for (const ev of scheduled) {
    const li = document.createElement('li');

    const title = document.createElement('div');
    title.className = 'item-title';
    title.textContent = ev.title;
    li.appendChild(title);

    const meta = document.createElement('div');
    meta.className = 'item-meta';

    const time = document.createElement('span');
    time.textContent = `${fmtTime(ev.start)} · opens ${fmtRelative(ev.openAt)}`;
    meta.appendChild(time);

    const kinds = [...new Set((ev.links || []).map((l) => l.kind))];
    for (const kind of kinds) {
      const tag = document.createElement('span');
      tag.className = `tag ${kind}`;
      tag.textContent = kind;
      meta.appendChild(tag);
    }

    li.appendChild(meta);
    listEl.appendChild(li);
  }
}

async function load() {
  const state = await chrome.storage.local.get(null);
  render(state);
}

document.getElementById('refresh').addEventListener('click', async () => {
  statusEl.textContent = 'Refreshing…';
  statusEl.classList.remove('error');
  const res = await chrome.runtime.sendMessage({ type: 'sync' });
  if (res?.state) render(res.state);
  else await load();
});

document.getElementById('options').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

chrome.storage.onChanged.addListener((_c, area) => {
  if (area === 'local') load();
});

load();
