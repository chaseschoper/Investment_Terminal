import { useEffect, useId, useState } from "react";
import { calculateDcfProjection } from "./dcfProjection";
import { buildRevenueFlow, revenueFlowFormatters } from "./revenueFlowModel";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const billions = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2
});
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const formatDate = (value) => Number.isFinite(Date.parse(value)) ? shortDate.format(new Date(value)) : null;
const signed = (value, format) => `${value < 0 ? "−" : value > 0 ? "+" : ""}${format(Math.abs(value))}`;

const previewCache = new Map();

function usePreviewData(apiUrl, path, refreshMs, timeoutMs = 8500) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!path) return;
    const url = apiUrl + path;
    let pending = null;
    let started = false;
    const load = async () => {
      if (pending || document.hidden) return;
      started = true;
      const cached = previewCache.get(url);
      if (cached?.expiresAt > Date.now()) {
        setResult({ url, data: cached.data });
        return;
      }
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), timeoutMs);
      try {
        const response = await fetch(url, { signal: request.signal });
        if (!response.ok) throw new Error("Preview unavailable");
        const data = await response.json();
        if (pending === request) {
          previewCache.set(url, { data, expiresAt: Date.now() + (refreshMs || 300_000) });
          setResult({ url, data });
        }
      } catch {
        if (pending === request) setResult({ url, data: null });
      } finally {
        window.clearTimeout(timeout);
        if (pending === request) pending = null;
      }
    };
    const resume = () => {
      if (refreshMs || !started) load();
    };
    load();
    document.addEventListener("visibilitychange", resume);
    const interval = refreshMs ? window.setInterval(load, refreshMs) : null;
    return () => {
      document.removeEventListener("visibilitychange", resume);
      if (interval !== null) window.clearInterval(interval);
      const request = pending;
      pending = null;
      request?.abort();
    };
  }, [apiUrl, path, refreshMs, timeoutMs]);

  return path && result?.url === apiUrl + path ? result : null;
}

function PreviewHeading({ label, company, monogram, logo, onOpen }) {
  const Heading = onOpen ? "button" : "div";
  return (
    <Heading className={`hero-preview-heading${onOpen ? " hero-preview-open" : ""}`}
      {...(onOpen ? { type: "button", onClick: onOpen, "aria-label": `Open ${label.toLowerCase()} for ${company}` } : {})}>
      <span className="hero-preview-company">
        <span className="hero-company-logo" aria-hidden="true">
          <span>{monogram}</span>
          {logo && <img src={logo} alt=""
            onLoad={(event) => event.currentTarget.parentElement?.classList.add("is-loaded")}
            onError={(event) => { event.currentTarget.hidden = true; }} />}
        </span>
        <span><small>{label}</small><strong>{company}</strong></span>
      </span>
      {onOpen && <span className="hero-preview-arrow" aria-hidden="true"><span className="external-arrow" /></span>}
    </Heading>
  );
}

function PeriodControls({ period, onSelect, label }) {
  return (
    <div className="hero-preview-controls" aria-label={label} role="group">
      <button type="button" aria-pressed={period === "annual"} onClick={() => onSelect("annual")}>Annual</button>
      <button type="button" aria-pressed={period === "quarter"} onClick={() => onSelect("quarter")}>Quarterly</button>
    </div>
  );
}

export function HomeRevenuePreview({ apiUrl, logo, onOpen }) {
  const [period, setPeriod] = useState("annual");
  const [hovered, setHovered] = useState(null);
  const [focused, setFocused] = useState(null);
  const [selected, setSelected] = useState(null);
  const result = usePreviewData(apiUrl, `/api/financial-statements/MSFT?statement=income&period=${period}&limit=5`);
  const data = result?.data;
  const values = data?.rows?.find((row) => row.key === "revenue")?.values || [];
  const points = (data?.symbol === "MSFT" ? data.periods || [] : [])
    .map((entry, index) => ({ ...entry, revenue: values[index] }))
    .filter((entry) => entry.date && Number.isFinite(entry.revenue) && entry.revenue >= 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const active = points.find(({ key }) => key === (hovered || focused || selected)) ?? points.at(-1);
  const max = Math.max(1, ...points.map(({ revenue }) => revenue));

  return (
    <article className="hero-preview-card hero-preview-revenue hero-preview-interactive">
      <PreviewHeading label="Revenue chart" company="MSFT · Microsoft" monogram="MS" logo={logo} onOpen={onOpen && (() => onOpen(period))} />
      <div className="hero-revenue-preview">
        <PeriodControls label="Revenue period" period={period} onSelect={(next) => {
          setPeriod(next);
          setHovered(null);
          setFocused(null);
          setSelected(null);
        }} />
        {active ? <>
          <div className="hero-revenue-summary">
            <b title={dollars.format(active.revenue)}>{billions.format(active.revenue)}</b>
            <em>{period === "annual" ? `FY ${active.label}` : active.label}<br />{formatDate(active.date)}</em>
          </div>
          <div className="hero-revenue-bars" aria-label="Microsoft reported revenue">
            {points.map((point) => (
              <button type="button" key={point.key} aria-pressed={selected === point.key}
                className={point.key === active.key ? "active" : ""}
                aria-label={`${point.label}, ${formatDate(point.date)}, revenue ${dollars.format(point.revenue)}`}
                onMouseEnter={() => setHovered(point.key)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setFocused(point.key)}
                onBlur={() => setFocused(null)}
                onClick={() => setSelected(point.key)}>
                <span className="hero-revenue-bar" style={{ "--revenue-height": `${point.revenue / max * 100}%` }} />
                <span>{period === "annual" ? point.label : point.label.replace(/(Q[1-4])\s+(\d{4})/, (_, quarter, year) => `${quarter} ’${year.slice(-2)}`)}</span>
              </button>
            ))}
          </div>
        </> : <p className="hero-preview-status" role="status">{result ? "Revenue is temporarily unavailable." : "Loading revenue…"}</p>}
      </div>
    </article>
  );
}

export function HomeDcfPreview({ apiUrl, logo, onOpen, allowScenario = false }) {
  const [unit, setUnit] = useState("percent");
  const [scenario, setScenario] = useState(false);
  const [discountRate, setDiscountRate] = useState(10);
  const discountId = useId();
  const result = usePreviewData(apiUrl, "/api/dcf/NVDA?view=preview", 60_000);
  const { fmpDcf, quote } = result?.data?.symbol === "NVDA" ? result.data : {};
  const inputs = usePreviewData(apiUrl, scenario ? "/api/dcf/NVDA" : null);
  const model = inputs?.data?.symbol === "NVDA" && Number.isFinite(inputs.data.inputs?.latestFreeCashFlow)
    ? calculateDcfProjection(inputs.data.inputs, { discountRate, growthRate: 8, terminalGrowthRate: 3, years: 5 })
    : null;
  const fair = scenario ? model?.fairValuePerShare : fmpDcf?.fairValue;
  const price = quote?.price;
  const gap = Number.isFinite(fair) && Number.isFinite(price) && price > 0 ? fair - price : null;
  const percent = gap === null ? null : gap / price * 100;
  const fairDate = formatDate(fmpDcf?.date);
  const quoteDate = Number.isFinite(quote?.timestamp) && quote.timestamp > 0
    ? shortDate.format(new Date(quote.timestamp * 1000)) : null;

  return (
    <article className="hero-preview-card hero-preview-dcf hero-preview-interactive">
      <PreviewHeading label="DCF calculator" company="NVDA · NVIDIA" monogram="NV" logo={logo} onOpen={onOpen} />
      <div className="hero-dcf-preview">
        {allowScenario && (
          <div className="hero-preview-controls" role="group" aria-label="DCF model">
            <button type="button" aria-pressed={!scenario} onClick={() => setScenario(false)}>Valuation</button>
            <button type="button" aria-pressed={scenario} onClick={() => setScenario(true)}>Try a scenario</button>
          </div>
        )}
        {scenario && <div className="auth-dcf-assumptions">
          <label htmlFor={discountId}>Discount rate <strong>{discountRate}%</strong></label>
          <input id={discountId} type="range" min="6" max="18" step=".5" value={discountRate}
            onChange={(event) => setDiscountRate(Number(event.target.value))} />
          <small>5 years · 8% cash flow growth · 3% terminal growth</small>
        </div>}
        {result || scenario ? <>
          <div className="hero-dcf-metrics">
            <span><small>{scenario ? "Scenario fair value" : "FMP fair value"}</small><b>{Number.isFinite(fair) ? dollars.format(fair) : "—"}</b><small>{!scenario && fairDate}</small></span>
            <span><small>Market price</small><b>{Number.isFinite(price) ? dollars.format(price) : "—"}</b><small>{quoteDate}</small></span>
          </div>
          {gap === null ? <p className="hero-preview-status" role="status">{scenario && !inputs ? "Loading model inputs…" : "Valuation comparison unavailable."}</p> : <>
            <div className="hero-dcf-track" aria-hidden="true">
              <i style={{ "--dcf-position": `${Math.max(3, Math.min(97, 50 + percent / 2))}%` }} />
            </div>
            <div className="hero-dcf-scale">
              <b>{unit === "percent" ? signed(percent, (value) => `${value.toFixed(1)}%`) : signed(gap, (value) => dollars.format(value))} vs. price</b>
              <div className="hero-preview-controls" aria-label="Valuation gap units" role="group">
                <button type="button" aria-label="Percent" aria-pressed={unit === "percent"} onClick={() => setUnit("percent")}>%</button>
                <button type="button" aria-label="Dollars per share" aria-pressed={unit === "dollars"} onClick={() => setUnit("dollars")}>$</button>
              </div>
            </div>
          </>}
        </> : <p className="hero-preview-status" role="status">Loading valuation…</p>}
      </div>
    </article>
  );
}

const incomeMetrics = [
  ["revenue", "Revenue"],
  ["grossProfit", "Gross profit"],
  ["operatingIncome", "Operating income"],
  ["netIncome", "Net income"]
];

export function HomeIncomePreview({ apiUrl, logo, onOpen }) {
  const [period, setPeriod] = useState("quarter");
  const result = usePreviewData(apiUrl, `/api/financial-statements/AAPL?statement=income&period=${period}&limit=5`);
  const data = result?.data?.symbol === "AAPL" ? result.data : null;
  const latest = data?.periods?.reduce((current, entry, index) =>
    entry.date && (!current || entry.date > current.entry.date) ? { entry, index } : current, null);
  const format = revenueFlowFormatters(latest?.entry.currency).amount;
  const rows = incomeMetrics.flatMap(([key, title]) => {
    const value = data?.rows?.find((row) => row.key === key)?.values[latest?.index];
    return Number.isFinite(value) ? [{ title, value }] : [];
  });

  return (
    <article className="hero-preview-card hero-preview-financials hero-preview-interactive">
      <PreviewHeading label="Income statement" company="AAPL · Apple" monogram="AP" logo={logo}
        onOpen={onOpen && (() => onOpen(period))} />
      <PeriodControls label="Income statement period" period={period} onSelect={setPeriod} />
      {latest && rows.length ? (
        <>
          <small className="hero-preview-period">{period === "annual" ? "FY " : ""}{latest.entry.label} · {formatDate(latest.entry.date)}</small>
          <div className="hero-financial-preview">
            {rows.map(({ title, value }) => <span key={title}><b>{title}</b><strong>{format(value)}</strong></span>)}
          </div>
        </>
      ) : <p className="hero-preview-status" role="status">{result ? "Income statement is temporarily unavailable." : "Loading income statement…"}</p>}
    </article>
  );
}

const segmentColors = ["#61c9f2", "#5eead4", "#a4a7fc", "#e6ba7c", "#92a9c2", "#c292cf"];
const breakdownLabels = { product: "Products & services", business: "Business segments", geography: "Geography" };

export function RevenueMixPreview({ apiUrl, logo }) {
  const [period, setPeriod] = useState("annual");
  const [view, setView] = useState("");
  const result = usePreviewData(apiUrl, `/api/revenue-flow/AMZN?period=${period}`, null, 14_000);
  const data = result?.data?.ticker === "AMZN" ? result.data : null;
  const latest = data?.latest;
  const breakdowns = data?.breakdowns || [];
  const breakdown = breakdowns.find(({ kind }) => kind === view) || breakdowns[0];
  const flow = latest ? buildRevenueFlow(latest, breakdown, data.directCosts, data.filingAdjustments) : null;
  const format = revenueFlowFormatters(latest?.currency).amount;
  const total = flow?.segments.reduce((sum, row) => sum + Math.abs(row.value), 0);
  const sourceId = useId();

  return (
    <article className="hero-preview-card hero-preview-interactive auth-mix-preview">
      <PreviewHeading label="How it makes money" company="AMZN · Amazon" monogram="AM" logo={logo} />
      <PeriodControls label="Revenue breakdown period" period={period} onSelect={setPeriod} />
      {latest ? (
        <>
          <small className="hero-preview-period">{latest.period} {latest.fiscalYear || latest.date.slice(0, 4)} · {formatDate(latest.date)}</small>
          {breakdown && total > 0 ? (
            <>
              <label className="auth-mix-view" htmlFor={sourceId}>Revenue by
                <select id={sourceId} value={breakdown.kind} onChange={(event) => setView(event.target.value)}>
                  {breakdowns.map(({ kind }) => <option value={kind} key={kind}>{breakdownLabels[kind]}</option>)}
                </select>
              </label>
              <div className="auth-mix-bar" aria-hidden="true">
                {flow.segments.map(({ label, value }, index) => (
                  <span key={label} style={{ flexGrow: Math.abs(value) / total, background: value < 0 ? "#fb8196" : segmentColors[index % segmentColors.length] }} />
                ))}
              </div>
              <ul className="auth-mix-list">
                {flow.segments.map(({ label, value }, index) => (
                  <li key={label}>
                    <i style={{ background: value < 0 ? "#fb8196" : segmentColors[index % segmentColors.length] }} />
                    <span>{label}</span><strong>{format(value)}</strong>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="hero-preview-status">Revenue segments are unavailable for this period.</p>}
          <div className="hero-financial-preview">
            {flow.stages.filter(({ key }) => ["revenue", "grossProfit", "netIncome"].includes(key)).map(({ key, label, value }) =>
              <span key={key}><b>{label}</b><strong>{format(value)}</strong></span>
            )}
          </div>
        </>
      ) : <p className="hero-preview-status" role="status">{result ? "Revenue breakdown is temporarily unavailable." : "Loading revenue breakdown…"}</p>}
    </article>
  );
}

const calendarWeekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const calendarDate = new Intl.DateTimeFormat("en-US", {
  weekday: "long", month: "short", day: "numeric", timeZone: "UTC"
});
const calendarCap = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1
});

function largestEarningsCompanies(events) {
  const companies = new Map();
  for (const event of events) {
    if (!event.symbol || !Number.isFinite(event.marketCap) || event.marketCap <= 0) continue;
    const name = (event.company || event.symbol).trim();
    // Prefer the main listing when the provider labels another symbol as a share class or depositary receipt.
    const issuer = name.replace(/\s+(?:(?:deposit[ao]ry|american depositary)\b.*|(?:class|series)\s+[a-z0-9-]+(?:\s+(?:common stock|shares?))?)$/i, "");
    const qualified = issuer !== name;
    const key = issuer.toLowerCase().replace(/[^a-z0-9]+/g, "") || event.symbol;
    const previous = companies.get(key);
    if (!previous || (previous.qualified && !qualified) ||
        (previous.qualified === qualified && event.marketCap > previous.event.marketCap)) {
      companies.set(key, { event, qualified });
    }
  }
  return [...companies.values()].map(({ event }) => event)
    .sort((a, b) => b.marketCap - a.marketCap || a.symbol.localeCompare(b.symbol))
    .slice(0, 5);
}

export function HomeCalendarPreview({ apiUrl, weekStart, today, getLogo, onOpen }) {
  const [selectedDate, setSelectedDate] = useState("");
  const firstDay = Date.parse(`${weekStart}T00:00:00Z`);
  const dates = Array.from({ length: 5 }, (_, index) =>
    new Date(firstDay + index * 86_400_000).toISOString().slice(0, 10));
  const date = dates.includes(selectedDate) ? selectedDate : dates.includes(today) ? today : dates[0];
  const path = `/api/calendar-events?type=earnings&start=${encodeURIComponent(weekStart)}`;
  const result = usePreviewData(apiUrl, path, 300_000, 11_000);
  const events = result?.data?.days?.find((day) => day.date === date)?.events || [];
  const biggest = largestEarningsCompanies(events);

  return (
    <article className="hero-preview-card hero-preview-calendar hero-preview-interactive">
      <button type="button" className="hero-preview-heading hero-preview-open" onClick={() => onOpen(weekStart, date)}
        aria-label="Open earnings calendar">
        <span><small>Market calendar</small><strong>Earnings by day</strong></span>
        <span className="hero-preview-arrow" aria-hidden="true"><span className="external-arrow" /></span>
      </button>
      <div className="hero-calendar-preview" role="group" aria-label="Earnings dates">
        {dates.map((day) => {
          const timestamp = new Date(`${day}T00:00:00Z`);
          return (
            <button type="button" key={day} aria-pressed={day === date} aria-label={calendarDate.format(timestamp)}
              onClick={() => setSelectedDate(day)}>
              <span>{calendarWeekday.format(timestamp)}</span>
              <strong>{timestamp.getUTCDate()}</strong>
            </button>
          );
        })}
      </div>
      <div className="hero-calendar-results" aria-live="polite">
        <small className="hero-preview-period">Largest by market cap</small>
        {biggest.length ? (
          <ol className="hero-calendar-companies">
            {biggest.map(({ symbol, company, marketCap }) => (
              <li key={symbol} title={`${company || symbol} · ${calendarCap.format(marketCap)} market cap`}>
                <span className="hero-company-logo" aria-hidden="true">
                  <span>{symbol.slice(0, 4)}</span>
                  <img src={getLogo(symbol)} alt="" onLoad={(event) => event.currentTarget.parentElement?.classList.add("is-loaded")}
                    onError={(event) => { event.currentTarget.hidden = true; }} />
                </span>
                <span>{symbol}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="hero-preview-status">{!result ? "Loading earnings…"
            : !result.data || result.data.unavailable || result.data.pending ? "Earnings are temporarily unavailable."
            : events.length ? "Market caps are unavailable for this day."
            : "No earnings are scheduled for this day."}</p>
        )}
      </div>
    </article>
  );
}
