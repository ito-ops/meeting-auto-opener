// Extracts conference (Zoom / Meet / Teams) links from arbitrary text such as an
// event description, location field or Google Calendar conferenceData.

const PATTERNS = {
  zoom: /https:\/\/[a-z0-9.-]*zoom\.us\/[^\s<>"'`\\)\]}]+/gi,
  meet: /https:\/\/meet\.google\.com\/[a-z0-9-]+(?:\?[^\s<>"'`\\)\]}]*)?/gi,
  teams: /https:\/\/teams\.(?:microsoft|live)\.com\/[^\s<>"'`\\)\]}]+/gi,
};

// Trim trailing punctuation that commonly clings to URLs in prose, and un-escape
// the couple of HTML entities Google sometimes leaves in descriptions.
function clean(url) {
  return url
    .replace(/&amp;/g, '&')
    .replace(/[.,;:!?]+$/, '');
}

// text: string to scan. opts: { openZoom, openMeet, openTeams }.
// Returns a de-duplicated array of { kind, url }.
export function extractLinks(text, opts) {
  if (!text) return [];
  const found = [];
  const scan = (kind, enabled) => {
    if (!enabled) return;
    const re = PATTERNS[kind];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      found.push({ kind, url: clean(m[0]) });
    }
  };
  scan('zoom', opts.openZoom);
  scan('meet', opts.openMeet);
  scan('teams', opts.openTeams);

  const seen = new Set();
  return found.filter((l) => {
    if (seen.has(l.url)) return false;
    seen.add(l.url);
    return true;
  });
}
