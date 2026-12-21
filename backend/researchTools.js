const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;
const { catalog, metricsById, legacyMetricIds, evaluateThesisMetrics } = require("./thesisMetrics");
const number = (value) => value === null || value === undefined || value === "" || !Number.isFinite(Number(value))
  ? null : Number(value);
const dateOnly = (value) => typeof value === "string" ? value.slice(0, 10) : "";
const formatDate = (date) => date.toISOString().slice(0, 10);
const change = (before, after) => (after / before - 1) * 100;

function normalizeQuarters(rows) {
  const quarters = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const date = dateOnly(row.date);
    const filed = dateOnly(row.filingDate || row.fillingDate || row.acceptedDate);
    if (!ISO_DATE.test(date) || !ISO_DATE.test(filed) || filed < date || !/^Q[1-4]$/.test(row.period)) continue;
    if (quarters.has(date) && quarters.get(date).filed <= filed) continue;
    quarters.set(date, { date, filed, currency: row.reportedCurrency, eps: number(row.epsDiluted), row });
  }
  return [...quarters.values()].sort((left, right) => right.date.localeCompare(left.date));
}

function trailingEps(quarters, asOf) {
  // Exclude filings dated the same day as the close because they can arrive after it.
  const trailing = quarters.filter(({ filed }) => filed < asOf).slice(0, 4);
  if (trailing.length !== 4 || trailing.some(({ eps, currency }) => eps === null || currency !== "USD")) return null;
  const day = 86400000;
  if (Date.parse(asOf) - Date.parse(trailing[0].date) > 200 * day) return null;
  for (let index = 1; index < trailing.length; index++) {
    const gap = (Date.parse(trailing[index - 1].date) - Date.parse(trailing[index].date)) / day;
    if (gap < 70 || gap > 115) return null;
  }
  return trailing.reduce((sum, quarter) => sum + quarter.eps, 0);
}

function calculateBreakdown(closes, quarters, start, end) {
  const startPrice = closes.get(start);
  const endPrice = closes.get(end);
  const priceReturn = change(startPrice, endPrice);
  const startEps = trailingEps(quarters, start);
  const endEps = trailingEps(quarters, end);
  const result = { startPrice, endPrice, priceReturn, startEps, endEps };
  if (startEps === null || endEps === null || startEps <= 0 || endEps <= 0) return result;
  const startPe = startPrice / startEps;
  const endPe = endPrice / endEps;
  const epsGrowth = change(startEps, endEps);
  // Log changes add without assuming earnings move before valuation or vice versa.
  const logPriceReturn = Math.log(endPrice / startPrice);
  const scale = logPriceReturn === 0 ? 100 : priceReturn / logPriceReturn;
  const epsContribution = Math.log(endEps / startEps) * scale;
  return {
    ...result, startPe, endPe, epsGrowth, epsContribution,
    multipleChange: change(startPe, endPe),
    multipleContribution: priceReturn - epsContribution
  };
}

function cleanRule(input, isBlocked) {
  const { metric, direction, threshold } = input || {};
  const symbol = typeof input?.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!SYMBOL.test(symbol) || isBlocked(symbol) || !metricsById.has(metric) ||
      !["atLeast", "atMost"].includes(direction) || !Number.isFinite(threshold) || Math.abs(threshold) > 1000000) return null;
  return { symbol, metric, direction, threshold, note: typeof input.note === "string" ? input.note.trim().slice(0, 240) : "" };
}

function registerResearchTools(app, { authMiddleware, User, isBlocked, getFmpFastData }) {
  const stable = "https://financialmodelingprep.com/stable";
  const validSymbol = (symbol) => SYMBOL.test(symbol) && !isBlocked(symbol);
  const fetchQuarters = async (symbol, limit) => normalizeQuarters(await getFmpFastData(
    `research-income:${symbol}:${limit}`, `${stable}/income-statement`,
    { params: { symbol, period: "quarter", limit }, timeout: 6500, ttlMs: 60 * 60 * 1000 }
  ));
  const marketZone = "America/New_York";
  const marketDate = (now = new Date()) => now.toLocaleDateString("en-CA", { timeZone: marketZone });

  app.get("/api/return-breakdown", async (req, res) => {
    const symbols = [...new Set(String(req.query.symbols || "").toUpperCase().split(",").filter(Boolean))];
    const years = Number(req.query.years);
    const now = new Date();
    const today = marketDate(now);
    const marketTime = now.toLocaleTimeString("en-GB", { timeZone: marketZone, hour: "2-digit", minute: "2-digit" });
    const lastCompleteDay = marketTime >= "16:30" ? today : formatDate(new Date(Date.parse(today) - 86400000));
    const to = req.query.end || lastCompleteDay;
    const endDate = typeof to === "string" && ISO_DATE.test(to) ? new Date(`${to}T00:00:00Z`) : null;
    if (!symbols.length || symbols.length > 2 || !symbols.every(validSymbol) || ![1, 3, 5].includes(years) ||
        !endDate || !Number.isFinite(endDate.getTime()) || formatDate(endDate) !== to || to > lastCompleteDay) {
      return res.status(400).json({ error: "Choose one or two stock symbols and a valid comparison period." });
    }
    const cutoff = new Date(endDate);
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
    const from = formatDate(cutoff);
    const oldestEnd = new Date(`${today}T00:00:00Z`);
    oldestEnd.setUTCFullYear(oldestEnd.getUTCFullYear() - 5);
    if (to < formatDate(oldestEnd)) {
      return res.status(400).json({ error: "This shared period is outside the supported price history." });
    }

    const histories = await Promise.all(symbols.map(async (symbol) => {
      // Keep work bounded to two symbols. Price and statement requests share the existing FMP cache.
      const [prices, quarters] = await Promise.all([
        getFmpFastData(`return-closes:${symbol}:${from}:${to}`, `${stable}/historical-price-eod/full`, {
          params: { symbol, from, to }, timeout: 6500, ttlMs: 30 * 60 * 1000
        }),
        fetchQuarters(symbol, 36)
      ]);
      const closes = new Map((Array.isArray(prices) ? prices : [])
        .filter(({ date, close }) => ISO_DATE.test(date) && date >= from && date <= to && number(close) > 0)
        .map(({ date, close }) => [date, Number(close)]));
      return { symbol, closes, quarters };
    }));

    const closeToCutoff = (date) => Date.parse(date) - cutoff.getTime() <= 10 * 86400000;
    const eligible = histories.filter(({ closes }) => closes.size >= 2 && [...closes.keys()].some(closeToCutoff));
    const dates = eligible.length
      ? [...eligible[0].closes.keys()].filter((date) => eligible.every(({ closes }) => closes.has(date))).sort()
      : [];
    if (dates.length < 2 || !closeToCutoff(dates[0]) || Date.parse(to) - Date.parse(dates.at(-1)) > 10 * 86400000) {
      return res.json({ rows: [], unavailable: symbols });
    }
    const start = dates[0];
    const end = dates.at(-1);
    return res.json({
      start, end, windowEnd: to,
      rows: eligible.map(({ symbol, closes, quarters }) => ({ symbol, ...calculateBreakdown(closes, quarters, start, end) })),
      unavailable: symbols.filter((symbol) => !eligible.some((entry) => entry.symbol === symbol))
    });
  });

  const router = require("express").Router();
  router.use(authMiddleware, (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: "Sign in to view your saved rules." });
    return next();
  });
  router.get("/", (req, res) => res.json({ rules: req.user.thesisRules || [] }));
  router.post("/", async (req, res) => {
    const rule = cleanRule(req.body, isBlocked);
    if (!rule) return res.status(400).json({ error: "Enter a valid stock symbol and threshold." });
    const user = await User.findOneAndUpdate(
      { _id: req.user._id, "thesisRules.99": { $exists: false } },
      { $push: { thesisRules: rule } }, { returnDocument: "after", runValidators: true }
    ).select("thesisRules");
    if (!user) return res.status(409).json({ error: "Remove a saved rule before adding another. Each account can save 100 rules." });
    return res.status(201).json({ rule: user.thesisRules.at(-1) });
  });
  const thesisSources = {
    cash: ["cash-flow-statement", { period: "quarter", limit: 8 }, 60 * 60 * 1000],
    balance: ["balance-sheet-statement", { period: "quarter", limit: 8 }, 60 * 60 * 1000],
    ratios: ["ratios-ttm", {}, 15 * 60 * 1000],
    key: ["key-metrics-ttm", {}, 15 * 60 * 1000],
    quote: ["quote", {}, 60 * 1000],
    profile: ["profile", {}, 24 * 60 * 60 * 1000]
  };
  const thesisSource = async (symbol, source) => {
    if (source === "income") return fetchQuarters(symbol, 8);
    const [path, params, ttlMs] = thesisSources[source];
    const rows = await getFmpFastData(`thesis:${source}:${symbol}`, `${stable}/${path}`,
      { params: { symbol, ...params }, timeout: 6500, ttlMs });
    return ["balance", "cash"].includes(source) ? normalizeQuarters(rows) : rows?.[0];
  };
  const getThesisQuarter = async (req, res) => {
    const symbol = req.params.symbol.toUpperCase();
    if (!validSymbol(symbol)) return res.status(400).json({ error: "Enter a valid stock symbol." });
    const ids = typeof req.query.metrics === "string"
      ? [...new Set(req.query.metrics.split(","))].filter((id) => metricsById.has(id))
      : legacyMetricIds;
    if (!ids.length) return res.status(400).json({ error: "Choose a supported thesis metric." });
    const sources = new Set(ids.map((id) => metricsById.get(id).source));
    if (sources.has("balance") || sources.has("cash")) sources.add("income");
    if (ids.includes("price") || ids.includes("marketCap")) sources.add("profile");
    const useVolume = sources.delete("volume");
    if (useVolume) sources.add("quote");
    const data = Object.fromEntries(await Promise.all([...sources].map(async (source) => [
      source, await thesisSource(symbol, source)
    ])));
    if (useVolume && data.quote?.timestamp > 0) {
      const quoteDate = marketDate(new Date(data.quote.timestamp * 1000));
      const from = formatDate(new Date(Date.parse(quoteDate) - 60 * 86400000));
      const to = formatDate(new Date(Date.parse(quoteDate) - 86400000));
      const history = await getFmpFastData(`thesis:volume:${symbol}:${to}`, `${stable}/historical-price-eod/full`,
        { params: { symbol, from, to }, timeout: 6500, ttlMs: 6 * 60 * 60 * 1000 });
      data.volume = Array.isArray(history) ? history.filter((row) => row.date <= to)
        .sort((left, right) => right.date.localeCompare(left.date)) : [];
    }
    return res.json({ quarter: evaluateThesisMetrics(ids, data, marketDate()) });
  };
  app.get("/api/thesis-metric-options", (_req, res) => res.json({
    metrics: catalog.map(({ id, label, unit, group }) => ({ id, label, unit, group }))
  }));
  app.get("/api/thesis-metrics/:symbol", getThesisQuarter);
  router.get("/quarter/:symbol", getThesisQuarter);
  router.patch("/:id", async (req, res) => {
    const rule = cleanRule(req.body, isBlocked);
    const { id } = req.params;
    if (!/^[a-f0-9]{24}$/i.test(id) || !rule) return res.status(400).json({ error: "Enter a valid stock symbol and threshold." });
    const user = await User.findOneAndUpdate(
      { _id: req.user._id, "thesisRules._id": id },
      { $set: Object.fromEntries(Object.entries(rule).map(([key, value]) => [`thesisRules.$.${key}`, value])) },
      { returnDocument: "after", runValidators: true }
    ).select("thesisRules");
    if (!user) return res.status(404).json({ error: "This rule is no longer available." });
    return res.json({ rule: user.thesisRules.id(id) });
  });
  router.delete("/:id", async (req, res) => {
    const { id } = req.params;
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ error: "Invalid rule." });
    await User.updateOne({ _id: req.user._id }, { $pull: { thesisRules: { _id: id } } });
    return res.sendStatus(204);
  });
  app.use("/api/thesis-rules", router);
}

module.exports = { registerResearchTools, normalizeQuarters, calculateBreakdown };
