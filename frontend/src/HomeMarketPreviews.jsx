import { useEffect, useState } from "react";

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const billions = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2
});
const shortDate = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const formatDate = (value) => Number.isFinite(Date.parse(value)) ? shortDate.format(new Date(value)) : null;
const signed = (value, format) => `${value < 0 ? "−" : value > 0 ? "+" : ""}${format(Math.abs(value))}`;

function usePreviewData(apiUrl, path, refreshMs) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    let pending = null;
    let started = false;
    const load = async () => {
      if (pending || document.hidden) return;
      started = true;
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), 8500);
      try {
        const response = await fetch(apiUrl + path, { signal: request.signal });
        if (!response.ok) throw new Error("Preview unavailable");
        const data = await response.json();
        if (pending === request) setResult({ path, data });
      } catch {
        if (pending === request) setResult({ path, data: null });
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
  }, [apiUrl, path, refreshMs]);

  return result?.path === path ? result : null;
}

function PreviewHeading({ label, company, monogram, logo, onOpen }) {
  return (
    <button type="button" className="hero-preview-heading hero-preview-open" onClick={onOpen}
      aria-label={`Open ${label.toLowerCase()} for ${company}`}>
      <span className="hero-preview-company">
        <span className="hero-company-logo" aria-hidden="true">
          <span>{monogram}</span>
          {logo && <img src={logo} alt="" onLoad={(event) => event.currentTarget.parentElement?.classList.add("is-loaded")} />}
        </span>
        <span><small>{label}</small><strong>{company}</strong></span>
      </span>
      <span className="hero-preview-arrow" aria-hidden="true"><span className="external-arrow" /></span>
    </button>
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
      <PreviewHeading label="Revenue chart" company="MSFT · Microsoft" monogram="MS" logo={logo} onOpen={() => onOpen(period)} />
      <div className="hero-revenue-preview">
        <div className="hero-preview-controls" aria-label="Revenue period" role="group">
          {[["annual", "Annual"], ["quarter", "Quarterly"]].map(([id, label]) => (
            <button key={id} type="button" aria-pressed={period === id} onClick={() => {
              setPeriod(id);
              setHovered(null);
              setFocused(null);
              setSelected(null);
            }}>{label}</button>
          ))}
        </div>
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

export function HomeDcfPreview({ apiUrl, logo, onOpen }) {
  const [unit, setUnit] = useState("percent");
  const result = usePreviewData(apiUrl, "/api/dcf/NVDA?view=preview", 60_000);
  const { fmpDcf, quote } = result?.data?.symbol === "NVDA" ? result.data : {};
  const fair = fmpDcf?.fairValue;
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
        {result ? <>
          <div className="hero-dcf-metrics">
            <span><small>FMP fair value</small><b>{Number.isFinite(fair) ? dollars.format(fair) : "—"}</b><small>{fairDate}</small></span>
            <span><small>Market price</small><b>{Number.isFinite(price) ? dollars.format(price) : "—"}</b><small>{quoteDate}</small></span>
          </div>
          {gap === null ? <p className="hero-preview-status" role="status">Valuation comparison unavailable.</p> : <>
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
