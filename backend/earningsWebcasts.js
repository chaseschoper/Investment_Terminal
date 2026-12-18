const cheerio = require("cheerio");
const verifiedSchedule = require("./earningsWebcastSchedule");

const drupalCalendars = [
  ["DRI", "Darden Restaurants", "https://investor.darden.com/events/events"],
  ["FDS", "FactSet", "https://investor.factset.com/news-and-events/events"],
  ["AVO", "Mission Produce", "https://investors.missionproduce.com/news-events/events"],
  ["WGO", "Winnebago Industries", "https://winnebago.gcs-web.com/event-calendar"]
].map(([symbol, company, url]) => ({
  symbol, company, url,
  selector: ".node--type-nir-event",
  titleSelector: ".field-nir-event-title",
  readStart(row) {
    const date = row.find(".nir-widget--event--date").first().text().replace("|", " ").replace(/\s+/g, " ").trim();
    if (!/^[A-Za-z]+ \d{1,2}, \d{4} \d{1,2}:\d{2} [AP]M (?:EST|EDT)$/i.test(date)) return null;
    return date;
  }
}));

const calendars = [
  ...drupalCalendars,
  {
    symbol: "PAYX",
    company: "Paychex",
    url: "https://investor.paychex.com/news-events/ir-calendar",
    selector: "article.media",
    titleSelector: ".media-heading a",
    readStart(row) {
      const time = row.find("time").first();
      const timestamp = time.attr("datetime");
      const easternZone = time.text().trim().match(/\b(EST|EDT)$/)?.[1];
      if (!timestamp || !easternZone) return null;
      return timestamp + (easternZone === "EST" ? "-05:00" : "-04:00");
    }
  }
];

const PAGE_CACHE_MS = 30 * 60 * 1000;
const STALE_CACHE_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const marketDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const sourceCache = new Map();
const refreshes = new Map();

function httpsLink(value, base) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" && !url.username && !url.password &&
      !/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/i.test(url.hostname)
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function parseCalendar(html, calendar) {
  const $ = cheerio.load(html);
  return $(calendar.selector).toArray().flatMap((element) => {
    const row = $(element);
    const heading = row.find(calendar.titleSelector).first();
    const title = heading.text().trim().replace(/\s+/g, " ");
    if (!/(quarter|fiscal|full.year|annual).*(earnings|financial results|conference call|webcast)|earnings.*(call|webcast)/i.test(title) ||
      /investor conference|shareholder meeting|investor day|capital markets day/i.test(title)) return [];

    const sourceUrl = httpsLink(heading.attr("href") || heading.find("a").first().attr("href") || calendar.url, calendar.url);
    const startsAt = Date.parse(calendar.readStart(row));
    if (!sourceUrl || new URL(sourceUrl).origin !== new URL(calendar.url).origin || !Number.isFinite(startsAt)) return [];

    const links = row.find("a[href]").toArray();
    const replay = links.find((link) => /^(?:watch |listen to |view )?(?:webcast |audio )?replay$/i.test($(link).text().trim()));
    const webcast = links.find((link) => /^(?:click here for |view |listen to |register for )?(?:the )?webcast$/i.test($(link).text().trim()));
    const replayUrl = replay && httpsLink($(replay).attr("href"), calendar.url);
    const webcastUrl = webcast && httpsLink($(webcast).attr("href"), calendar.url);
    if (!webcastUrl && !replayUrl) return [];
    return [{
      symbol: calendar.symbol, company: calendar.company, title, startsAt: new Date(startsAt).toISOString(), sourceUrl,
      ...(webcastUrl && { webcastUrl }),
      ...(replayUrl && { replayUrl, replayPosted: true })
    }];
  });
}

async function fetchCalendarHtml(url) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(3500) });
  if (!response.ok || !response.body) throw new Error("Company calendar unavailable");
  const decoder = new TextDecoder();
  let bytes = 0;
  let html = "";
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > 1024 * 1024) throw new Error("Company calendar exceeds size limit");
    html += decoder.decode(chunk, { stream: true });
  }
  return html + decoder.decode();
}

async function loadCalendar(calendar) {
  const cached = sourceCache.get(calendar.url);
  if (cached?.nextCheck > Date.now()) {
    return Date.now() - cached.fetchedAt < STALE_CACHE_MS ? cached.events : [];
  }
  if (refreshes.has(calendar.url)) return refreshes.get(calendar.url);

  const refresh = fetchCalendarHtml(calendar.url).then((html) => {
    const events = parseCalendar(html, calendar);
    if (events.length === 0 && cached?.events.length) throw new Error("Company event listings unavailable");
    const now = Date.now();
    sourceCache.set(calendar.url, { events, fetchedAt: now, nextCheck: now + PAGE_CACHE_MS });
    return events;
  }).catch(() => {
    const now = Date.now();
    const events = now - (cached?.fetchedAt ?? 0) < STALE_CACHE_MS ? cached.events : [];
    sourceCache.set(calendar.url, { events, fetchedAt: cached?.fetchedAt ?? 0, nextCheck: now + 5 * 60000 });
    return events;
  }).finally(() => refreshes.delete(calendar.url));
  refreshes.set(calendar.url, refresh);
  return refresh;
}

function mergeSchedule(discovered, now) {
  const eventKey = (event) => `${event.symbol}:${marketDate.format(new Date(event.startsAt))}`;
  const events = new Map(verifiedSchedule.map((event) => [eventKey(event), event]));
  for (const event of discovered) {
    const key = eventKey(event);
    events.set(key, { ...events.get(key), ...event });
  }
  return [...events.values()]
    .filter((event) => Date.parse(event.startsAt) >= now - (event.replayPosted ? 180 : 45) * DAY_MS)
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

async function getEarningsWebcasts() {
  const discovered = await Promise.all(calendars.map(loadCalendar));
  return mergeSchedule(discovered.flat(), Date.now());
}

function registerEarningsWebcasts(app) {
  app.get("/api/earnings-webcasts", async (_req, res) => {
    const events = await getEarningsWebcasts();
    res.set("Cache-Control", "public, max-age=60");
    res.json({ events });
  });
}

module.exports = { registerEarningsWebcasts };
