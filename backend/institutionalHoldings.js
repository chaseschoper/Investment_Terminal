const axios = require("axios");
const cheerio = require("cheerio");
const { Parser } = require("htmlparser2");

const HOUR = 60 * 60 * 1000;
const QUARTER = /^\d{4}-(03-31|06-30|09-30|12-31)$/;
const CIK = /^\d{1,10}$/;
const ACCESSION = /^\d{10}-\d{2}-\d{6}$/;
const cache = new Map();
const inFlight = new Map();
const MAX_CACHED_ROWS = 40000;
let cachedRows = 0;
let nextRequest = 0;
let outstanding = 0;

async function secGet(url, options = {}) {
  if (outstanding >= 24) throw new Error("EDGAR queue is full.");
  outstanding += 1;
  const now = Date.now();
  const start = Math.max(now, nextRequest);
  nextRequest = start + 250;
  try {
    if (start > now) await new Promise((resolve) => setTimeout(resolve, start - now));
    const { data } = await axios.get(url, {
      headers: { "User-Agent": "MrktRally/1.0 mrktrally@gmail.com" },
      timeout: 8000,
      maxContentLength: 24 * 1024 * 1024,
      maxRedirects: 0,
      ...options
    });
    return data;
  } finally {
    outstanding -= 1;
  }
}

async function cached(key, ttl, load) {
  const hit = cache.get(key);
  if (hit?.expires > Date.now()) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.value;
  }
  if (inFlight.has(key)) return inFlight.get(key);
  const task = Promise.resolve().then(load).then((value) => {
    cachedRows -= cache.get(key)?.rows ?? 0;
    cache.delete(key);
    const rows = value.rows?.length ?? 0;
    if (rows <= MAX_CACHED_ROWS) {
      cache.set(key, { value, rows, expires: Date.now() + ttl });
      cachedRows += rows;
    }
    while (cache.size > 80 || cachedRows > MAX_CACHED_ROWS) {
      const oldest = cache.keys().next().value;
      cachedRows -= cache.get(oldest).rows;
      cache.delete(oldest);
    }
    return value;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

function filingsFrom(data) {
  return (data?.form || []).flatMap((form, index) => {
    const accession = data.accessionNumber?.[index];
    const quarter = data.reportDate?.[index];
    if (!/^13F-(HR|NT)(\/A)?$/.test(form) || !ACCESSION.test(accession || "") || !QUARTER.test(quarter || "")) return [];
    const filed = data.filingDate[index];
    return [{ form, accession, quarter, filed, accepted: data.acceptanceDateTime?.[index] || filed }];
  });
}

async function loadManager(cik) {
  return cached(`manager:${cik}`, HOUR, async () => {
    const data = await secGet(`https://data.sec.gov/submissions/CIK${cik}.json`);
    const filings = filingsFrom(data.filings?.recent);
    for (const archive of (data.filings?.files || []).slice(0, 2)) {
      if (new Set(filings.filter(({ form }) => form === "13F-HR").map(({ quarter }) => quarter)).size >= 9) break;
      if (!/^CIK\d{10}-submissions-\d+\.json$/.test(archive.name)) continue;
      filings.push(...filingsFrom(await secGet(`https://data.sec.gov/submissions/${archive.name}`)));
    }
    return { name: data.name, filings: [...new Map(filings.map((file) => [file.accession, file])).values()] };
  });
}

async function findManagers(query) {
  if (CIK.test(query)) {
    const cik = query.padStart(10, "0");
    const data = await loadManager(cik);
    return [{ cik, name: data.name }];
  }
  return cached(`search:${query.toLowerCase()}`, HOUR, async () => {
    const html = await secGet("https://www.sec.gov/cgi-bin/browse-edgar", {
      params: { company: query, owner: "include", action: "getcompany", count: 30 }
    });
    const $ = cheerio.load(html);
    const matches = $("table.tableFile2").first().find("tr").toArray().flatMap((row) => {
      const [id, company] = $(row).children("td").toArray();
      const cik = $(id).text().trim();
      const name = $(company).html()?.split(/<br\s*\/?>/i)[0];
      if (!CIK.test(cik) || !name) return [];
      return [{ cik: cik.padStart(10, "0"), name: cheerio.load(name).text().trim() }];
    });
    const company = $(".companyName").first();
    const cik = company.find("a").first().text().trim().match(/\b\d{10}\b/)?.[0];
    const name = company.contents().first().text().trim();
    if (cik && name) matches.push({ cik, name });
    return [...new Map(matches.map((item) => [item.cik, item])).values()].slice(0, 25);
  });
}

function archiveUrl(cik, accession) {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accession.replaceAll("-", "")}/${accession}`;
}

const holdingsFields = new Set(["cusip", "sshPrnamt", "value", "sshPrnamtType", "putCall", "nameOfIssuer", "titleOfClass"]);
const localName = (name) => name.slice(name.lastIndexOf(":") + 1);

async function parseHoldingsTable(xml, multiplier, rows) {
  let entry = null;
  let field = null;
  const parser = new Parser({
    onopentag(name) {
      const tag = localName(name);
      if (tag === "infoTable") entry = Object.create(null);
      if (entry && holdingsFields.has(tag)) {
        field = tag;
        entry[tag] = "";
      }
    },
    ontext(text) {
      if (field) entry[field] += text;
    },
    onclosetag(name) {
      const tag = localName(name);
      if (tag === field) field = null;
      if (tag !== "infoTable" || !entry) return;
      const cusip = entry.cusip?.replace(/\s+/g, "").toUpperCase();
      const quantity = entry.sshPrnamt?.trim();
      const marketValue = entry.value?.trim();
      const amountType = entry.sshPrnamtType?.trim().toUpperCase();
      const option = entry.putCall?.trim().toUpperCase() || "";
      if (!cusip || !/^\d+$/.test(quantity || "") || !/^\d+$/.test(marketValue || "") || !["SH", "PRN"].includes(amountType)) {
        throw new Error("EDGAR holdings row could not be read.");
      }
      rows.push({
        key: `${cusip}:${amountType}:${option}`, cusip, issuer: entry.nameOfIssuer?.trim() || "",
        securityClass: entry.titleOfClass?.trim() || "", amountType, option, quantity: Number(quantity),
        value: Number(marketValue) * multiplier
      });
      entry = null;
      field = null;
    }
  }, { xmlMode: true });
  const chunkSize = 128 * 1024;
  for (let offset = 0; offset < xml.length; offset += chunkSize) {
    parser.write(xml.slice(offset, offset + chunkSize));
    // Let the shared server handle other requests between chunks of large filings.
    if (offset + chunkSize < xml.length) await new Promise((resolve) => setImmediate(resolve));
  }
  parser.end();
}

async function parseFiling(text, filing) {
  let cover;
  const rows = [];
  let hasTable = false;
  for (const [document] of text.matchAll(/<DOCUMENT>[\s\S]*?<\/DOCUMENT>/gi)) {
    const type = document.match(/<TYPE>([^\r\n<]+)/i)?.[1]?.trim().toUpperCase();
    const xml = document.match(/<XML>([\s\S]*?)<\/XML>/i)?.[1];
    if (!xml) continue;
    if (type === filing.form) {
      cover = cheerio.load(xml, { xml: true });
    } else if (type === "INFORMATION TABLE") {
      hasTable = true;
      const multiplier = filing.filed < "2023-01-03" ? 1000 : 1;
      await parseHoldingsTable(xml, multiplier, rows);
    }
  }
  if (!cover) throw new Error("EDGAR filing cover could not be read.");
  const field = (name) => cover("*").filter((_, node) => node.name.split(":").at(-1) === name).first().text().trim();
  const entryCount = field("tableEntryTotal");
  if ((!hasTable && entryCount !== "0") || (entryCount && Number(entryCount) !== rows.length)) {
    throw new Error("EDGAR filing holdings table is incomplete.");
  }
  const amendment = field("amendmentType").toUpperCase();
  if (filing.form.endsWith("/A") && !["RESTATEMENT", "NEW HOLDINGS"].includes(amendment)) {
    throw new Error("EDGAR amendment type could not be read.");
  }
  return { rows, amendment, reportType: field("reportType"), confidential: field("isConfidentialOmitted") === "true" };
}

function publicFiling(cik, filing) {
  return { form: filing.form, quarter: filing.quarter, filed: filing.filed, url: `${archiveUrl(cik, filing.accession)}-index.htm` };
}

async function loadQuarter(cik, filings) {
  const sorted = [...filings].sort((a, b) => a.accepted.localeCompare(b.accepted));
  const reports = await Promise.all(sorted.map((filing) =>
    cached(`filing:${cik}:${filing.accession}`, 24 * HOUR, async () =>
      parseFiling(await secGet(`${archiveUrl(cik, filing.accession)}.txt`, { responseType: "text" }), filing)
    )
  ));
  const holdings = new Map();
  let reportType = "";
  let confidential = false;
  let hasBase = false;
  const sources = [];
  for (const [index, report] of reports.entries()) {
    if (!report.amendment || report.amendment === "RESTATEMENT") {
      holdings.clear();
      sources.length = 0;
      reportType = report.reportType;
      confidential = report.confidential;
      hasBase = true;
    }
    sources.push(publicFiling(cik, sorted[index]));
    for (const row of report.rows) {
      const earlier = holdings.get(row.key);
      if (!earlier) holdings.set(row.key, { ...row });
      else {
        earlier.quantity += row.quantity;
        earlier.value += row.value;
      }
    }
  }
  if (!hasBase) throw new Error("EDGAR original report is unavailable for this amendment.");
  const total = [...holdings.values()].reduce((sum, row) => sum + row.value, 0);
  return { holdings, total, sources, reportType, confidential };
}

function previousQuarter(quarter) {
  const date = new Date(`${quarter}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 2, 0);
  return date.toISOString().slice(0, 10);
}

function compareHoldings(current, prior) {
  const details = [...current.holdings.values()].map((row) => {
    const before = prior?.holdings.get(row.key);
    const delta = prior ? row.quantity - (before?.quantity ?? 0) : null;
    const change = !prior ? null : !before ? "New" : delta > 0 ? "Increased" : delta < 0 ? "Reduced" : "Unchanged";
    return { ...row, delta, change, priorQuantity: before?.quantity ?? (prior ? 0 : null) };
  });
  if (prior) {
    for (const [key, row] of prior.holdings) {
      if (!current.holdings.has(key)) details.push({
        ...row, value: 0, quantity: 0, priorQuantity: row.quantity, delta: -row.quantity, change: "Exited"
      });
    }
  }
  return details.sort((a, b) => b.value - a.value || a.issuer.localeCompare(b.issuer));
}

async function managerHoldings(cik, requestedQuarter) {
  const { name, filings } = await loadManager(cik);
  const groups = new Map();
  for (const filing of filings.filter(({ form }) => form.startsWith("13F-HR"))) {
    if (!groups.has(filing.quarter)) groups.set(filing.quarter, []);
    groups.get(filing.quarter).push(filing);
  }
  const quarters = [...groups.keys()].sort().reverse().slice(0, 12);
  const quarter = requestedQuarter || quarters[0];
  const notice = filings.filter(({ form }) => form.startsWith("13F-NT"))
    .sort((a, b) => b.quarter.localeCompare(a.quarter) || b.accepted.localeCompare(a.accepted))[0];
  const manager = { name, cik, quarters, notice: notice ? publicFiling(cik, notice) : null };
  if (!quarter) return manager;
  if (!quarters.includes(quarter)) return null;
  const priorQuarter = previousQuarter(quarter);
  const [current, prior] = await Promise.all([
    loadQuarter(cik, groups.get(quarter)),
    groups.has(priorQuarter) ? loadQuarter(cik, groups.get(priorQuarter)).catch(() => null) : null
  ]);
  return {
    ...manager, quarter, priorQuarter, compared: Boolean(prior),
    priorUnavailable: groups.has(priorQuarter) && !prior,
    total: current.total, positions: current.holdings.size, holdings: compareHoldings(current, prior),
    sources: current.sources, priorSources: prior?.sources || [],
    confidential: current.confidential || Boolean(prior?.confidential),
    combination: [current.reportType, prior?.reportType].some((type) => type?.includes("COMBINATION"))
  };
}

function registerInstitutionalHoldings(app) {
  app.get("/api/institutional-holdings/search", async (req, res) => {
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!query || query.length > 100 || (query.length < 2 && !CIK.test(query))) {
      return res.status(400).json({ error: "Enter a manager name or SEC CIK." });
    }
    try {
      return res.json({ managers: await findManagers(query) });
    } catch (error) {
      if (error.response?.status === 404) return res.json({ managers: [] });
      return res.status(503).json({ error: "SEC filer search is temporarily unavailable. Try again shortly." });
    }
  });

  app.get("/api/institutional-holdings/:cik", async (req, res) => {
    const { cik } = req.params;
    const { quarter } = req.query;
    if (!CIK.test(cik) || (quarter !== undefined && (typeof quarter !== "string" || !QUARTER.test(quarter)))) {
      return res.status(400).json({ error: "Enter a valid SEC CIK and quarter-end date." });
    }
    try {
      const data = await managerHoldings(cik.padStart(10, "0"), quarter);
      if (!data) return res.status(404).json({ error: "This filer has no available holdings report for that quarter." });
      if (data.quarter && !data.priorUnavailable) res.set("Cache-Control", "private, max-age=120");
      return res.json(data);
    } catch (error) {
      if (error.response?.status === 404 && error.config?.url?.startsWith("https://data.sec.gov/submissions/CIK") &&
        error.config.url.endsWith(`CIK${cik.padStart(10, "0")}.json`)) {
        return res.status(404).json({ error: "No EDGAR filer was found for this CIK." });
      }
      console.warn("SEC institutional holdings unavailable:", cik, error.response?.status || error.message);
      return res.status(503).json({ error: "This SEC holdings report is temporarily unavailable. Try again shortly." });
    }
  });
}

module.exports = { registerInstitutionalHoldings };
