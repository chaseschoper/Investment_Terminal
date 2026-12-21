const axios = require("axios");
const { load } = require("cheerio");

const SEC_HEADERS = { "User-Agent": "MrktRally/1.0 mrktrally@gmail.com" };
const DAY = 86400000;
const QUARTERS = { first: 1, second: 2, third: 3, fourth: 4 };
const PERIOD_PATTERN = /\b(?:(?:Q([1-4])|(?:the )?(first|second|third|fourth) quarter)(?:\s+(?:of|for|fiscal|fy))*\s*(20\d{2})|(?:full[- ]year|fiscal year|fy)\s*(20\d{2})|(20\d{2})\s+(?:fiscal )?(?:full[- ]year|fiscal year))\b/gi;
const REV_PATTERN = /^(?:[•●▪*–-]\s*)?(?:(?:we|the company)\s+(?:are raising\s+(?:our\s+)?|is raising\s+(?:its\s+)?|expect(?:s)?\s+|guide(?:s)?\s+)(?:total\s+)?(?:net\s+)?)?(?:total\s+)?(?:net sales|revenue)(?=\s|:)(?:\s+(?:guidance|range))?\s*(?:[:—–]\s*)?(?:(?:is|are|of|expected|to be|to|between|approximately|around|about)\s+)*\s*/i;
const UNIT = "(billion|million|bn|mn|[bm])\\b";
const AMOUNT = "\\$\\s*([\\d,]+(?:\\.\\d+)?)";
const RANGE = new RegExp(`^${AMOUNT}\\s*(?:${UNIT})?\\s*(?:to|and|[-–—])\\s*\\$?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(?:${UNIT})?`, "i");
const CENTER = new RegExp(`^${AMOUNT}\\s*${UNIT}\\s*,?\\s*(?:plus or minus|\\+\\s*[/−-]\\s*-?|±)\\s*\\$?\\s*([\\d.]+)\\s*(%|billion|million|bn|mn|[bm]\\b)`, "i");
const unitsInBillions = (unit) => /^m/i.test(unit) ? .001 : 1;
const numeric = (value) => Number(value.replace(/,/g, ""));
const rounded = (value) => Math.round(value * 1e6) / 1e6;

function revenueRange(line) {
  const prefix = line.match(REV_PATTERN);
  if (!prefix) return null;
  const amount = line.slice(prefix[0].length);
  const range = amount.match(RANGE);
  const center = amount.match(CENTER);
  if (range && (range[2] || range[4])) {
    const lower = numeric(range[1]) * unitsInBillions(range[2] || range[4]);
    const upper = numeric(range[3]) * unitsInBillions(range[4] || range[2]);
    return lower > 0 && upper >= lower ? [rounded(lower), rounded(upper)] : null;
  }
  if (center) {
    const midpoint = numeric(center[1]) * unitsInBillions(center[2]);
    const band = Number(center[3]) * (center[4] === "%" ? midpoint / 100 : unitsInBillions(center[4]));
    if (midpoint > band && band > 0) return [rounded(midpoint - band), rounded(midpoint + band)];
  }
  return null;
}

function extractGuidance(html, releaseDate) {
  const $ = load(html);
  $("script,style,noscript,ix\\:hidden").remove();
  const blocks = $("p, li, div, tr, h1, h2, h3, h4").toArray()
    .filter((node) => node.name === "tr" || (!$(node).parents("tr").length && !$(node).find("p,li,div,tr,h1,h2,h3,h4").length))
    .map((node) => (node.name === "tr" ? $(node).children("td,th").toArray().map((cell) => $(cell).text()).join(" ") : $(node).text())
      .replace(/\s+/g, " ").trim())
    .filter(Boolean);

  let inOutlook = false;
  let period = null;
  let until = 0;
  let sectionUntil = 0;
  const found = new Map();
  const ambiguous = new Set();
  const releaseYear = Number(releaseDate.slice(0, 4));
  blocks.forEach((line, index) => {
    if (/^(?:financial |business |current |management )?(?:outlook|guidance)(?:\s+and\s+(?:outlook|guidance))?\s*:?$/i.test(line)) {
      inOutlook = true;
      sectionUntil = index + 35;
      period = null;
    }
    if (index > sectionUntil || /^(?:webcast|conference call|about |forward-looking statements|safe harbor|cautionary)/i.test(line)) {
      inOutlook = false;
      period = null;
    }
    const scopes = [...line.matchAll(PERIOD_PATTERN)];
    const introducesPeriod = /^(?:for\b|(?:the )?(?:first|second|third|fourth|q[1-4]|full[- ]year|fiscal year|fy|20\d{2})\b)/i.test(line)
      && (line.length < 105 || /\bexpect(?:s)?\b|guidance|outlook/i.test(line));
    if (scopes.length === 1 && introducesPeriod && (inOutlook || /\b(?:expect(?:s)?|guidance|outlook)\b/i.test(line))) {
      const [, shortQuarter, longQuarter, quarterlyYear, annualYear, yearFirst] = scopes[0];
      const year = Number(quarterlyYear || annualYear || yearFirst);
      if (year >= releaseYear && year <= releaseYear + 1) {
        const quarter = shortQuarter || QUARTERS[longQuarter?.toLowerCase()];
        period = quarter ? `Q${quarter} FY${year}` : `FY${year}`;
        until = index + 8;
      }
    } else if (introducesPeriod && (scopes.length || /\bquarter|full[- ]year/i.test(line))) {
      period = null;
    }
    if (!period || index > until) return;
    const inline = line.replace(/^.*?(?:expects?\s*:?\s+|outlook:\s+|guidance:\s+)(?=(?:total\s+)?(?:revenue|net sales)\b)/i, "");
    const range = revenueRange(inline);
    if (!range) return;
    const prior = found.get(period);
    if (prior && (prior[0] !== range[0] || prior[1] !== range[1])) ambiguous.add(period);
    found.set(period, range);
  });
  return [...found].filter(([key]) => !ambiguous.has(key));
}

function matchActuals(period, forecasts, statements, reports) {
  const match = period.match(/^(?:(Q[1-4]) )?FY(\d{4})$/);
  const [, quarter = "FY", year] = match;
  const row = statements.find((item) => String(item.fiscalYear || item.calendarYear) === year &&
    item.period === quarter && item.reportedCurrency === "USD" && typeof item.revenue === "number" && item.revenue > 0);
  const filingDate = String(row?.filingDate || row?.fillingDate || "").slice(0, 10);
  if (!row?.date || !/^\d{4}-\d{2}-\d{2}$/.test(filingDate)) return { period, forecasts };
  const beforePeriodEnd = forecasts.filter(([date]) => date <= row.date);
  if (!beforePeriodEnd.length) return null;
  const report = reports.find(({ date }) => date >= row.date && date <= filingDate &&
    Date.parse(filingDate) - Date.parse(date) <= 21 * DAY);
  return { period, forecasts: beforePeriodEnd, actual: [report?.date || filingDate, rounded(row.revenue / 1e9), report?.url || null] };
}

function registerGuidanceScorecard(app, { resolveSecCikForTicker, getFmpFastData, isBlocked }) {
  const cache = new Map();
  const pending = new Map();
  let nextSecRequest = 0;

  const getSec = async (url, options = {}) => {
    const scheduled = Math.max(Date.now(), nextSecRequest);
    nextSecRequest = scheduled + 180;
    if (scheduled > Date.now()) await new Promise((resolve) => setTimeout(resolve, scheduled - Date.now()));
    const { data } = await axios.get(url, { headers: SEC_HEADERS, timeout: 4000, maxContentLength: 4 * 1024 * 1024, maxRedirects: 0, ...options });
    return data;
  };

  const loadCompany = async (symbol) => {
    const cik = await resolveSecCikForTicker(symbol);
    if (!cik) return { symbol, status: "no-filer", periods: [], releases: [] };
    const submissions = await getSec(`https://data.sec.gov/submissions/CIK${cik}.json`);
    const company = submissions.name || symbol;
    const recent = submissions.filings?.recent || {};
    const filings = (recent.form || []).map((form, index) => ({
      form, items: recent.items?.[index], date: recent.filingDate?.[index],
      description: recent.primaryDocDescription?.[index],
      accession: recent.accessionNumber?.[index], document: recent.primaryDocument?.[index]
    })).filter(({ form, items, description, date, accession, document }) =>
      ((form === "8-K" && /\b2\.02\b/.test(items)) || (form === "6-K" && /financial results|earnings release/i.test(description))) &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) && /^\d{10}-\d{2}-\d{6}$/.test(accession) && /^[\w.-]+\.html?$/i.test(document))
      .slice(0, 7);

    const statement = (period, limit) => getFmpFastData(`guidance-income:${symbol}:${period}`,
      "https://financialmodelingprep.com/stable/income-statement", {
        params: { symbol, period, limit }, timeout: 5500, ttlMs: 60 * 60 * 1000
      });
    if (!filings.length) return { symbol, company, status: "no-releases", periods: [], releases: [], cik };
    const releases = await Promise.all(filings.map(async ({ date, accession, document }) => {
      const folder = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}/`;
      const filing = folder + document;
      try {
        const $ = load(await getSec(filing, { responseType: "text" }));
        const exhibit = $("a[href]").toArray().map((element) => ({
          href: $(element).attr("href"), label: $(element).text().trim()
        })).find(({ href, label }) => (
          /\b99\.?1\b|earnings release|press release|quarter update/i.test(label) ||
          /ex(?:hibit)?[._-]?99[._-]?1|earningsrelease/i.test(href)
        ) && /\.html?$/i.test(href));
        if (!exhibit) return { date, url: filing, guidance: [], scanned: false };
        const url = new URL(exhibit.href, folder);
        if (url.origin !== "https://www.sec.gov" || !url.href.startsWith(folder)) return { date, url: filing, guidance: [], scanned: false };
        const html = await getSec(url.href, { responseType: "text" });
        return { date, url: url.href, guidance: extractGuidance(html, date), scanned: true };
      } catch {
        return { date, url: filing, guidance: [], scanned: false };
      }
    }));

    const forecasts = new Map();
    for (const release of releases) for (const [period, [low, high]] of release.guidance) {
      if (!forecasts.has(period)) forecasts.set(period, []);
      forecasts.get(period).push([release.date, low, high, release.url]);
    }
    const sourceLinks = releases.map(({ date, url }) => ({ date, url }));
    const emptyStatus = releases.some(({ scanned }) => scanned) ? "no-guidance" : "source-unavailable";
    const base = { symbol, company, cik, releases: sourceLinks };
    if (!forecasts.size) return { ...base, status: emptyStatus, periods: [] };

    const [quarters, annual] = await Promise.all([
      statement("quarter", 12),
      [...forecasts.keys()].some((period) => period.startsWith("FY")) ? statement("annual", 4) : []
    ]);
    const statements = [quarters, annual].flatMap((rows) => Array.isArray(rows) ? rows : []);
    if (!statements.some((row) => row.reportedCurrency === "USD")) return { ...base, status: "currency-unverified", periods: [] };

    const periods = [...forecasts].flatMap(([period, revisions]) => {
      const chronological = revisions.sort(([a], [b]) => a.localeCompare(b))
        .filter(([date, low, high], index, items) => !index || (
          date !== items[index - 1][0] && (low !== items[index - 1][1] || high !== items[index - 1][2])
        ));
      const result = matchActuals(period, chronological, statements, sourceLinks);
      return result ? [result] : [];
    }).sort((left, right) => right.forecasts.at(-1)[0].localeCompare(left.forecasts.at(-1)[0]));
    return { ...base, status: periods.length ? "available" : "no-guidance", periods };
  };

  app.get("/api/guidance-scorecard/:ticker", async (req, res) => {
    const symbol = String(req.params.ticker || "").toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol) || isBlocked(symbol)) {
      return res.status(400).json({ error: "Enter a valid stock ticker." });
    }
    const cached = cache.get(symbol);
    if (cached?.expires > Date.now()) return res.json(cached.data);
    if (!pending.has(symbol)) {
      if (pending.size >= 3) return res.status(503).json({ error: "Guidance lookups are busy. Try again in a moment." });
      const work = loadCompany(symbol).then((data) => {
        cache.delete(symbol);
        cache.set(symbol, { data, expires: Date.now() + (data.status === "source-unavailable" ? 60000 : 60 * 60 * 1000) });
        if (cache.size > 250) cache.delete(cache.keys().next().value);
        return data;
      }).finally(() => pending.delete(symbol));
      pending.set(symbol, work);
    }
    try {
      return res.json(await pending.get(symbol));
    } catch {
      return res.status(503).json({ error: "Official filings are temporarily unavailable. Try again shortly." });
    }
  });
}

module.exports = { registerGuidanceScorecard, extractGuidance };
