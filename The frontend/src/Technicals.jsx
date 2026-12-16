import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer,
  Tooltip, XAxis, YAxis
} from "recharts";
import { aggregateCandles, backtestCrossovers, candlePatterns, extraStudies, PANELS, PRICE_STUDIES } from "./TechnicalStudies.js";
import { ChartNavigation, ComparisonPane, StrategyReport, VolumeProfile } from "./TechnicalWorkspace.jsx";
import "./PerformanceLab.css";
import "./Technicals.css";

const MA = [
  { key: "sma20", label: "SMA 20", color: "#67e8f9" },
  { key: "sma50", label: "SMA 50", color: "#f5bf70" },
  { key: "sma200", label: "SMA 200", color: "#bd9cff" },
  { key: "ema9", label: "EMA 9", color: "#78daa1" },
  { key: "ema20", label: "EMA 20", color: "#fb97a9" },
  { key: "ema50", label: "EMA 50", color: "#90aaff" }
];
const INTERVALS = [
  ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"],
  ["5min", "5 minutes"], ["15min", "15 minutes"], ["30min", "30 minutes"],
  ["1hour", "1 hour"], ["4hour", "4 hours"]
];
const DAILY_RANGES = ["1W", "1M", "3M", "6M", "YTD", "1Y", "3Y", "All"];
const SESSION_RANGES = ["5 sessions", "10 sessions", "All"];
const DRAW_TOOLS = [
  ["level", "Price level"], ["vertical", "Date marker"], ["trend", "Trendline"], ["fib", "Fibonacci"],
  ["box", "Price zone"], ["note", "Note"], ["measure", "Measure"]
];
const SINGLE_ANCHOR = new Set(["level", "vertical", "note"]);
const STRATEGIES = {
  ema: ["ema9", "ema20", "EMA 9 / 20 crossover"],
  sma: ["sma20", "sma50", "SMA 20 / 50 crossover"]
};
const PAGE_SIZE = 360;
const DEFAULT_VIEWPORT = { size: PAGE_SIZE, offset: 0 };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const DEFAULT_STUDIES = ["sma50", "sma200", "volume"];
const STUDY_PRESETS = [
  ["Trend", DEFAULT_STUDIES],
  ["Momentum", ["ema9", "ema20", "volume", "rsi", "macd"]],
  ["Volatility", ["bands", "atr", "volume"]]
];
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
  const ema9 = exponentialAverage(closes, 9);
  const ema20 = exponentialAverage(closes, 20);
  const ema50 = exponentialAverage(closes, 50);
  const fast = exponentialAverage(closes, 12);
  const slow = exponentialAverage(closes, 26);
  const macd = slow.map((value, index) => value === null ? null : fast[index] - value);
  const signal = exponentialAverage(macd, 9);
  let averageGain = 0;
  let averageLoss = 0;
  let previousHeikin = null;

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

    const heikinClose = (candle.open + candle.high + candle.low + candle.close) / 4;
    const heikinOpen = previousHeikin
      ? (previousHeikin.open + previousHeikin.close) / 2
      : (candle.open + candle.close) / 2;
    const heikin = {
      open: heikinOpen, close: heikinClose,
      high: Math.max(candle.high, heikinOpen, heikinClose),
      low: Math.min(candle.low, heikinOpen, heikinClose)
    };
    previousHeikin = heikin;
    return {
      ...candle, wick: [candle.low, candle.high], heikin, heikinWick: [heikin.low, heikin.high],
      sma20, sma50: average(50), sma200: average(200), ema9: ema9[i], ema20: ema20[i], ema50: ema50[i],
      upper: width === null ? null : sma20 + width,
      lower: width === null ? null : sma20 - width,
      rsi, macd: macd[i], signal: signal[i],
      histogram: signal[i] === null ? null : macd[i] - signal[i]
    };
  });
}

function candleShape({ x, y, width, height, payload }, style) {
  if (!payload || ![x, y, width, height].every(Number.isFinite)) return null;
  const { low, high, open, close } = style === "heikin" ? payload.heikin : payload;
  const top = Math.min(y, y + height);
  const bottom = Math.max(y, y + height);
  const center = x + width / 2;
  const position = (price) => high === low ? top : top + (high - price) / (high - low) * (bottom - top);
  const color = close >= open ? UP : DOWN;
  const bodyWidth = Math.max(1, Math.min(width * 0.8, 11));
  if (style === "ohlc") return <path fill="none" stroke={color} strokeWidth={1.25}
    d={`M${center},${top}V${bottom} M${center - bodyWidth / 2},${position(open)}H${center} M${center},${position(close)}h${bodyWidth / 2}`} />;
  return (
    <g>
      <line x1={center} x2={center} y1={top} y2={bottom} stroke={color} />
      <rect x={center - bodyWidth / 2} y={Math.min(position(open), position(close))}
        width={bodyWidth} height={Math.max(1, Math.abs(position(open) - position(close)))} fill={color} />
    </g>
  );
}

function PriceTooltip({ active, payload, averages, studyLines, style }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return <div className="technicals-tooltip">
    <strong>{row.date}{row.date.includes(" ") ? " ET" : ""}</strong>
    <dl>
      {[["Open", row.open], ["High", row.high], ["Low", row.low], ["Close", row.close],
        ...(style === "heikin" ? [["Heikin-Ashi open", row.heikin.open], ["Heikin-Ashi close", row.heikin.close]] : []),
        ...averages.map(({ key, label }) => [label, row[key]]),
        ...studyLines.map(([key, , label]) => [label, row[key]])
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

function chartDates(rows, intraday, range) {
  if (range === "All" || !rows.length) return rows;
  if (intraday) {
    const sessions = [...new Set(rows.map(({ date }) => date.slice(0, 10)))];
    const first = sessions.at(-Math.min(parseInt(range, 10), sessions.length));
    return rows.filter(({ date }) => date.slice(0, 10) >= first);
  }
  const cutoff = new Date(rows.at(-1).date + "T00:00:00Z");
  if (range === "YTD") {
    cutoff.setUTCMonth(0, 1);
  } else if (range === "1W") {
    cutoff.setUTCDate(cutoff.getUTCDate() - 7);
  } else {
    const months = parseInt(range, 10) * (range.endsWith("Y") ? 12 : 1);
    const day = cutoff.getUTCDate();
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months + 1, 0);
    cutoff.setUTCDate(Math.min(day, cutoff.getUTCDate()));
  }
  const first = cutoff.toISOString().slice(0, 10);
  return rows.filter(({ date }) => date >= first);
}

function exportCandles(rows, symbol, interval) {
  const fields = ["date", "open", "high", "low", "close", "volume"];
  const csv = [fields.join(","), ...rows.map((row) => fields.map((key) => row[key]).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${symbol}-${interval}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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

function PriceChart({ rows, intraday, averages, studyLines, levels, marks, pending, onPick, style, logScale, events }) {
  const gradientId = useId();
  const visiblePrices = rows.flatMap((row) => [
    row.low, row.high, ...(style === "heikin" ? row.heikinWick : []), ...averages.map(({ key }) => row[key]),
    ...studyLines.map(([key]) => row[key])
  ]).filter(Number.isFinite);
  const min = Math.min(...visiblePrices);
  const max = Math.max(...visiblePrices);
  const padding = Math.max((max - min) * 0.08, min * 0.003);
  const domain = [logScale ? Math.max(min * 0.5, min - padding) : min - padding, max + padding];
  const visibleDates = new Set(rows.map(({ date }) => date));
  const horizontal = [...levels];
  for (const mark of marks) {
    if (mark.kind === "level") horizontal.push([mark.label || usd(mark.fromPrice), mark.fromPrice, "#f5bf70"]);
    if (mark.kind === "fib") {
      for (const ratio of [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]) {
        horizontal.push([`${ratio * 100}% ${mark.label || "Fib"}`,
          mark.toPrice + (mark.fromPrice - mark.toPrice) * ratio, "#a696ed"]);
      }
    }
  }
  return (
    <div className={`technicals-price-chart${onPick ? " technicals-drawing" : ""}`} aria-label="Stock price chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} syncId="technicals" syncMethod="value"
          onClick={onPick ? (state) => onPick(state?.activeLabel) : undefined}
          margin={{ top: 12, right: 12, bottom: 4, left: 2 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={UP} stopOpacity={0.36} />
              <stop offset="100%" stopColor={UP} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="#263849" strokeDasharray="4 5" />
          <XAxis dataKey="date" scale="band" minTickGap={28}
            tickFormatter={(date) => intraday ? date.slice(5) : date} />
          <YAxis width={73} tickFormatter={usd} domain={domain} scale={logScale ? "log" : "linear"} allowDataOverflow />
          <Tooltip content={<PriceTooltip averages={averages} studyLines={studyLines} style={style} />} />
          {["candles", "ohlc", "heikin"].includes(style) && <Bar name="Price candle"
            dataKey={style === "heikin" ? "heikinWick" : "wick"} shape={(props) => candleShape(props, style)} isAnimationActive={false} />}
          {style === "line" && <Line name="Close" dataKey="close" stroke={UP} dot={false} strokeWidth={2} isAnimationActive={false} />}
          {style === "area" && <Area name="Close" dataKey="close" baseValue={domain[0]}
            stroke={UP} fill={`url(#${gradientId})`} strokeWidth={2} isAnimationActive={false} />}
          {averages.map(({ key, label, color }) =>
            <Line key={key} dataKey={key} name={label} stroke={color} dot={false} strokeWidth={1.6} isAnimationActive={false} />)}
          {studyLines.map(([key, color, label]) =>
            <Line key={key} dataKey={key} name={label} stroke={color} strokeDasharray="4 3" dot={false} isAnimationActive={false} />)}
          {horizontal.filter(([, value]) => value >= domain[0] && value <= domain[1])
            .map(([label, value, color], i) => (
              <ReferenceLine key={`${label}-${i}`} y={value} stroke={color} strokeDasharray="5 4"
                label={{ value: label, position: "insideTopLeft", fill: color, fontSize: 11 }} />
            ))}
          {marks.filter(({ kind, from }) => kind === "vertical" && visibleDates.has(from.date))
            .map(({ id, from, label }) => <ReferenceLine key={id} x={from.date} stroke="#67e8f9" strokeDasharray="4 4"
              label={label ? { value: label, position: "insideTopRight", fill: "#67e8f9", fontSize: 11 } : undefined} />)}
          {marks.filter(({ kind, from }) => kind === "note" && visibleDates.has(from.date))
            .map(({ id, from, fromPrice, label }) => <ReferenceDot key={id} x={from.date} y={fromPrice} r={4} fill="#67e8f9"
              label={{ value: label || "Note", position: "top", fill: "#e6f1ff", fontSize: 11 }} />)}
          {marks.filter(({ kind, from, to }) =>
            ["trend", "measure"].includes(kind) && visibleDates.has(from.date) && visibleDates.has(to.date))
            .map(({ id, kind, from, to, fromPrice, toPrice, label }) =>
              <ReferenceLine key={id} stroke={kind === "measure" ? "#67e8f9" : "#f5bf70"} strokeWidth={2}
                segment={[{ x: from.date, y: fromPrice }, { x: to.date, y: toPrice }]}
                label={label ? { value: label, fill: "#e6f1ff", fontSize: 11 } : undefined} />)}
          {marks.filter(({ kind, from, to }) => kind === "box" && visibleDates.has(from.date) && visibleDates.has(to.date))
            .map(({ id, from, to, fromPrice, toPrice, label }) => <ReferenceArea key={id} x1={from.date} x2={to.date}
              y1={fromPrice} y2={toPrice} fill="#67e8f9" fillOpacity={0.14} stroke="#67e8f9"
              label={label ? { value: label, fill: "#e6f1ff", fontSize: 11 } : undefined} />)}
          {events.map(({ date, name }) => <ReferenceLine key={`${date}:${name}`} x={date} stroke="#bd9cff" strokeOpacity={0.55}
            strokeDasharray="3 5" />)}
          {pending && visibleDates.has(pending.date) && <ReferenceLine x={pending.date} stroke="#67e8f9" strokeDasharray="4 3" />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function DrawingEditor({ marks, onEdit, onRemove, shown, onToggle }) {
  return <details className="technicals-indicator-picker">
    <summary>Drawings ({marks.length})</summary>
    <div className="technicals-picker-body">
      <label className="technicals-check"><input type="checkbox" checked={shown} onChange={onToggle} /> Show drawings</label>
      {[...marks].reverse().map((mark) => <form key={mark.id} className="technicals-anchor" onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        onEdit(mark.id, {
          label: String(fields.get("label")).trim(),
          fromPrice: fields.has("from") ? Number(fields.get("from")) : mark.fromPrice,
          toPrice: fields.has("to") ? Number(fields.get("to")) : mark.toPrice
        });
      }}>
        <strong>{DRAW_TOOLS.find(([key]) => key === mark.kind)?.[1]} · {mark.from.date}{mark.to && ` to ${mark.to.date}`}</strong>
        <label className="screener-filter"><span>Label</span><input name="label" defaultValue={mark.label} maxLength={36} /></label>
        {mark.kind !== "vertical" && <label className="screener-filter"><span>Start price</span>
          <input name="from" type="number" step="any" min="0.00000001" required defaultValue={mark.fromPrice} />
        </label>}
        {mark.to && <label className="screener-filter"><span>End price</span>
          <input name="to" type="number" step="any" min="0.00000001" required defaultValue={mark.toPrice} />
        </label>}
        <div className="technicals-actions">
          <button type="submit">Save drawing</button>
          <button type="button" onClick={() => onRemove(mark.id)}>Remove</button>
        </div>
      </form>)}
    </div>
  </details>;
}

function IndicatorChart({ rows, panel, onPick }) {
  const { label, bar, zero, lines = [], domain, levels = [] } = panel;
  const format = zero || panel.compact ? (value) => compact.format(value) : decimal;
  const hasValues = rows.some((row) => [bar, ...lines.map(([key]) => key)].some((key) => Number.isFinite(row[key])));
  return (
    <section className="technicals-indicator">
      <h4>{label}</h4>
      {hasValues ? <div className="technicals-indicator-chart">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} syncId="technicals" syncMethod="value"
            onClick={onPick ? (state) => onPick(state?.activeLabel) : undefined}
            margin={{ top: 6, right: 12, left: 2, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="#263849" strokeDasharray="4 5" />
            <XAxis dataKey="date" scale="band" hide />
            <YAxis width={73} domain={domain || [zero ? 0 : "auto", "auto"]} tickFormatter={format} />
            <Tooltip formatter={(value) => format(value)}
              contentStyle={{ background: "#101c29", border: "1px solid #334b62" }} />
            {levels.map((level) =>
              <ReferenceLine key={level} y={level} stroke="#6980a1" strokeDasharray="4 4" ifOverflow="extendDomain" />)}
            {bar && <Bar dataKey={bar} name={zero ? label : "Histogram"} fill="#4b87c1" isAnimationActive={false} />}
            {lines.map(([key, name, color]) =>
              <Line key={key} dataKey={key} name={name} stroke={color} dot={false} isAnimationActive={false} />)}
          </ComposedChart>
        </ResponsiveContainer>
      </div> : <p>More bars are needed for this indicator.</p>}
    </section>
  );
}

function IndicatorPicker({ selected, intraday, onToggle, onPreset }) {
  const [search, setSearch] = useState("");
  const groups = [
    ["Moving averages", MA],
    ["Price overlays", PRICE_STUDIES],
    ["Indicator panels", PANELS]
  ];
  const term = search.trim().toLowerCase();
  const filtered = groups.map(([label, items]) => [label, items.filter((item) =>
    (item.label + " " + (item.detail || "")).toLowerCase().includes(term))]);
  return <details className="technicals-indicator-picker">
    <summary>Indicators ({selected.length})</summary>
    <div className="technicals-picker-body">
      <label className="screener-filter"><span>Find an indicator</span>
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="RSI, volume, moving average…" />
      </label>
      <div className="technicals-actions" role="group" aria-label="Indicator presets">
        {STUDY_PRESETS.map(([label, keys]) =>
          <button type="button" key={label} onClick={() => onPreset(keys)}>{label} preset</button>)}
        <button type="button" onClick={() => onPreset([])}>Clear indicators</button>
      </div>
      {filtered.every(([, items]) => items.length === 0) && <p>No matching indicators.</p>}
      {filtered.map(([label, items]) => items.length > 0 && <fieldset key={label}>
        <legend>{label}</legend>
        {items.map(({ key, label: name, detail, intraday: intradayOnly }) => <label key={key}>
          <input type="checkbox" checked={selected.includes(key)} disabled={intradayOnly && !intraday}
            onChange={() => onToggle(key)} />
          <span><strong>{name}</strong>{detail && <small>{detail}</small>}</span>
        </label>)}
      </fieldset>)}
    </div>
  </details>;
}

function RiskPlanner({ symbol, last }) {
  const [values, setValues] = useState({ entry: "", stop: "", target: "", budget: "" });
  const { entry, stop, target, budget } = Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, Number(value)]));
  const valid = entry > 0 && stop > 0 && target > 0 && (stop - entry) * (target - entry) < 0;
  const risk = Math.abs(entry - stop);
  const reward = Math.abs(target - entry);
  const size = valid && budget > 0 ? Math.floor(budget / risk) : null;
  return <details className="performance-panel technicals-risk">
    <summary>Risk &amp; reward calculator</summary>
    <div className="technicals-risk-fields">
      {[["entry", "Entry price"], ["stop", "Stop price"], ["target", "Target price"], ["budget", "Risk budget (USD)"]]
        .map(([key, label]) => <label key={key} className="screener-filter"><span>{label}</span>
          <input type="number" min="0" step="any" inputMode="decimal" value={values[key]}
            onChange={(event) => setValues((old) => ({ ...old, [key]: event.target.value }))} />
        </label>)}
    </div>
    <div className="technicals-actions">
      <button type="button" onClick={() => setValues((old) => ({ ...old, entry: String(last.close) }))}>
        Use {symbol} chart close
      </button>
    </div>
    {valid ? <dl className="technicals-snapshot">
      <div><dt>Risk per share</dt><dd>{usd(risk)}</dd></div>
      <div><dt>Reward per share</dt><dd>{usd(reward)}</dd></div>
      <div><dt>Reward / risk</dt><dd>{decimal(reward / risk)}×</dd></div>
      {size !== null && <div><dt>Whole shares within budget</dt><dd>{size.toLocaleString("en-US")}</dd></div>}
    </dl> : <p>Enter a stop and target on opposite sides of the entry price.</p>}
  </details>;
}

function ChartWorkspace({ focus, children }) {
  const workspace = <section className={`performance-panel technicals-workspace${focus ? " technicals-focus" : ""}`}
    aria-label="Chart workspace">{children}</section>;
  return focus ? createPortal(<div className="performance-lab technicals technicals-portal">{workspace}</div>, document.body) : workspace;
}

export function Technicals({ apiUrl, initialTicker }) {
  const [input, setInput] = useState(initialTicker || "NVDA");
  const [symbol, setSymbol] = useState(initialTicker || "NVDA");
  const [interval, setInterval] = useState("daily");
  const [range, setRange] = useState("3M");
  const [style, setStyle] = useState("candles");
  const [logScale, setLogScale] = useState(false);
  const [selected, setSelected] = useState(DEFAULT_STUDIES);
  const [showLevels, setShowLevels] = useState(true);
  const [result, setResult] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [validation, setValidation] = useState("");
  const [focus, setFocus] = useState(false);
  const [replay, setReplay] = useState(null);
  const [playing, setPlaying] = useState(false);

  const [viewport, setViewport] = useState(DEFAULT_VIEWPORT);
  const [tool, setTool] = useState(null);
  const [pending, setPending] = useState(null);
  const [marks, setMarks] = useState([]);
  const [showDrawings, setShowDrawings] = useState(true);
  const markId = useRef(0);
  const [comparisons, setComparisons] = useState([]);
  const [profile, setProfile] = useState(false);
  const [pattern, setPattern] = useState("");
  const [strategy, setStrategy] = useState("");
  const aggregate = interval === "weekly" || interval === "monthly";
  const sourceInterval = aggregate ? "daily" : interval;
  const intraday = sourceInterval !== "daily";
  const requestKey = `${apiUrl}:${symbol}:${sourceInterval}:${refresh}`;

  useEffect(() => {
    const request = registerTimeout(8500);
    let active = true;
    const url = `${apiUrl}/api/technical-candles/${encodeURIComponent(symbol)}?interval=${sourceInterval}`;
    getJson(url, request.signal)
      .then((data) => { if (active) setResult({ key: requestKey, data }); })
      .catch((error) => {
        if (active) setResult({ key: requestKey, error: error.name === "AbortError" ? "Chart request timed out. Try again." : error.message });
      }).finally(request.stop);
    return () => { active = false; request.cancel(); };
  }, [apiUrl, symbol, sourceInterval, requestKey]);

  useEffect(() => {
    const exit = (event) => {
      if (event.key === "Escape") {
        setFocus(false);
        setTool(null);
        setPending(null);
      }
    };
    window.addEventListener("keydown", exit);
    return () => window.removeEventListener("keydown", exit);
  }, []);

  const current = result?.key === requestKey ? result : null;
  const candles = current?.data?.candles;
  const allRows = useMemo(() => extraStudies(indicatorRows(aggregateCandles(candles || [], interval))), [candles, interval]);
  useEffect(() => {
    if (!playing || replay === null || replay >= allRows.length) return;
    const timer = window.setTimeout(() => {
      setReplay(replay + 1);
      if (replay + 1 === allRows.length) setPlaying(false);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [allRows.length, playing, replay]);

  const history = replay === null ? allRows : allRows.slice(0, replay);
  const inRange = chartDates(history, intraday, range);
  const total = inRange.length;
  const width = Math.min(viewport.size, total);
  const offset = Math.min(viewport.offset, total - width);
  const end = total - offset;
  const rows = inRange.slice(end - width, end);
  const resetViewport = useCallback(() => setViewport(DEFAULT_VIEWPORT), []);
  const moveViewport = useCallback((bars) => {
    setViewport((current) => {
      const maxOffset = Math.max(0, total - current.size);
      return { ...current, offset: clamp(Math.min(current.offset, maxOffset) + bars, 0, maxOffset) };
    });
  }, [total]);
  const zoomViewport = useCallback((factor, anchor) => {
    if (total < 2) return;
    setViewport((current) => {
      const currentWidth = Math.min(current.size, total);
      const currentOffset = Math.min(current.offset, total - currentWidth);
      const size = clamp(Math.round(currentWidth * factor), Math.min(total, 8), total);
      const nextOffset = Math.round(currentOffset + (currentWidth - size) * (1 - anchor));
      return { size, offset: clamp(nextOffset, 0, total - size) };
    });
  }, [total]);
  const last = rows.at(-1);
  const atLatest = replay === null && offset === 0;
  const metrics = atLatest ? current?.data?.metrics : null;
  const levels = intraday ? previousSession(history.filter((row) => row.date <= last?.date)) : [];
  const averages = MA.filter(({ key }) => selected.includes(key));
  const panels = PANELS.filter(({ key }) => selected.includes(key));
  const priceStudies = PRICE_STUDIES.filter((study) => selected.includes(study.key) && (!study.intraday || intraday));
  const studyLines = priceStudies.flatMap((study) =>
    study.lines.map(([key, color, name]) => [key, color, name || study.label]));
  const trend = (average) => !Number.isFinite(average) ? "—" : `${last.close >= average ? "Above" : "Below"} ${usd(average)}`;
  const visibleMarks = showDrawings && last
    ? marks.filter(({ from, to }) => (to && to.date > from.date ? to.date : from.date) <= last.date) : [];
  const measured = visibleMarks.findLast(({ kind }) => kind === "measure");
  const change = measured ? measured.toPrice - measured.fromPrice : null;
  const barsBetween = measured ? Math.abs(allRows.indexOf(measured.to) - allRows.indexOf(measured.from)) : null;
  const matches = candlePatterns(rows, pattern);
  const report = strategy && last ? backtestCrossovers(rows, ...STRATEGIES[strategy].slice(0, 2)) : null;
  // Measure the selected range even when the chart shows only one page of its bars.
  const first = inRange[0];
  const startPrice = intraday ? first?.open : first?.close;
  const rangeChange = last && startPrice > 0 && (intraday || first !== last)
    ? 100 * (last.close - startPrice) / startPrice
    : null;

  function resetView() {
    setMarks([]);
    setPending(null);
    setTool(null);
    setReplay(null);

    setPlaying(false);
    resetViewport();
  }

  function selectRange(nextRange, nextInterval = interval, fullRange = false) {
    if (nextInterval !== interval) {
      setInterval(nextInterval);
      resetView();
    }
    setRange(nextRange);
    setViewport(fullRange ? { size: Infinity, offset: 0 } : DEFAULT_VIEWPORT);
    setPending(null);
  }

  function anchor(date) {
    const row = rows.find((item) => item.date === date);
    if (!row) return;
    if (!SINGLE_ANCHOR.has(tool) && !pending) {
      setPending(row);
      return;
    }
    if (pending?.date === date) return;
    const mark = {
      id: markId.current++, kind: tool, label: "",
      from: pending || row, fromPrice: (pending || row).close,
      to: pending ? row : null, toPrice: pending ? row.close : null
    };
    setMarks((items) => [...items, mark]);
    setShowDrawings(true);
    setPending(null);
    setTool(null);
  }

  return (
    <section className="performance-lab technicals" aria-labelledby="technicals-title">
      <header className="financial-statement-hero comparison-hero performance-hero">
        <div>
          <span className="home-feature-label">Price, trend &amp; momentum</span>
          <h2 id="technicals-title">Stock Technicals</h2>
          <p>Explore price and volume, mark key levels, and replay past market moves one candle at a time.</p>
        </div>
      </header>
      <form className="financial-statement-toolbar technicals-search" onSubmit={(event) => {
        event.preventDefault();
        const ticker = input.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(ticker)) {
          setValidation("Enter a valid U.S. stock ticker.");
          return;
        }
        setValidation("");
        setInput(ticker);
        resetView();
        if (symbol === ticker) setRefresh((value) => value + 1);
        else setSymbol(ticker);
      }}>
        <label className="screener-filter"><span>Stock ticker</span>
          <input value={input} maxLength={12} autoComplete="off" onChange={(event) => setInput(event.target.value)} />
        </label>
        <button type="submit" className="stock-search-button">Load chart</button>
        {validation && <p role="alert">{validation}</p>}
      </form>

      <ChartWorkspace focus={focus}>
        <div className="performance-toolbar technicals-toolbar">
          <h3>{symbol}{last && ` · ${usd(last.close)}`}
            {rangeChange !== null && <small style={{ color: rangeChange < 0 ? DOWN : UP }}
              title={`Price change from ${first.date} to ${last.date}`}>
              {rangeChange > 0 ? "+" : ""}{decimal(rangeChange)}%
            </small>}
          </h3>
          <div className="technicals-actions">
            <label className="screener-filter"><span>Candle interval</span>
              <select value={interval} onChange={(event) => {
                const next = event.target.value;
                const nextIntraday = !["daily", "weekly", "monthly"].includes(next);
                setInterval(next);
                setRange(nextIntraday ? "5 sessions" : next === "daily" ? "3M" : "1Y");
                resetView();
              }}>
                {INTERVALS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="screener-filter"><span>Chart type</span>
              <select value={style} onChange={(event) => setStyle(event.target.value)}>
                <option value="candles">Candlesticks</option>
                <option value="ohlc">OHLC bars</option>
                <option value="heikin">Heikin-Ashi</option>
                <option value="line">Line</option>
                <option value="area">Area</option>
              </select>
            </label>
            <button type="button" aria-pressed={logScale} onClick={() => setLogScale(!logScale)}>Log scale</button>
            <button type="button" aria-pressed={focus} onClick={() => setFocus(!focus)}>{focus ? "Exit focus" : "Focus chart"}</button>
          </div>
        </div>

        <div className="performance-toolbar technicals-ranges" role="group" aria-label="Chart range">
          <button type="button" aria-pressed={intraday && range === "1 session"}
            onClick={() => selectRange("1 session", intraday ? interval : "5min")}>1D</button>
          {(intraday ? SESSION_RANGES : DAILY_RANGES).map((label) =>
            <button type="button" key={label} aria-pressed={range === label}
              onClick={() => selectRange(label)}>{label}</button>)}
          {intraday && <button type="button" aria-pressed={showLevels}
            onClick={() => setShowLevels(!showLevels)}>Prior session levels</button>}
        </div>
        <IndicatorPicker selected={selected} intraday={intraday} onPreset={setSelected}
          onToggle={(key) => setSelected((old) => old.includes(key) ? old.filter((item) => item !== key) : [...old, key])} />
        {!current && <p className="performance-notice" role="status">Loading candles…</p>}
        {current?.error && <div className="technicals-actions">
          <p className="performance-notice" role="status">{current.error}</p>
          <button type="button" onClick={() => setRefresh((value) => value + 1)}>Retry</button>
        </div>}
        {!!last && <>
          <div className="performance-toolbar technicals-viewport">
            <div className="technicals-actions" role="group" aria-label="Chart zoom and pan">
              <button type="button" onClick={() => zoomViewport(0.7, 1)} disabled={width <= 8}>Zoom in</button>
              <button type="button" onClick={() => zoomViewport(1.45, 1)} disabled={width >= total}>Zoom out</button>
              <button type="button" onClick={() => moveViewport(Math.ceil(width / 4))} disabled={end <= width}>Pan left</button>
              <button type="button" onClick={() => moveViewport(-Math.ceil(width / 4))} disabled={!offset}>Pan right</button>
              <button type="button" onClick={resetViewport}>Reset view</button>
            </div>
            <small className="technicals-muted">Drag to pan · Ctrl/⌘ + scroll to zoom</small>
          </div>
          <div className="performance-toolbar technicals-draw-toolbar" role="group" aria-label="Chart tools">
            {DRAW_TOOLS.map(([key, label]) => <button type="button" key={key} aria-pressed={tool === key}
              onClick={() => { setTool(tool === key ? null : key); setPending(null); }}>{label}</button>)}
            <button type="button" disabled={!pending && marks.length === 0} onClick={() => {
              if (pending) setPending(null);
              else setMarks((items) => items.slice(0, -1));
            }}>Undo</button>
            <button type="button" disabled={!pending && marks.length === 0} onClick={() => {
              setMarks([]); setPending(null); setTool(null);
            }}>Clear drawings</button>
            <button type="button" onClick={() => exportCandles(rows, symbol, interval)}>Export visible bars</button>
          </div>
          {tool && <div className="technicals-anchor">
            <p role="status">{pending ? `First mark at ${usd(pending.close)}. Pick another candle.` : "Pick a candle to mark its closing price."}</p>
            <label className="screener-filter"><span>Or choose a candle by date</span>
              <select value="" onChange={(event) => anchor(event.target.value)}>
                <option value="">Choose a candle</option>
                {rows.map(({ date }) => <option value={date} key={date}>{date}</option>)}
              </select>
            </label>
          </div>}
          {measured && <p className="technicals-measure" role="status">
            {usd(measured.fromPrice)} to {usd(measured.toPrice)} · {change >= 0 ? "+" : "−"}{usd(Math.abs(change))} · {decimal(change / measured.fromPrice * 100)}% · {barsBetween} bars
          </p>}
          {(averages.length > 0 || priceStudies.length > 0) && <ul className="technicals-legend" aria-label="Price overlays">
            {[...averages, ...priceStudies].map(({ key, label, color, lines }) => <li key={key}>
              <span style={{ background: color || lines[0][1] }} />{label}
            </li>)}
          </ul>}
          <ChartNavigation onMove={moveViewport} onZoom={zoomViewport} onReset={resetViewport}
            drawing={Boolean(tool)} moving={width < total}>
            <PriceChart rows={rows} intraday={intraday} averages={averages} studyLines={studyLines}
              marks={visibleMarks} pending={pending} onPick={tool ? anchor : undefined}
              levels={showLevels ? levels : []} style={style} logScale={logScale}
              events={[...matches.slice(-30), ...(report?.signals || [])]} />
          </ChartNavigation>
          {marks.length > 0 && <DrawingEditor marks={marks} shown={showDrawings} onToggle={() => setShowDrawings(!showDrawings)}
            onEdit={(id, changes) => setMarks((items) => items.map((mark) => mark.id === id ? { ...mark, ...changes } : mark))}
            onRemove={(id) => setMarks((items) => items.filter((mark) => mark.id !== id))} />}
          {panels.map((panel) => <IndicatorChart key={panel.key} rows={rows} panel={panel} />)}
          <div className="performance-toolbar technicals-history">
            <span>{rows[0].date} to {last.date}{intraday ? " ET · Regular session" : ""}{aggregate ? " · Current period may be partial" : ""}{style === "heikin" ? " · Smoothed candles" : ""}</span>
            <div className="technicals-actions" role="group" aria-label="Chart history and replay">
              <button type="button" disabled={end <= width || playing} onClick={() => { moveViewport(width); setPending(null); }}>Older bars</button>
              <button type="button" disabled={!offset || playing} onClick={() => { moveViewport(-width); setPending(null); }}>Newer bars</button>
              {replay === null
                ? <button type="button" disabled={rows.length < 2} onClick={() => {
                    const start = rows[Math.max(0, rows.length - 16)];
                    setReplay(allRows.indexOf(start) + 1); resetViewport(); setPending(null);
                  }}>Start replay</button>
                : <>
                    <button type="button" disabled={replay >= allRows.length} aria-pressed={playing}
                      onClick={() => { setPlaying(!playing); resetViewport(); setPending(null); }}>
                      {playing ? "Pause replay" : "Play replay"}
                    </button>
                    <button type="button" disabled={replay <= 1 || playing} onClick={() => {
                      setReplay(replay - 1); resetViewport(); setPending(null);
                    }}>Previous candle</button>
                    <button type="button" disabled={replay >= allRows.length || playing} onClick={() => {
                      setReplay(replay + 1); resetViewport(); setPending(null);
                    }}>Next candle</button>
                    <button type="button" onClick={() => {
                      setReplay(null); resetViewport(); setPending(null); setPlaying(false);
                    }}>Exit replay</button>
                  </>}
            </div>
          </div>
          <form key={`${symbol}:${interval}`} className="technicals-anchor technicals-inline-form" onSubmit={(event) => {
            event.preventDefault();
            const replayDate = new FormData(event.currentTarget).get("replayDate");
            if (!replayDate) return;
            const start = allRows.findIndex(({ date }) => date.slice(0, 10) >= replayDate);
            if (start < 0) return;
            setReplay(start + 1);
            resetViewport();
            setPending(null);
            setPlaying(false);
          }}>
            <label className="screener-filter"><span>Replay from date</span>
              <input type="date" name="replayDate" required min={allRows[0].date.slice(0, 10)}
                max={allRows.at(-1).date.slice(0, 10)} />
            </label>
            <div className="technicals-actions"><button type="submit">Go to candle</button></div>
          </form>
        </>}
        <ComparisonPane apiUrl={apiUrl} symbol={symbol} rows={rows} interval={interval} sourceInterval={sourceInterval}
          requestJson={getJson} createRequest={registerTimeout} tickers={comparisons} setTickers={setComparisons}>
          <div className="performance-toolbar technicals-ranges" role="group" aria-label="Comparison range">
            <button type="button" aria-pressed={intraday && range === "1 session"}
              onClick={() => selectRange("1 session", "5min", true)}>1D</button>
            {DAILY_RANGES.map((option) => (
              <button type="button" key={option} aria-pressed={!intraday && range === option}
                onClick={() => selectRange(option, "daily", true)}>{option === "All" ? "Max" : option}</button>
            ))}
          </div>
        </ComparisonPane>
        {!!last && <>
          <details className="technicals-indicator-picker technicals-module">
            <summary>Strategies, profile &amp; patterns</summary>
            <div className="technicals-picker-body">
              <div className="technicals-anchor">
                <label className="screener-filter"><span>Backtest a strategy</span>
                  <select value={strategy} onChange={(event) => setStrategy(event.target.value)}>
                    <option value="">Off</option>
                    {Object.entries(STRATEGIES).map(([key, [, , label]]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label className="screener-filter"><span>Highlight candle patterns</span>
                  <select value={pattern} onChange={(event) => setPattern(event.target.value)}>
                    <option value="">Off</option><option value="doji">Doji</option>
                    <option value="engulfing">Engulfing</option><option value="hammer">Hammer shape</option>
                  </select>
                </label>
                <label className="technicals-check"><input type="checkbox" checked={profile}
                  onChange={(event) => setProfile(event.target.checked)} /> Volume profile</label>
              </div>
              {pattern && <div>
                <p className="technicals-muted">{matches.length} matches in view{matches.length > 30 ? " · 30 most recent marked" : ""}</p>
                {matches.length > 0 && <ul className="technicals-legend">{matches.slice(-6).reverse().map(({ date, name }) =>
                  <li key={date}>{date} · {name}</li>)}</ul>}
              </div>}
            </div>
          </details>
          {report && <StrategyReport report={report} />}
          {profile && <VolumeProfile rows={rows} />}
        </>}
      </ChartWorkspace>

      {!!last && <>
        <section className="performance-panel">
          <h3>Technical snapshot</h3>
          <dl className="technicals-snapshot">
            <div><dt>Close vs. 50-period SMA</dt><dd>{trend(last.sma50)}</dd></div>
            <div><dt>Close vs. 200-period SMA</dt><dd>{trend(last.sma200)}</dd></div>
            <div><dt>RSI (14)</dt><dd>{decimal(last.rsi)}</dd></div>
            <div><dt>ATR (14)</dt><dd>{usd(last.atr)}</dd></div>
            {intraday
              ? levels.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{usd(value)}</dd></div>)
              : metrics && <>
                  <div><dt>52-week high</dt><dd>{usd(metrics.high52)}</dd></div>
                  <div><dt>52-week low</dt><dd>{usd(metrics.low52)}</dd></div>
                  <div><dt>Volume vs. prior 20 sessions</dt><dd>{Number.isFinite(metrics.relativeVolume) ? decimal(metrics.relativeVolume) + "×" : "—"}</dd></div>
                </>}
          </dl>
        </section>
        <RiskPlanner key={symbol} symbol={symbol} last={last} />
      </>}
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
