const axios = require("axios");
const { load } = require("cheerio");

const SEC_HEADERS = { "User-Agent": "MrktRally/1.0 mrktrally@gmail.com" };
const DAY = 86400000;
const QUARTERS = { first: 1, second: 2, third: 3, fourth: 4 };
const PERIOD_PATTERN = /\b(?:(?:Q([1-4])|(?:the )?(first|second|third|fourth) quarter)(?:\s+(?:of|for|fiscal|fy))*\s*(20\d{2})|(?:full[- ]year|fiscal year|fy)\s*(20\d{2})|(20\d{2})\s+(?:fiscal )?(?:full[- ]year|fiscal year))\b/gi;
const REV_PATTERN = /^(?:[•●▪*–-]\s*)?(?:(?:we|the company)\s+(?:are raising\s+(?:our\s+)?|is raising\s+(?:its\s+)?|expect(?:s)?\s+|guide(?:s)?\s+)(?:total\s+)?(?:net\s+)?)?(?:total\s+)?(?:net sales|revenue)(?=\s|:)(?:\s+(?:guidance|range))?\s*(?:[:—–]\s*)?(?:(?:is|are|of|expected|to be|to|in the range of|range from|between|approximately|around|about)\s+)*\s*/i;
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
    if (/^(?:financial |business |current |management |cfo )?(?:outlook|guidance)(?:\s+and\s+(?:outlook|guidance)|\s+commentary)?\s*:?$/i.test(line)) {
      inOutlook = true;
      sectionUntil = index + 35;
      period = null;
    }
    if ((inOutlook && index > sectionUntil) || /^(?:webcast|conference call|about |forward-looking statements|safe harbor|cautionary)/i.test(line)) {
      inOutlook = false;
      period = null;
    }
    const scopes = [...line.matchAll(PERIOD_PATTERN)];
    const forwardSentence = /^(?:we expect|the company expects)\b/i.test(line);
    const introducesPeriod = /^(?:for\b|(?:the )?(?:first|second|third|fourth|q[1-4]|full[- ]year|fiscal year|fy|20\d{2})\b)/i.test(line)
      || (scopes.length === 1 && (forwardSentence || (line.length < 180 && /\b(?:outlook|guidance) for\b/i.test(line))));
    if (scopes.length === 1 && introducesPeriod && (line.length < 105 || /\b(?:expect(?:s)?|guidance|outlook)\b/i.test(line)) &&
        (inOutlook || /\b(?:expect(?:s)?|guidance|outlook)\b/i.test(line))) {
      const [, shortQuarter, longQuarter, quarterlyYear, annualYear, yearFirst] = scopes[0];
      const year = Number(quarterlyYear || annualYear || yearFirst);
      period = null;
      if (year >= releaseYear && year <= releaseYear + 1) {
        const quarter = shortQuarter || QUARTERS[longQuarter?.toLowerCase()];
        period = quarter ? `Q${quarter} FY${year}` : `FY${year}`;
        until = index + 8;
      }
    } else if (introducesPeriod && (scopes.length || /\bquarter|full[- ]year/i.test(line))) {
      period = null;
    }
    if (!period || index > until) return;
    const scope = scopes.length === 1 ? scopes[0] : null;
    const futureInline = scope && forwardSentence
      ? line.slice(scope.index + scope[0].length).trim() : "";
    const inline = line.replace(/^.*?(?:expects?\s*:?\s+|outlook:\s+|guidance:\s+)(?=(?:total\s+)?(?:revenue|net sales)\b)/i, "");
    const range = revenueRange(futureInline) || revenueRange(inline);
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

function recentRevenue(rows) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    const year = row.fiscalYear || row.calendarYear;
    if (!/^20\d{2}$/.test(year) || !/^Q[1-4]$/.test(row.period) || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) ||
        !/^[A-Z]{3}$/.test(row.reportedCurrency) || !Number.isFinite(row.revenue) || seen.has(row.date)) return false;
    seen.add(row.date);
    return true;
  }).slice(0, 6).map((row) => ({
    period: `${row.period} FY${row.fiscalYear || row.calendarYear}`,
    date: row.date, currency: row.reportedCurrency, revenue: rounded(row.revenue / 1e9)
  }));
}

function registerGuidanceScorecard(app, { resolveSecCikForTicker, resolveWithin, getFmpFastData, isBlocked }) {
  const cache = new Map();
  const pending = new Map();
  let nextSecRequest = 0;

  const getSec = async (url, options = {}) => {
    if (options.signal?.aborted) throw options.signal.reason;
    const scheduled = Math.max(Date.now(), nextSecRequest);
    nextSecRequest = scheduled + 180;
    if (scheduled > Date.now()) await new Promise((resolve) => setTimeout(resolve, scheduled - Date.now()));
    options.signal?.throwIfAborted();
    const { data } = await axios.get(url, { headers: SEC_HEADERS, timeout: 4000, maxContentLength: 4 * 1024 * 1024, maxRedirects: 0, ...options });
    return data;
  };

  const statement = (symbol, period, limit) => getFmpFastData(`guidance-income:${symbol}:${period}`,
    "https://financialmodelingprep.com/stable/income-statement", {
      params: { symbol, period, limit }, timeout: 5500, ttlMs: 60 * 60 * 1000
    });

  const loadCompany = async (symbol) => {
    const quarters = await statement(symbol, "quarter", 12);
    const actuals = recentRevenue(quarters);
    const companyCik = (Array.isArray(quarters) ? quarters : [])
      .find((row) => /^0*\d{1,10}$/.test(String(row.cik || "")) && Number(row.cik) > 0)?.cik;
    // FMP statement rows already include the CIK for many tickers.
    const cik = companyCik ? String(companyCik).padStart(10, "0") : await resolveWithin(resolveSecCikForTicker(symbol), 4000, null);
    const base = { symbol, cik, periods: [], releases: [], actuals };
    if (!cik) return { ...base, status: "no-filer" };

    const signal = AbortSignal.timeout(10500);
    let submissions;
    try {
      submissions = await getSec(`https://data.sec.gov/submissions/CIK${cik}.json`, { signal });
    } catch {
      return { ...base, status: "source-unavailable" };
    }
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

    if (!filings.length) return { ...base, company, status: "no-releases" };
    const releases = await Promise.all(filings.map(async ({ date, accession, document }) => {
      const folder = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replace(/-/g, "")}/`;
      const filing = folder + document;
      try {
        const $ = load(await getSec(filing, { responseType: "text", signal }));
        const exhibit = $("a[href]").toArray().map((element) => ({
          href: $(element).attr("href"), label: $(element).text().trim()
        })).find(({ href, label }) => (
          /\b99\.?1\b|earnings release|press release|quarter update/i.test(label) ||
          /ex(?:hibit)?[._-]?99[._-]?1|earningsrelease/i.test(href)
        ) && /\.html?$/i.test(href));
        if (!exhibit) return { date, url: filing, guidance: [], scanned: false };
        const url = new URL(exhibit.href, folder);
        if (url.origin !== "https://www.sec.gov" || !url.href.startsWith(folder)) return { date, url: filing, guidance: [], scanned: false };
        const html = await getSec(url.href, { responseType: "text", signal });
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
    const emptyStatus = releases.every(({ scanned }) => scanned) ? "no-guidance"
      : releases.some(({ scanned }) => scanned) ? "partial-sources" : "source-unavailable";
    const resultBase = { ...base, company, releases: sourceLinks };
    if (!forecasts.size) return { ...resultBase, status: emptyStatus };

    const annual = [...forecasts.keys()].some((period) => period.startsWith("FY"))
      ? await statement(symbol, "annual", 4) : [];
    const statements = [quarters, annual].flatMap((rows) => Array.isArray(rows) ? rows : []);
    if (!statements.some((row) => row.reportedCurrency === "USD")) return { ...resultBase, status: "currency-unverified" };

    const periods = [...forecasts].flatMap(([period, revisions]) => {
      const chronological = revisions.sort(([a], [b]) => a.localeCompare(b))
        .filter(([date, low, high], index, items) => !index || (
          date !== items[index - 1][0] && (low !== items[index - 1][1] || high !== items[index - 1][2])
        ));
      const result = matchActuals(period, chronological, statements, sourceLinks);
      return result ? [result] : [];
    }).sort((left, right) => right.forecasts.at(-1)[0].localeCompare(left.forecasts.at(-1)[0]));
    return { ...resultBase, status: periods.length ? "available" : emptyStatus, periods, partial: releases.some(({ scanned }) => !scanned) };
  };

  app.get("/api/guidance-scorecard/:ticker", async (req, res) => {
    const symbol = String(req.params.ticker || "").toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol) || isBlocked(symbol)) {
      return res.status(400).json({ error: "Enter a valid stock ticker." });
    }
    const cached = cache.get(symbol);
    if (cached?.expires > Date.now()) return res.json(cached.data);
    if (!pending.has(symbol)) {
      if (pending.size >= 3) {
        return res.json({ symbol, status: "busy", periods: [], releases: [],
          actuals: recentRevenue(await statement(symbol, "quarter", 12)) });
      }
      const work = loadCompany(symbol).then((data) => {
        cache.delete(symbol);
        const incomplete = data.partial || ["source-unavailable", "partial-sources"].includes(data.status);
        cache.set(symbol, { data, expires: Date.now() + (incomplete ? 60000 : 60 * 60 * 1000) });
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
