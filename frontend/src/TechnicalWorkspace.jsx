import { useEffect, useRef, useState } from "react";
import {
  Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import { aggregateCandles, comparePriceHistory, visibleVolumeProfile } from "./TechnicalStudies.js";

const COLORS = ["#67e8f9", "#f5bf70", "#c4a9ff", "#fb97a9"];
const PRIMARY = "#36d6a5";
const percent = (value) => `${value > 0 ? "+" : ""}${value.toFixed(2)}%`;
const currency = (value) => "$" + value.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const tooltipStyle = { background: "#101c29", border: "1px solid #334b62" };
const studyCache = new Map();

function cachedStudy(url) {
  const cached = studyCache.get(url);
  return cached?.expiresAt > Date.now() ? cached.result : null;
}

function useStudyData(url, requestJson, createRequest) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!url || cachedStudy(url)) return undefined;
    const request = createRequest(8500);
    let active = true;
    requestJson(url, request.signal)
      .then((data) => {
        if (!active) return;
        const next = { url, data };
        const ttl = url.includes("/api/financial-statements/") ? 300000 : 60000;
        studyCache.delete(url);
        studyCache.set(url, { result: next, expiresAt: Date.now() + ttl });
        if (studyCache.size > 24) studyCache.delete(studyCache.keys().next().value);
        setResult(next);
      })
      .catch(() => { if (active) setResult({ url, error: true }); })
      .finally(request.stop);
    return () => { active = false; request.cancel(); };
  }, [url, requestJson, createRequest]);
  return result?.url === url ? result : cachedStudy(url);
}

export function ChartNavigation({ children, onMove, onZoom, onReset, drawing, moving }) {
  const chart = useRef(null);
  const drag = useRef(null);
  const suppressClick = useRef(false);
  useEffect(() => {
    const element = chart.current;
    const wheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (!event.deltaY) return;
      const bounds = element.getBoundingClientRect();
      const anchor = Math.max(0, Math.min(1, (event.clientX - bounds.left - 73) / Math.max(1, bounds.width - 85)));
      onZoom(event.deltaY < 0 ? 0.78 : 1.28, anchor);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [onZoom]);

  return <div ref={chart} className={`technicals-navigation${drawing ? " is-drawing" : ""}`}
    role="group" aria-label="Interactive price chart" tabIndex={0}
    onKeyDown={(event) => {
      if (event.target !== event.currentTarget) return;
      if (event.key === "+" || event.key === "=") onZoom(0.7, 0.5);
      else if (event.key === "-") onZoom(1.45, 0.5);
      else if (event.key === "ArrowLeft" || event.key === "ArrowRight") onMove(event.key === "ArrowLeft" ? 10 : -10);
      else if (event.key === "Home") onReset();
      else return;
      event.preventDefault();
    }}
    onPointerDown={(event) => {
      suppressClick.current = false;
      if (drawing || !moving || event.button !== 0 || !event.isPrimary) return;
      drag.current = { x: event.clientX, y: event.clientY, id: event.pointerId, moved: false };
    }}
    onPointerMove={(event) => {
      const start = drag.current;
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x;
      if (!start.moved && (Math.abs(dx) < 7 || Math.abs(dx) <= Math.abs(event.clientY - start.y))) return;
      const step = Math.trunc(dx / 5);
      if (step === 0) return;
      if (!start.moved) {
        event.currentTarget.setPointerCapture(event.pointerId);
        start.moved = true;
        suppressClick.current = true;
      }
      start.x += step * 5;
      onMove(step);
    }}
    onPointerUp={() => { drag.current = null; }}
    onPointerCancel={() => { drag.current = null; }}
    onPointerLeave={() => { if (!drag.current?.moved) drag.current = null; }}
    onClickCapture={(event) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      event.stopPropagation();
    }}>
    {children}
  </div>;
}

function ComparisonLoader({ symbol, interval, sourceInterval, apiUrl, requestJson, createRequest, onResult }) {
  const url = `${apiUrl}/api/technical-candles/${encodeURIComponent(symbol)}?interval=${sourceInterval}`;
  const result = useStudyData(url, requestJson, createRequest);
  useEffect(() => {
    if (!result) return;
    const data = aggregateCandles(result.data?.candles || [], interval);
    onResult((current) => ({ ...current, [symbol]: { interval, apiUrl, candles: data, error: result.error || !data.length } }));
  }, [apiUrl, interval, onResult, result, symbol]);
  return null;
}

export function ComparisonPane({ apiUrl, symbol, rows, interval, sourceInterval, requestJson, createRequest, tickers, setTickers }) {
  const [input, setInput] = useState("");
  const [message, setMessage] = useState("");
  const [data, setData] = useState({});
  const entries = tickers.filter((ticker) => ticker !== symbol).map((ticker, index) => {
    const result = data[ticker];
    const current = result?.interval === interval && result.apiUrl === apiUrl ? result : null;
    return { symbol: ticker, color: COLORS[index], ...current };
  });
  const { rows: compared, symbols: matched } = comparePriceHistory(rows, entries.filter(({ candles }) => candles?.length));
  return <section className="technicals-module">
    <form className="technicals-anchor" onSubmit={(event) => {
      event.preventDefault();
      const requested = input.trim().toUpperCase().split(/[\s,]+/).filter(Boolean);
      if (!requested.length || !requested.every((ticker) => /^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(ticker))) {
        setMessage("Enter stock or ETF tickers separated by commas.");
        return;
      }
      const next = [...new Set([...tickers, ...requested])].filter((ticker) => ticker !== symbol);
      if (next.length > COLORS.length) {
        setMessage("You can compare up to four additional symbols.");
        return;
      }
      setTickers(next);
      setInput("");
      setMessage("");
    }}>
      <label className="screener-filter"><span>Compare stocks and ETFs</span>
        <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="SPY, QQQ, AMD" maxLength={60} />
      </label>
      <div className="technicals-actions"><button type="submit">Add symbols</button></div>
    </form>
    {message && <p className="technicals-muted" role="status">{message}</p>}
    {entries.length > 0 && <ul className="technicals-symbols" aria-label="Comparison symbols">
      {entries.map((entry) => <li key={entry.symbol}>
        <ComparisonLoader symbol={entry.symbol} apiUrl={apiUrl} interval={interval} sourceInterval={sourceInterval}
          requestJson={requestJson} createRequest={createRequest} onResult={setData} />
        <span style={{ color: entry.color }}><strong>{entry.symbol}</strong></span>
        {entry.error ? <small>Unavailable for this interval</small>
          : !entry.candles ? <small>Loading…</small>
            : !matched.includes(entry.symbol) ? <small>No shared bars in view</small> : null}
        <button type="button" aria-label={`Remove ${entry.symbol} comparison`} onClick={() => {
          setTickers((current) => current.filter((ticker) => ticker !== entry.symbol));
          setData((current) => Object.fromEntries(Object.entries(current).filter(([ticker]) => ticker !== entry.symbol)));
        }}>Remove</button>
      </li>)}
    </ul>}
    {compared.length > 0 && <ReturnChart title="Price comparison" rows={compared} lines={[
      ["primary", symbol, PRIMARY],
      ...entries.filter((entry) => matched.includes(entry.symbol)).map((entry) => [
        (row) => row.comparisons[entry.symbol], entry.symbol, entry.color
      ])
    ]} comparison />}
  </section>;
}

function ReturnChart({ title, rows, lines, comparison }) {
  return <section className="technicals-indicator">
    <h4>{title}</h4>
    {comparison && <p className="technicals-muted">Price change since the first shared bar in view. Distributions are excluded.</p>}
    <ul className="technicals-legend">{lines.map(([, label, color]) => <li key={label}>
      <span style={{ background: color }} />{label}
    </li>)}</ul>
    <div className="technicals-study-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} syncId="technicals" syncMethod="value" margin={{ top: 8, right: 12, bottom: 0, left: 2 }}>
          <CartesianGrid vertical={false} stroke="#263849" strokeDasharray="4 5" />
          <XAxis dataKey="date" scale="band" minTickGap={35} tickFormatter={(date) => date.includes(" ") ? date.slice(5) : date} />
          <YAxis width={73} tickFormatter={(value) => `${value}%`} />
          <ReferenceLine y={0} stroke="#7089a3" strokeDasharray="4 4" />
          <Tooltip formatter={percent} contentStyle={tooltipStyle} />
          {lines.map(([key, name, color]) => <Line key={name} dataKey={key} name={name} stroke={color} strokeWidth={2}
            dot={rows.length === 1} isAnimationActive={false} />)}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  </section>;
}

export function StrategyReport({ report }) {
  const latest = report.equity.at(-1);
  return <section className="technicals-module">
    <ReturnChart title="Strategy versus buy and hold" rows={report.equity}
      lines={[["strategy", "Strategy", PRIMARY], ["hold", "Buy and hold", COLORS[0]]]} />
    <dl className="technicals-snapshot">
      <div><dt>Strategy return</dt><dd>{percent(latest.strategy)}</dd></div>
      <div><dt>Buy and hold</dt><dd>{percent(latest.hold)}</dd></div>
      <div><dt>Max drawdown at close</dt><dd>{percent(report.drawdown)}</dd></div>
      <div><dt>Closed trades</dt><dd>{report.trades}</dd></div>
    </dl>
    <p className="technicals-muted">Long-only simulation on visible bars. Signals use completed candles, with fills at the next open. Excludes fees, slippage, and dividends.</p>
  </section>;
}

export function VolumeProfile({ rows }) {
  const profile = visibleVolumeProfile(rows);
  const max = Math.max(...profile.map(({ volume }) => volume));
  return <section className="technicals-module">
    <h4>Visible-range volume profile</h4>
    <p className="technicals-muted">Estimated by grouping each bar’s volume at its closing price.</p>
    {profile.length > 0 ? <ul className="technicals-profile">{profile.map(({ low, high, volume }) =>
      <li key={low}><span>{currency(low)}–{currency(high)}</span>
        <meter min={0} max={max} value={volume} aria-label={`Volume from ${currency(low)} to ${currency(high)}`} />
        <strong>{compact.format(volume)}</strong></li>)}</ul> : <p>Volume is unavailable for these bars.</p>}
  </section>;
}

const FUNDAMENTALS = [
  ["income", "revenue", "Revenue"],
  ["income", "grossProfit", "Gross profit"],
  ["income", "operatingIncome", "Operating income"],
  ["income", "netIncome", "Net income"],
  ["income", "epsDiluted", "Diluted EPS", true],
  ["income", "ebitda", "EBITDA"],
  ["balance", "cashAndCashEquivalents", "Cash and equivalents"],
  ["balance", "totalAssets", "Total assets"],
  ["balance", "totalDebt", "Total debt"],
  ["balance", "netDebt", "Net debt"],
  ["cashflow", "operatingCashFlow", "Operating cash flow"],
  ["cashflow", "freeCashFlow", "Free cash flow"],
  ["cashflow", "capitalExpenditure", "Capital expenditures"]
];

function StatementChart({ apiUrl, symbol, period, metric, rows, requestJson, createRequest }) {
  const [statement, key, label, perShare] = metric;
  const [retry, setRetry] = useState(0);
  const sourcePeriod = period === "annual" ? "annual" : "quarter";
  const url = `${apiUrl}/api/financial-statements/${encodeURIComponent(symbol)}?statement=${statement}&period=${sourcePeriod}&limit=${sourcePeriod === "quarter" ? 24 : 8}&retry=${retry}`;
  const result = useStudyData(url, requestJson, createRequest);
  if (!result) return <p className="technicals-muted" role="status">Loading {symbol} fundamentals…</p>;
  if (result.error) return <div className="technicals-actions">
    <p role="status">Couldn’t load {symbol} fundamentals.</p>
    <button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button>
  </div>;
  const values = result.data.rows?.find((item) => item.key === key)?.values || [];
  const firstDate = rows[0]?.date.slice(0, 10);
  const lastDate = rows.at(-1)?.date.slice(0, 10);
  const fiscalRows = (result.data.periods || []).map(({ date, currency: unit }, index) => ({
    date, unit, value: values[index]
  })).filter(({ date }) => date).sort((a, b) => a.date.localeCompare(b.date));
  const plotted = (period === "ttm" ? fiscalRows.flatMap((row, index) => {
    if (index < 3) return [];
    const quarters = fiscalRows.slice(index - 3, index + 1);
    if (!quarters.every(({ value, unit }, i) => {
      const gap = i ? (Date.parse(quarters[i].date) - Date.parse(quarters[i - 1].date)) / 86400000 : 90;
      return unit === row.unit && Number.isFinite(value) && gap >= 60 && gap <= 120;
    })) return [];
    return [{ ...row, value: quarters.reduce((sum, quarter) => sum + quarter.value, 0) }];
  }) : fiscalRows).filter(({ date, value }) => date >= firstDate && date <= lastDate && Number.isFinite(value));
  const units = [...new Set(plotted.map(({ unit }) => unit))];
  const format = (value) => perShare ? value.toFixed(2) : compact.format(value);
  return <section className="technicals-indicator">
    <h4>{symbol} · {label}{units.length === 1 && units[0] ? ` · ${units[0]}` : ""}</h4>
    <p className="technicals-muted">{period === "ttm" ? "Trailing four quarters, shown at the most recent fiscal quarter end."
      : "Fiscal period ends within the visible chart dates."}</p>
    {!plotted.length ? <p>No {label.toLowerCase()} data in this view. Try a wider date range or change the reporting period.</p>
      : units.filter(Boolean).length > 1 ? <p>This view contains multiple reporting currencies. Narrow the chart dates to compare like values.</p>
        : <div className="technicals-study-chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={plotted} margin={{ top: 8, right: 12, bottom: 0, left: 2 }}>
              <CartesianGrid vertical={false} stroke="#263849" strokeDasharray="4 5" />
              <XAxis dataKey="date" minTickGap={25} />
              <YAxis width={73} tickFormatter={format} />
              <Tooltip formatter={format} contentStyle={tooltipStyle} />
              <Bar dataKey="value" name={label} fill="#67c5d1" isAnimationActive={false} maxBarSize={45} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>}
  </section>;
}

export function FundamentalsPane({ apiUrl, symbol, rows, requestJson, createRequest, settings, onChange }) {
  const { metricKey, period } = settings;
  const metric = FUNDAMENTALS.find(([, key]) => key === metricKey);
  const canUseTtm = metric && metric[0] !== "balance" && !metric[3];
  const displayPeriod = period === "ttm" && !canUseTtm ? "quarter" : period;
  return <section className="technicals-module">
    <div className="technicals-anchor">
      <label className="screener-filter"><span>Add company fundamentals</span>
        <select value={metricKey} onChange={(event) => onChange({ metricKey: event.target.value, period })}>
          <option value="">Off</option>
          {FUNDAMENTALS.map(([, key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      {metric && <label className="screener-filter"><span>Reporting period</span>
        <select value={displayPeriod} onChange={(event) => onChange({ metricKey, period: event.target.value })}>
          <option value="quarter">Quarterly</option><option value="annual">Annual</option>
          {canUseTtm && <option value="ttm">Trailing 12 months</option>}
        </select>
      </label>}
    </div>
    {metric && <StatementChart apiUrl={apiUrl} symbol={symbol} period={displayPeriod} metric={metric} rows={rows}
      requestJson={requestJson} createRequest={createRequest} />}
  </section>;
}
