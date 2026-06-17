// Minimal but practical iCalendar (RFC 5545) parser focused on what this
// extension needs: timed VEVENTs that contain a conference link, with basic
// recurrence (RRULE) expansion limited to a short look-ahead window.
//
// Full RRULE / VTIMEZONE handling is intentionally out of scope. For exact,
// real-time data (incl. Google's own recurrence expansion) use the Calendar
// API source instead — see lib/gcal.js.

import { extractLinks } from './links.js';

const WEEKDAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const DAY_MS = 24 * 60 * 60 * 1000;

// --- line handling -------------------------------------------------------

// Unfold continuation lines (a CRLF followed by a space or tab is a fold).
function unfold(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '');
}

function parseLine(line) {
  const idx = line.indexOf(':');
  if (idx === -1) return null;
  const left = line.slice(0, idx);
  const value = line.slice(idx + 1);
  const segs = left.split(';');
  const name = segs[0].toUpperCase();
  const params = {};
  for (let i = 1; i < segs.length; i++) {
    const eq = segs[i].indexOf('=');
    if (eq !== -1) {
      params[segs[i].slice(0, eq).toUpperCase()] = segs[i].slice(eq + 1).replace(/^"|"$/g, '');
    }
  }
  return { name, params, value };
}

// Un-escape RFC 5545 TEXT values.
function decodeText(v) {
  return v
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

// --- time handling -------------------------------------------------------

// Offset (ms) between the given IANA time zone and UTC at the given instant.
function getTzOffsetMs(timeZone, date) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const asUTC = Date.UTC(+map.year, +map.month - 1, +map.day, +map.hour, +map.minute, +map.second);
  return asUTC - date.getTime();
}

// Convert a wall-clock time in an IANA zone to a UTC Date (DST-aware).
function wallTimeToUtc(y, mo, d, h, mi, s, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  const offset = getTzOffsetMs(tz, new Date(guess));
  let utc = guess - offset;
  const offset2 = getTzOffsetMs(tz, new Date(utc));
  if (offset2 !== offset) utc = guess - offset2;
  return new Date(utc);
}

// Build a converter for a given zone context so each recurrence occurrence is
// resolved independently (correct across DST boundaries).
function makeConverter(tz, isUTC) {
  return (y, mo, d, h, mi, s) => {
    if (isUTC) return new Date(Date.UTC(y, mo - 1, d, h, mi, s));
    if (tz) {
      try {
        return wallTimeToUtc(y, mo, d, h, mi, s, tz);
      } catch {
        /* unknown zone (e.g. Windows tz name) → fall back to local */
      }
    }
    return new Date(y, mo - 1, d, h, mi, s);
  };
}

// Parse a DATE / DATE-TIME value into components + a resolved instant.
function parseDateValue(value, params) {
  const v = value.trim();
  if (params.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
    const y = +v.slice(0, 4);
    const mo = +v.slice(4, 6);
    const d = +v.slice(6, 8);
    return {
      dateOnly: true,
      isUTC: false,
      tz: null,
      components: { y, mo, d, h: 0, mi: 0, s: 0 },
      instant: new Date(y, mo - 1, d),
    };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/.exec(v);
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  const h = +m[4];
  const mi = +m[5];
  const s = +m[6];
  const isUTC = m[7] === 'Z';
  const tz = !isUTC && params.TZID ? params.TZID : null;
  const convert = makeConverter(tz, isUTC);
  return {
    dateOnly: false,
    isUTC,
    tz,
    components: { y, mo, d, h, mi, s },
    instant: convert(y, mo, d, h, mi, s),
  };
}

// --- recurrence ----------------------------------------------------------

function parseRRule(value) {
  const rule = {};
  for (const part of value.split(';')) {
    const eq = part.indexOf('=');
    if (eq !== -1) rule[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1);
  }
  return rule;
}

function addDaysUTC(date, n) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}

// Expand occurrences whose start falls within [windowStart, windowEnd].
// comp: wall-clock components of DTSTART. convert: components -> instant.
function expandOccurrences(comp, rule, convert, windowStart, windowEnd) {
  const { h, mi, s } = comp;
  if (!rule || !rule.FREQ) {
    return [convert(comp.y, comp.mo, comp.d, h, mi, s)];
  }

  const freq = rule.FREQ.toUpperCase();
  const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10));
  const count = rule.COUNT ? parseInt(rule.COUNT, 10) : null;
  let until = null;
  if (rule.UNTIL) {
    const u = parseDateValue(rule.UNTIL, {});
    if (u) until = u.instant.getTime();
  }
  const byday = rule.BYDAY
    ? rule.BYDAY.split(',').map((x) => x.replace(/^[+-]?\d+/, '').toUpperCase())
    : null;

  const results = [];
  let cursor = new Date(Date.UTC(comp.y, comp.mo - 1, comp.d));
  let generated = 0;
  const winStart = windowStart.getTime();
  const winEnd = windowEnd.getTime();
  const MAX_ITER = 20000;

  const toInstant = (dateUTC) =>
    convert(dateUTC.getUTCFullYear(), dateUTC.getUTCMonth() + 1, dateUTC.getUTCDate(), h, mi, s);

  for (let iter = 0; iter < MAX_ITER; iter++) {
    let days;
    if (freq === 'WEEKLY' && byday) {
      const base = cursor;
      const baseDow = base.getUTCDay();
      days = byday.map((wd) => addDaysUTC(base, (WEEKDAYS[wd] ?? baseDow) - baseDow));
      days.sort((a, b) => a - b);
    } else {
      days = [cursor];
    }

    let stop = false;
    for (const dd of days) {
      const t = toInstant(dd).getTime();
      if (until !== null && t > until) {
        stop = true;
        break;
      }
      if (count !== null && generated >= count) {
        stop = true;
        break;
      }
      generated++;
      if (t >= winStart && t <= winEnd) results.push(new Date(t));
    }
    if (stop) break;

    if (freq === 'DAILY') cursor = addDaysUTC(cursor, interval);
    else if (freq === 'WEEKLY') cursor = addDaysUTC(cursor, 7 * interval);
    else if (freq === 'MONTHLY') {
      const c = new Date(cursor);
      c.setUTCMonth(c.getUTCMonth() + interval);
      cursor = c;
    } else if (freq === 'YEARLY') {
      const c = new Date(cursor);
      c.setUTCFullYear(c.getUTCFullYear() + interval);
      cursor = c;
    } else {
      break; // unsupported FREQ (HOURLY/MINUTELY/SECONDLY)
    }

    // Stop once we've stepped clearly past the look-ahead window.
    if (toInstant(cursor).getTime() > winEnd + 2 * DAY_MS) break;
  }

  return results;
}

// --- public API ----------------------------------------------------------

// Parse an .ics document and return timed events that contain a conference
// link and whose start lies within [windowStart, windowEnd] (Date objects).
export function parseICS(text, opts, windowStart, windowEnd) {
  const lines = unfold(text).split('\n');
  const events = [];
  let cur = null;
  let innerDepth = 0; // nesting depth of components inside a VEVENT (e.g. VALARM)

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line === 'BEGIN:VEVENT') {
      cur = { props: {}, exdates: [] };
      innerDepth = 0;
      continue;
    }
    if (line === 'END:VEVENT') {
      if (cur) events.push(cur);
      cur = null;
      continue;
    }
    // Outside a VEVENT: ignore everything (VCALENDAR wrapper, VTIMEZONE, etc.).
    if (!cur) continue;

    // Inside a VEVENT: skip nested components such as VALARM.
    if (line.startsWith('BEGIN:')) {
      innerDepth++;
      continue;
    }
    if (line.startsWith('END:')) {
      innerDepth = Math.max(0, innerDepth - 1);
      continue;
    }
    if (innerDepth > 0) continue;

    const p = parseLine(line);
    if (!p) continue;
    if (p.name === 'EXDATE') {
      for (const v of p.value.split(',')) {
        const dv = parseDateValue(v, p.params);
        if (dv && dv.instant) cur.exdates.push(dv.instant.getTime());
      }
    } else if (!(p.name in cur.props)) {
      cur.props[p.name] = { params: p.params, value: p.value };
    }
  }

  const out = [];
  for (const ev of events) {
    const dt = ev.props.DTSTART;
    if (!dt) continue;
    const parsed = parseDateValue(dt.value, dt.params);
    if (!parsed || parsed.dateOnly) continue; // skip all-day events

    const summary = ev.props.SUMMARY ? decodeText(ev.props.SUMMARY.value) : '(no title)';
    const desc = ev.props.DESCRIPTION ? decodeText(ev.props.DESCRIPTION.value) : '';
    const loc = ev.props.LOCATION ? decodeText(ev.props.LOCATION.value) : '';
    const url = ev.props.URL ? ev.props.URL.value : '';
    const xconf = ev.props['X-GOOGLE-CONFERENCE'] ? ev.props['X-GOOGLE-CONFERENCE'].value : '';
    const links = extractLinks([loc, url, xconf, desc].join('\n'), opts);
    if (links.length === 0) continue;

    const uid = ev.props.UID ? ev.props.UID.value : summary;
    const convert = makeConverter(parsed.tz, parsed.isUTC);
    const rule = ev.props.RRULE ? parseRRule(ev.props.RRULE.value) : null;
    const occurrences = expandOccurrences(parsed.components, rule, convert, windowStart, windowEnd);

    for (const inst of occurrences) {
      const t = inst.getTime();
      if (ev.exdates.includes(t)) continue;
      out.push({
        id: `${uid}@${t}`,
        title: summary,
        start: t,
        links,
        source: 'ics',
      });
    }
  }
  return out;
}
