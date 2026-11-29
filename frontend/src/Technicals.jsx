import { useEffect, useMemo, useState } from "react";
import {
  Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis
} from "recharts";
import "./PerformanceLab.css";
import "./Technicals.css";

const MA = [
  { key: "sma20", label: "SMA 20", color: "#67e8f9" },
  { key: "sma50", label: "SMA 50", color: "#f5bf70" },
  { key: "sma200", label: "SMA 200", color: "#bd9cff" },
  { key: "ema20", label: "EMA 20", color: "#fb97a9" }
];
const DAILY_RANGES = [["1M", 22], ["3M", 66], ["6M", 132], ["1Y", 252]];
const SESSION_RANGES = [["1 session", 1], ["5 sessions", 5]];
const UP = "#36d6a5";
const DOWN = "#f07f94";
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const usd = (value) => Number.isFinite(value) ? "$" + number.format(value) : "—";
const decimal = (value) => Number.isFinite(value) ? number.format(value) : "—";
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function exponentialAverage(values, period) {
  const weight = 2 / (period + 1);
  let previous = null;
  let seed = [];
  return values.map((value) => {
    if (!Number.isFinite(value)) return null;
    if (previous === null) {
      seed.push(value);
      if (seed.length < period) return null;
      previous = mean(seed);
      seed = [];
    } else {
      previous += (value - previous) * weight;
    }
    return previous;
  });
}

function indicatorRows(candles) {
  const closes = candles.map(({ close }) => close);
  const ema20 = exponentialAverage(closes, 20);
  const fast = exponentialAverage(closes, 12);
  const slow = exponentialAverage(closes, 26);
  const macd = slow.map((value, index) => value === null ? null : fast[index] - value);
  const signal = exponentialAverage(macd, 9);
  let averageGain = 0;
  let averageLoss = 0;

  return candles.map((candle, i) => {
    const average = (period) => i + 1 >= period ? mean(closes.slice(i + 1 - period, i + 1)) : null;
    const sma20 = average(20);
    const width = sma20 === null ? null :
      2 * Math.sqrt(mean(closes.slice(i - 19, i + 1).map((close) => (close - sma20) ** 2)));
    const change = i ? candle.close - closes[i - 1] : 0;
    if (i > 0) {
      const gain = Math.max(change, 0);
      const loss = Math.max(-change, 0);
      averageGain = i <= 14 ? averageGain + gain / 14 : (averageGain * 13 + gain) / 14;
      averageLoss = i <= 14 ? averageLoss + loss / 14 : (averageLoss * 13 + loss) / 14;
    }
    const rsi = i < 14 ? null : averageLoss === 0
      ? (averageGain === 0 ? 50 : 100)
      : 100 - 100 / (1 + averageGain / averageLoss);

    return {
      ...candle, wick: [candle.low, candle.high],
      sma20, sma50: average(50), sma200: average(200), ema20: ema20[i],
      upper: width === null ? null : sma20 + width,
      lower: width === null ? null : sma20 - width,
      rsi, macd: macd[i], signal: signal[i],
      histogram: signal[i] === null ? null : macd[i] - signal[i]
    };
  });
}

function Candlestick({ x, y, width, height, payload }) {
  if (!payload || ![x, y, width, height].every(Number.isFinite)) return null;
  const { low, high, open, close } = payload;
  const top = Math.min(y, y + height);
  const bottom = Math.max(y, y + height);
  const center = x + width / 2;
  const position = (price) => high === low ? top : top + (high - price) / (high - low) * (bottom - top);
  const color = close >= open ? UP : DOWN;
  const bodyWidth = Math.max(1, Math.min(width * 0.8, 11));
  return (
    <g>
      <line x1={center} x2={center} y1={top} y2={bottom} stroke={color} />
      <rect x={center - bodyWidth / 2} y={Math.min(position(open), position(close))}
        width={bodyWidth} height={Math.max(1, Math.abs(position(open) - position(close)))} fill={color} />
    </g>
  );
}

function PriceTooltip({ active, payload, overlays, bands }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return <div className="technicals-tooltip">
    <strong>{row.date}{row.date.includes(" ") ? " ET" : ""}</strong>
    <dl>
      {[["Open", row.open], ["High", row.high], ["Low", row.low], ["Close", row.close],
        ...MA.filter(({ key }) => overlays.includes(key)).map(({ key, label }) => [label, row[key]]),
        ...(bands ? [["Upper band", row.upper], ["Lower band", row.lower]] : [])
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{usd(value)}</dd></div>)}
      <div><dt>Volume</dt><dd>{Number.isFinite(row.volume) ? compact.format(row.volume) : "—"}</dd></div>
    </dl>
  </div>;
}

async function getJson(url, signal) {
  const response = await fetch(url, { signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "Technical data is temporarily unavailable.");
  return data;
}

function registerTimeout(milliseconds) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), milliseconds);
  return { signal: controller.signal, stop: () => window.clearTimeout(timer), cancel: () => {
    window.clearTimeout(timer);
    controller.abort();
  }};
}

function chartDates(rows, interval, range) {
  if (interval === "daily") return rows.slice(-range);
  const sessions = [...new Set(rows.map(({ date }) => date.slice(0, 10)))].slice(-range);
  return rows.filter(({ date }) => date.slice(0, 10) >= sessions[0]);
}

function previousSession(rows) {
  const latestSession = rows.at(-1)?.date.slice(0, 10);
  const priorDate = rows.findLast(({ date }) => date.slice(0, 10) < latestSession)?.date.slice(0, 10);
  if (!priorDate) return [];
  const prior = rows.filter(({ date }) => date.startsWith(priorDate));
  return [
    ["Prev high", Math.max(...prior.map((row) => row.high)), "#8fbaff"],
    ["Prev low", Math.min(...prior.map((row) => row.low)), "#f39aab"],
    ["Prev close", prior.at(-1).close, "#a9b6c8"]
  ];
}

function PriceChart({ rows, intraday, overlays, bands, levels }) {
  const activeAverages = MA.filter(({ key }) => overlays.includes(key));
  const visiblePrices = rows.flatMap((row) => [
    row.low, row.high, ...activeAverages.map(({ key }) => row[key]),
    ...(bands ? [row.upper, row.lower] : [])
  ]).filter(Number.isFinite);
  const min = Math.min(...visiblePrices);
  const max = Math.max(...visiblePrices);
  const padding = Math.max((max - min) * 0.08, min * 0.003);
  return (
    <div className="technicals-price-chart" aria-label="Candlestick chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} syncId="technicals" syncMethod="value"
          margin={{ top: 12, right: 12, bottom: 4, left: 2 }}>
          <CartesianGrid vertical={false} stroke="#263849" strokeDasharray="4 5" />
          <XAxis dataKey="date" minTickGap={28} tickFormatter={(date) => intraday ? date.slice(5) : date.slice(5, 10)} />
          <YAxis width={80} tickFormatter={usd} domain={[min - padding, max + padding]} allowDataOverflow />
          <Tooltip content={<PriceTooltip overlays={overlays} bands={bands} />} />
          <Bar name="Price candle" dataKey="wick" shape={Candlestick} isAnimationActive={false} />
          {activeAverages.map(({ key, label, color }) =>
            <Line key={key} dataKey={key} name={label} stroke={color} dot={false} strokeWidth={1.6} isAnimationActive={false} />
          )}
          {bands && ["upper", "lower"].map((key) =>
            <Line key={key} dataKey={key} stroke="#6e9dde" strokeDasharray="4 3" dot={false} isAnimationActive={false} />
          )}
          {levels.filter(([, value]) => value >= min - padding && value <= max + padding)
            .map(([label, value, color]) => (
              <ReferenceLine key={label} y={value} stroke={color} strokeDasharray="5 4"
                label={{ value: label, position: "insideTopLeft", fill: color, fontSize: 11 }} />
            ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function IndicatorChart({ rows, kind }) {
  const isVolume = kind === "volume";
  const isRsi = kind === "rsi";
  const label = isVolume ? "Volume" : isRsi ? "RSI (14)" : "MACD (12, 26, 9)";
  const format = isVolume ? (value) => compact.format(value) : decimal;
  return (
    <section className="technicals-indicator">
      <h4>{label}</h4>
      <div className="technicals-indicator-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} syncId="technicals" syncMethod="value"
            margin={{ top: 6, right: 12, left: 2, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#263849" strokeDasharray="4 5" />
            <XAxis dataKey="date" hide />
            <YAxis width={80} domain={isRsi ? [0, 100] : ["auto", "auto"]} tickFormatter={format} />
            <Tooltip formatter={(value) => format(value)}
              contentStyle={{ background: "#101c29", border: "1px solid #334b62" }} />
            {isVolume && <Bar dataKey="volume" name="Volume" fill="#4b87c1" isAnimationActive={false} />}
            {isRsi && <>
              <ReferenceLine y={30} stroke="#6980a1" strokeDasharray="4 4" />
              <ReferenceLine y={70} stroke="#6980a1" strokeDasharray="4 4" />
              <Line dataKey="rsi" name="RSI" stroke="#bfa3ff" dot={false} isAnimationActive={false} />
            </>}
            {!isVolume && !isRsi && <>
              <ReferenceLine y={0} stroke="#6980a1" />
              <Bar dataKey="histogram" name="Histogram" fill="#527ea7" isAnimationActive={false} />
              <Line dataKey="macd" name="MACD" stroke="#67e8f9" dot={false} isAnimationActive={false} />
              <Line dataKey="signal" name="Signal" stroke="#f5bf70" dot={false} isAnimationActive={false} />
            </>}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

export function Technicals({ apiUrl, initialTicker }) {
  const [input, setInput] = useState(initialTicker || "NVDA");
  const [query, setQuery] = useState(() => ({ symbol: initialTicker || "NVDA", interval: "daily" }));
  const [range, setRange] = useState(66);
  const [overlays, setOverlays] = useState(["sma50", "sma200"]);
  const [bands, setBands] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const [showMacd, setShowMacd] = useState(false);
  const [result, setResult] = useState(null);
  const [validation, setValidation] = useState("");
  const intraday = query.interval === "5min";

  useEffect(() => {
    const request = registerTimeout(8500);
    let active = true;
    const url = `${apiUrl}/api/technical-candles/${encodeURIComponent(query.symbol)}?interval=${query.interval}`;
    getJson(url, request.signal)
      .then((data) => { if (active) setResult({ query, data }); })
      .catch((error) => {
        if (active) setResult({ query, error: error.name === "AbortError" ? "Chart request timed out. Try again." : error.message });
      }).finally(request.stop);
    return () => { active = false; request.cancel(); };
  }, [apiUrl, query]);

  const current = result?.query === query ? result : null;
  const candles = current?.data?.candles;
  const allRows = useMemo(() => indicatorRows(candles || []), [candles]);
  const rows = chartDates(allRows, query.interval, range);
  const last = rows.at(-1);
  const metrics = current?.data?.metrics;
  const levels = intraday ? previousSession(allRows) : [];
  const trend = (average) => !Number.isFinite(average) ? "—" : `${last.close >= average ? "Above" : "Below"} ${usd(average)}`;
  return (
    <section className="performance-lab technicals" aria-labelledby="technicals-title">
      <header className="financial-statement-hero comparison-hero performance-hero">
        <div>
          <span className="home-feature-label">Price, trend &amp; momentum</span>
          <h2 id="technicals-title">Stock Technicals</h2>
          <p>Study price and volume with candlesticks, moving averages, and momentum indicators.</p>
        </div>
      </header>
      <form className="financial-statement-toolbar technicals-search" onSubmit={(event) => {
        event.preventDefault();
        const symbol = input.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol)) {
          setValidation("Enter a valid U.S. stock ticker.");
          return;
        }
        setValidation("");
        setInput(symbol);
        setQuery({ ...query, symbol });
      }}>
        <label className="screener-filter"><span>Stock ticker</span>
          <input value={input} maxLength={12} autoComplete="off" onChange={(event) => setInput(event.target.value)} />
        </label>
        <button type="submit" className="stock-search-button">Load chart</button>
        {validation && <p role="alert">{validation}</p>}
      </form>

      <section className="performance-panel">
        <div className="performance-toolbar technicals-toolbar">
          <h3>{query.symbol}{last && ` · ${usd(last.close)}`}</h3>
          <div role="group" aria-label="Candle interval">
            {[["daily", "Daily"], ["5min", "5 minutes"]].map(([interval, label]) => (
              <button type="button" key={interval} aria-pressed={query.interval === interval}
                onClick={() => {
                  if (query.interval !== interval) {
                    setRange(interval === "daily" ? 66 : 1);
                    setQuery({ ...query, interval });
                  }
                }}>{label}</button>
            ))}
          </div>
          <div role="group" aria-label="Chart range">
            {(intraday ? SESSION_RANGES : DAILY_RANGES).map(([label, count]) =>
              <button type="button" key={label} aria-pressed={range === count} onClick={() => setRange(count)}>{label}</button>
            )}
          </div>
        </div>
        <div className="performance-toolbar technicals-indicator-buttons" role="group" aria-label="Chart indicators">
          {MA.map(({ key, label, color }) => (
            <button type="button" key={key} aria-pressed={overlays.includes(key)}
              style={{ "--indicator-color": color }}
              onClick={() => setOverlays((old) => old.includes(key) ? old.filter((item) => item !== key) : [...old, key])}>
              {label}
            </button>
          ))}
          <button type="button" aria-pressed={bands} onClick={() => setBands(!bands)}>Bollinger Bands</button>
          <button type="button" aria-pressed={showRsi} onClick={() => setShowRsi(!showRsi)}>RSI</button>
          <button type="button" aria-pressed={showMacd} onClick={() => setShowMacd(!showMacd)}>MACD</button>
        </div>
        {!current && <p className="performance-notice" role="status">Loading candles…</p>}
        {current?.error && <p className="performance-notice" role="status">{current.error}</p>}
        {!!last && <>
          <PriceChart rows={rows} intraday={intraday} overlays={overlays} bands={bands} levels={levels} />
          <IndicatorChart rows={rows} kind="volume" />
          {showRsi && <IndicatorChart rows={rows} kind="rsi" />}
          {showMacd && <IndicatorChart rows={rows} kind="macd" />}
          <p>Last completed candle {last.date}{intraday ? " ET · Regular session" : " · Daily close"}</p>
        </>}
      </section>

      {!!last && <section className="performance-panel">
        <h3>Technical snapshot</h3>
        <dl className="technicals-snapshot">
          <div><dt>Close vs. 50-period SMA</dt><dd>{trend(last.sma50)}</dd></div>
          <div><dt>Close vs. 200-period SMA</dt><dd>{trend(last.sma200)}</dd></div>
          <div><dt>RSI (14)</dt><dd>{decimal(last.rsi)}</dd></div>
          {intraday
            ? levels.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{usd(value)}</dd></div>)
            : <>
                <div><dt>52-week high</dt><dd>{usd(metrics?.high52)}</dd></div>
                <div><dt>52-week low</dt><dd>{usd(metrics?.low52)}</dd></div>
                <div><dt>Volume vs. prior 20 sessions</dt><dd>{Number.isFinite(metrics?.relativeVolume) ? decimal(metrics.relativeVolume) + "×" : "—"}</dd></div>
              </>}
        </dl>
      </section>}
    </section>
  );
}

const PRESETS = [
  { key: "trend", label: "Above the 200-day average", value: (row) => row.sma200,
    matches: (row) => row.close > row.sma200, format: (row) => usd(row.sma200) },
  { key: "high", label: "Near a 52-week high", value: (row) => row.high52,
    matches: (row) => row.close >= row.high52 * 0.95,
    format: (row) => `${decimal(100 * (row.high52 - row.close) / row.high52)}% below high` },
  { key: "volume", label: "Unusual volume", value: (row) => row.relativeVolume,
    matches: (row) => row.relativeVolume >= 1.5, format: (row) => `${decimal(row.relativeVolume)}× normal volume` }
];

export function TechnicalPresets({ apiUrl, results, loading, onOpen }) {
  const [presetKey, setPresetKey] = useState("");
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  const input = [...new Set(results.filter((row) => !row.isFund && !row.isEtf &&
    (row.assetType || "Stock").toLowerCase() === "stock")
    .map(({ symbol }) => symbol).filter((symbol) => /^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol)))]
    .slice(0, 16).join(",");
  const active = Boolean(presetKey) && !loading && Boolean(input);
  const key = `${input}:${retry}`;
  const preset = PRESETS.find((item) => item.key === presetKey);
  useEffect(() => {
    if (!active) return undefined;
    const request = registerTimeout(23000);
    let current = true;
    const params = new URLSearchParams({ symbols: input });
    getJson(`${apiUrl}/api/technical-screen?${params}`, request.signal)
      .then((data) => { if (current) setResult({ key, data }); })
      .catch((error) => {
        if (current) setResult({ key, error: error.name === "AbortError" ? "Technical screen timed out." : error.message });
      }).finally(request.stop);
    return () => { current = false; request.cancel(); };
  }, [active, apiUrl, input, key]);

  const current = active && result?.key === key ? result : null;
  const rows = current?.data?.results || [];
  const usable = preset ? rows.filter((row) => Number.isFinite(preset.value(row))) : [];
  const matches = usable.filter((row) => preset.matches(row));
  return (
    <section className="performance-lab technicals-presets" aria-labelledby="technicals-presets-title">
      <h3 id="technicals-presets-title">Technical presets</h3>
      <p>Screen up to the first 16 stocks in these results using their latest daily close. Near high means within 5%. Unusual volume means at least 1.5× the prior 20-session average.</p>
      <div className="performance-toolbar" role="group" aria-label="Select a technical preset">
        {PRESETS.map(({ key, label }) => <button type="button" key={key} aria-pressed={presetKey === key}
          onClick={() => setPresetKey((old) => old === key ? "" : key)}>{label}</button>)}
      </div>
      {preset && loading && <p role="status">Waiting for screener results…</p>}
      {preset && !loading && !input && <p role="status">No eligible stocks in these screener results.</p>}
      {active && !current && <p role="status">Checking daily candles…</p>}
      {current?.error && <p role="status">{current.error} <button type="button" className="stock-search-button" onClick={() => setRetry((old) => old + 1)}>Try again</button></p>}
      {current?.data && <>
        <p role="status">{matches.length} matched · {usable.length} of {current.data.requested} had enough data.</p>
        {!!matches.length && <ul>
          {matches.map((row) => <li key={row.symbol}>
            <button type="button" className="stock-search-button" onClick={() => onOpen(row.symbol)}>{row.symbol} chart</button>
            <span>{usd(row.close)} · {preset.format(row)} · {row.date}</span>
          </li>)}
        </ul>}
      </>}
    </section>
  );
}
