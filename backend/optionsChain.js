const axios = require("axios");

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MARKET_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const cache = new Map();
const inFlight = new Map();
const MAX_IN_FLIGHT = 8;

const numeric = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
const timestamp = (value) => typeof value === "string" && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : null;

function normalizeChain(rows, expiration) {
  const contracts = new Map();
  for (const row of rows) {
    const option = row?.option;
    const price = row?.price;
    const stats = row?.stats;
    const strike = numeric(option?.strike);
    const side = option?.type;
    if (!option?.code || option.expiration !== expiration || strike <= 0 || !["call", "put"].includes(side)) continue;
    const asOf = [price?.bid_timestamp, price?.ask_timestamp, price?.last_timestamp]
      .map(timestamp).filter(Boolean).sort().at(-1) ?? null;
    contracts.set(option.code, {
      code: option.code, strike, side,
      bid: numeric(price?.bid), ask: numeric(price?.ask), last: numeric(price?.last),
      volume: numeric(price?.volume), openInterest: numeric(price?.open_interest),
      iv: numeric(stats?.implied_volatility), delta: numeric(stats?.delta), gamma: numeric(stats?.gamma),
      theta: numeric(stats?.theta), vega: numeric(stats?.vega), asOf
    });
  }
  return [...contracts.values()];
}

function readIntrinio(path, params, ttl, apiKey) {
  const key = path + "?" + new URLSearchParams(params);
  const hit = cache.get(key);
  if (hit?.expires > Date.now()) return Promise.resolve(hit.data);
  if (inFlight.has(key)) return inFlight.get(key);
  if (inFlight.size >= MAX_IN_FLIGHT) return Promise.reject(new Error("Options data is busy."));
  const request = axios.get(`https://api-v2.intrinio.com${path}`, {
    params,
    headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}` },
    timeout: 5500,
    maxContentLength: 4 * 1024 * 1024,
    maxRedirects: 0
  }).then(({ data }) => {
    cache.delete(key);
    cache.set(key, { data, expires: Date.now() + ttl });
    if (cache.size > 32) cache.delete(cache.keys().next().value);
    return data;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}

function registerOptionsChain(app, loadUnderlyingQuote) {
  app.get("/api/options-chain/:ticker", async (req, res) => {
    const symbol = req.params.ticker.trim().toUpperCase();
    const requested = req.query.expiration;
    if (!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol) ||
      (requested !== undefined && (typeof requested !== "string" || !ISO_DATE.test(requested)))) {
      return res.status(400).json({ error: "Enter a U.S. stock or ETF ticker and a valid expiration." });
    }
    const apiKey = process.env.INTRINIO_OPTIONS_API_KEY;
    if (!apiKey) {
      return res.status(503).json({ unavailable: true, error: "Market options quotes are unavailable. You can explore the sample chain." });
    }
    const encoded = encodeURIComponent(symbol);
    const now = new Date();
    const today = MARKET_DATE.format(now);
    try {
      const expirationData = await readIntrinio(`/options/expirations/${encoded}/realtime`, {
        after: new Date(Date.parse(today + "T12:00:00Z") - 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
        before: `${now.getUTCFullYear() + 5}-01-01`, source: "delayed", include_related_symbols: false
      }, 15 * 60 * 1000, apiKey);
      const expirations = [...new Set((expirationData.expirations || []).filter((date) =>
        typeof date === "string" && ISO_DATE.test(date) && date >= today
      ))].sort();
      const expiration = requested || expirations[0];
      const metadata = { symbol, expirations, source: "Intrinio", delayMinutes: 15 };
      if (!expiration) return res.json({ ...metadata, expiration: null, contracts: [], underlying: null, asOf: null });
      if (!expirations.includes(expiration)) {
        return res.status(404).json({ error: "This expiration is unavailable. Search the ticker again for current dates." });
      }
      const data = await readIntrinio(`/options/chain/${encoded}/${expiration}/realtime`, {
        source: "delayed", include_related_symbols: false, show_stats: true
      }, 45 * 1000, apiKey);
      const rows = Array.isArray(data.chain) ? data.chain : [];
      const contracts = normalizeChain(rows, expiration);
      const asOf = contracts.map((contract) => contract.asOf).filter(Boolean).sort().at(-1) ?? null;
      const optionSpot = rows.map((row) => numeric(row?.stats?.underlying_price ?? row?.underlying_price))
        .find((price) => price > 0);
      const underlying = optionSpot ? { price: optionSpot, source: "Intrinio", asOf: null }
        : contracts.length ? await loadUnderlyingQuote(symbol) : null;
      return res.json({ ...metadata, expiration, contracts, underlying, asOf });
    } catch (error) {
      if (error.response?.status === 404) {
        return res.status(404).json({ error: "No options chain was found for this ticker or expiration." });
      }
      console.warn("Options chain unavailable:", symbol, error.response?.status || error.code || "upstream error");
      return res.status(503).json({ error: "The options data feed is temporarily unavailable. Try again shortly." });
    }
  });
}

module.exports = { registerOptionsChain };
