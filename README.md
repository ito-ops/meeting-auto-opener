# Meeting Auto Opener

A Google Chrome extension (Manifest V3) that reads your Google Calendar and
**automatically opens the Zoom / Google Meet link 1 minute before each meeting
starts** — so you never miss the start of a call digging through your calendar.

- Schedules a precise one-shot alarm at `start − leadMinutes` for every upcoming
  meeting that has a conference link.
- Opens Zoom, Google Meet (and optionally Microsoft Teams) links in a new tab,
  brings the window to the front, and shows a desktop notification.
- Two calendar sources — pick whichever you prefer in **Settings**:
  - **Secret iCal URL** — zero setup, works immediately.
  - **Google Calendar API** — real-time, official recurring-event expansion
    (needs a one-time OAuth setup).

---

## Install (load unpacked)

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select this folder.
4. Pin the extension and click its icon → **Settings** to configure a calendar
   source (see below).

> The lead time defaults to **1 minute**. You can change it in Settings.

---

## Option A — Secret iCal URL (no setup, recommended to start)

1. Open [Google Calendar](https://calendar.google.com) on the web.
2. **Settings ⚙ → Settings for my calendars →** choose the calendar you want.
3. Scroll to **Integrate calendar** and copy the **Secret address in iCal
   format** (ends in `.../basic.ics`).
4. In the extension **Settings**, choose **Secret iCal URL**, paste the address
   (one per line for multiple calendars), and **Save**.

⚠️ Treat that URL like a password — anyone with it can read your calendar.

**Note:** Google's private iCal feed can lag behind real time (newly created or
just-edited events may take a while to appear). For meetings created well in
advance this is fine; if you need real-time accuracy, use Option B.

---

## Option B — Google Calendar API (real-time, OAuth)

This path uses the official API and lets Google expand recurring events, so it's
the most accurate. It needs a one-time OAuth client.

1. Load the extension unpacked (Option A, steps 1–3) and copy its **Extension
   ID** (shown on `chrome://extensions`, and in the extension's Settings page).
2. Go to the [Google Cloud Console](https://console.cloud.google.com/):
   - Create / pick a project.
   - **APIs & Services → Library →** enable **Google Calendar API**.
   - **APIs & Services → OAuth consent screen →** configure it (External is
     fine) and add your Google account as a **Test user**.
   - **APIs & Services → Credentials → Create credentials → OAuth client ID →**
     application type **Chrome Extension**, and paste your Extension ID.
   - Copy the generated **Client ID** (looks like `xxxx.apps.googleusercontent.com`).
3. Open `manifest.json` and replace the `oauth2.client_id` placeholder with your
   Client ID.
4. Reload the extension on `chrome://extensions`.
5. In **Settings**, choose **Google Calendar API**, click **Connect Google
   account**, and approve. Done.

The requested scope is read-only: `calendar.events.readonly`.

---

## Settings

| Setting | Default | Notes |
| --- | --- | --- |
| Open this many minutes before start | `1` | The "1 minute before" behaviour. |
| Look ahead (hours) | `24` | How far ahead meetings are scheduled. |
| Re-check calendar every (minutes) | `10` | Background refresh interval. |
| Zoom / Meet / Teams | Zoom + Meet on | Which providers to open. |
| Make the opened tab active | on | |
| Bring the browser window to the front | on | |
| Show a desktop notification | on | |

The popup shows the meetings currently queued, when each will open, and the last
sync status. Use **Refresh now** to re-read the calendar immediately.

---

## How it works

```
background.js (service worker)
  ├─ every refreshMinutes (chrome.alarms): read calendar within the look-ahead window
  ├─ for each meeting with a conference link → chrome.alarms.create at start − lead
  └─ on alarm fire → chrome.tabs.create(link) + notification, mark as opened

lib/settings.js  shared settings + defaults (chrome.storage.sync)
lib/links.js     extract Zoom / Meet / Teams URLs from text
lib/ics.js       parse the iCal feed (incl. basic RRULE expansion, DST-aware)
lib/gcal.js      Google Calendar API source (chrome.identity OAuth)
```

State (queued meetings, last sync, already-opened set) lives in
`chrome.storage.local`; user settings live in `chrome.storage.sync`.

### Limitations

- The iCal parser supports common `RRULE` cases (DAILY / WEEKLY+BYDAY / MONTHLY /
  YEARLY with `INTERVAL` / `COUNT` / `UNTIL`, plus `EXDATE`). Exotic rules and
  Windows-style `TZID` names from non-Google feeds may not resolve exactly — use
  Option B (API) for full accuracy.
- All-day events are ignored (no start time to anchor to).
- Alarms only fire while Chrome is running. On launch the extension catches up
  and opens links for any meeting whose open-time is within the last 5 minutes.

---

## License

MIT — see [LICENSE](LICENSE).
