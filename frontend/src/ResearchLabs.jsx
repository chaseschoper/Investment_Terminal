import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ResearchImage from "./ResearchImage";
import "./PerformanceLab.css";
import "./ResearchLabs.css";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const compact = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2
});
const displayNumber = (value, formatter = money) => Number.isFinite(value) ? formatter.format(value) : "—";
const percent = (value) => Number.isFinite(value) ? `${value > 0 ? "+" : ""}${value.toFixed(2)}%` : "—";
const percentTone = (value) => value > 0 ? "gain" : value < 0 ? "loss" : "";
const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
});
const dateLabel = (date) => {
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(time) ? dateFormat.format(time) : "—";
};
const frequencies = { monthly: 12, quarterly: 4, semiannual: 2, semiannually: 2, annual: 1, annually: 1 };
const regularFrequency = (row) => frequencies[row.frequency.toLowerCase().replace(/[\s-]/g, "")];
const changePercent = (current, prior) =>
  Number.isFinite(current) && Number.isFinite(prior) && prior !== 0
    ? (current - prior) / Math.abs(prior) * 100
    : null;

function buildDividendSummary(rows, asOf) {
  const past = rows.filter((row) => row.date <= asOf);
  const regular = past.filter((row) => regularFrequency(row) && row.adjusted > 0);
  const latest = regular[0];
  const frequency = latest ? regularFrequency(latest) : 0;
  const daysSince = latest ? (Date.parse(asOf) - Date.parse(latest.date)) / 86400000 : Infinity;
  const annualized = frequency && daysSince <= 2 * 365.25 / frequency && latest.amount > 0
    ? latest.amount * frequency
    : null;
  const annual = new Map();
  for (const row of past) {
    if (!(row.adjusted > 0)) continue;
    const year = row.date.slice(0, 4);
    if (Number(asOf.slice(0, 4)) - Number(year) > 4) continue;
    const item = annual.get(year) || { year, regular: 0, special: 0, other: 0 };
    const bucket = /special/i.test(row.frequency) ? "special" : regularFrequency(row) ? "regular" : "other";
    item[bucket] += row.adjusted;
    annual.set(year, item);
  }
  const changes = new Map();
  regular.forEach((row, index) => {
    const prior = regular[index + 1];
    if (prior && regularFrequency(prior) === regularFrequency(row)) {
      changes.set(row, changePercent(row.adjusted, prior.adjusted));
    }
  });
  return { latest, annualized, annual: [...annual.values()].reverse(), changes };
}

function earningsReaction(report, history) {
  const index = history.findIndex(([date]) => date >= report.date);
  if (index < 1) return null;
  const [firstDate] = history[index];
  const gap = (Date.parse(firstDate) - Date.parse(report.date)) / 86400000;
  if (gap > 4 || (Date.parse(report.date) - Date.parse(history[index - 1][0])) / 86400000 > 7) return null;
  const sameDay = firstDate === report.date;
  const timing = String(report.releaseTime || "").trim().toLowerCase();
  if (sameDay && /^(amc|after[ _-]?(market[ _-]?)?close)$/.test(timing)) {
    if (!history[index + 1]) return null;
    return { value: changePercent(history[index + 1][1], history[index][1]), from: firstDate, to: history[index + 1][0], label: "After close" };
  }
  if (!sameDay || /^(bmo|before[ _-]?(market[ _-]?)?open)$/.test(timing)) {
    return { value: changePercent(history[index][1], history[index - 1][1]), from: history[index - 1][0], to: firstDate, label: sameDay ? "Before open" : "Non-trading day" };
  }
  if (!history[index + 1]) return null;
  return { value: changePercent(history[index + 1][1], history[index - 1][1]), from: history[index - 1][0], to: history[index + 1][0] };
}

async function fetchJson(url, signal) {
  const response = await fetch(url, { signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "Data is temporarily unavailable. Try again.");
  return data;
}

export function ResearchLab({ apiUrl, kind }) {
  const dividend = kind === "dividend";
  const title = dividend ? "Dividend Lab" : "Earnings Lab";
  const [ticker, setTicker] = useState(dividend ? "COST" : "AAPL");
  const [request, setRequest] = useState(() => ({ symbol: dividend ? "COST" : "AAPL" }));
  const [result, setResult] = useState(null);
  const [validation, setValidation] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 14000);
    let active = true;
    const symbol = encodeURIComponent(request.symbol);
    const fetchData = (path) => fetchJson(apiUrl + path, controller.signal);
    const work = dividend
      ? fetchData(`/api/dividend-lab/${symbol}`)
      : Promise.all([
          fetchData(`/api/earnings-report/${symbol}?limit=16`),
          fetchData(`/api/performance-history?symbols=${symbol}&mode=price`).catch(() => null)
        ]).then(([report, prices]) => ({
          ...report,
          history: prices?.histories?.[request.symbol] || []
        }));

    work.then((data) => {
      if (active) setResult({ request, data });
    }).catch((error) => {
      if (active) setResult({ request, error: error.name === "AbortError" ? "The request timed out. Try again." : error.message });
    }).finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [apiUrl, dividend, request]);

  const current = result?.request === request ? result : null;
  return (
    <section className="performance-lab research-lab" aria-labelledby={kind + "-lab-title"}>
      <header className="financial-statement-hero comparison-hero performance-hero">
        <div>
          <span className="home-feature-label">{dividend ? "Income research" : "Quarterly results"}</span>
          <h2 id={kind + "-lab-title"}>{title}</h2>
          <p>{dividend
            ? "See how payouts have changed, what covers them, and how much income your shares could generate."
            : "Compare reported EPS and revenue with analyst estimates, then see how the stock moved around each release."}</p>
        </div>
      </header>
      <form className="financial-statement-toolbar research-lab-search" onSubmit={(event) => {
        event.preventDefault();
        const symbol = ticker.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol)) {
          setValidation("Enter a valid ticker.");
          return;
        }
        setValidation("");
        setTicker(symbol);
        setRequest({ symbol });
      }}>
        <label className="screener-filter">
          <span>{dividend ? "Stock or ETF ticker" : "Stock ticker"}</span>
          <input value={ticker} maxLength={12} onChange={(event) => setTicker(event.target.value)} autoComplete="off" />
        </label>
        <button className="stock-search-button" type="submit">Load {dividend ? "dividends" : "earnings"}</button>
        {validation && <p role="alert">{validation}</p>}
      </form>
      {!current && <p className="performance-notice" role="status">Loading {request.symbol}…</p>}
      {current?.error && <p className="performance-notice" role="status">{current.error}</p>}
      {current?.data && (dividend
        ? <DividendResults apiUrl={apiUrl} data={current.data} />
        : <EarningsResults apiUrl={apiUrl} symbol={request.symbol} data={current.data} />)}
    </section>
  );
}

function LabChart({ data, bars, formatter, label }) {
  return (
    <div className="performance-chart" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 16, bottom: 4, left: 4 }}>
          <CartesianGrid stroke="#263849" strokeDasharray="4 5" vertical={false} />
          <XAxis dataKey="label" minTickGap={14} />
          <YAxis width={76} tickFormatter={formatter} />
          <Tooltip formatter={formatter} cursor={{ fill: "rgba(103,170,255,.08)" }}
            contentStyle={{ background: "#101c29", border: "1px solid #334b62", borderRadius: 8 }} />
          <Legend />
          {bars.map(({ key, name, color, stack }) => (
            <Bar key={key} dataKey={key} name={name} fill={color} stackId={stack} isAnimationActive={false} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function DividendResults({ apiUrl, data }) {
  const [shares, setShares] = useState("100");
  const { rows, asOf, coverage, symbol } = data;
  const summary = buildDividendSummary(rows, asOf);
  if (!rows.length) return <p className="performance-notice" role="status">No dividend history was found for {symbol}.</p>;
  const financialMoney = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: /^[A-Z]{3}$/.test(coverage?.currency) ? coverage.currency : "USD",
    notation: "compact", maximumFractionDigits: 2
  });
  const coverageValue = (denominator) => {
    if (!Number.isFinite(denominator)) return "—";
    if (denominator <= 0 && coverage.paid > 0) return "Not covered";
    return denominator > 0 ? `${(coverage.paid / denominator * 100).toFixed(1)}%` : "—";
  };
  const shareCount = shares.trim() !== "" && Number(shares) >= 0 ? Number(shares) : null;

  const annualIncome = summary.annualized !== null && shareCount !== null ? summary.annualized * shareCount : null;
  const bars = [
    { key: "regular", color: "#36dfbd", label: "Regular", type: "bar", stack: "dividends" },
    { key: "special", color: "#f5bd68", label: "Special", type: "bar", stack: "dividends" },
    { key: "other", color: "#67aaff", label: "Other", type: "bar", stack: "dividends" }
  ];
  const exportDividend = () => ({
    title: "Dividend Lab", subtitle: `${symbol} · Through ${dateLabel(asOf)}`,
    filename: `${symbol}-dividend-lab`, companies: [{ symbol }],
    blocks: [
      {
        type: "stats", title: "Payout and coverage",
        items: [
          ["Latest regular payout", displayNumber(summary.latest?.amount)],
          ["Regular payout frequency", summary.latest?.frequency || "—"],
          ["Latest regular ex-date", dateLabel(summary.latest?.date)],
          ["Estimated annual income", displayNumber(annualIncome)],
          ["Shares held", shareCount ?? "—"],
          ["Common dividends paid", displayNumber(coverage?.paid, financialMoney)],
          ["Share of net income", coverageValue(coverage?.earnings)],
          ["Share of free cash flow", coverageValue(coverage?.freeCashFlow)],
          ["Coverage fiscal year end", dateLabel(coverage?.date)]
        ]
      },
      {
        type: "chart", title: "Annual dividends per share", xKey: "year", rows: summary.annual, series: bars,
        format: (value) => money.format(value)
      },
      {
        type: "table", title: "Dividend history",
        columns: ["Ex-dividend date", "Payment date", "Type", "Per share", "Split-adjusted", "Regular payout change"],
        rows: rows.slice(0, 32).map((row) => [
          dateLabel(row.date), dateLabel(row.paymentDate), row.frequency || "—", displayNumber(row.amount),
          displayNumber(row.adjusted), percent(summary.changes.get(row))
        ])
      }
    ],
    footer: "Annual chart uses split-adjusted dividends · Current year may be partial"
  });

  return (
    <>
      <div className="research-actions research-image-toolbar"><ResearchImage apiUrl={apiUrl} make={exportDividend} /></div>
      <div className="performance-summary research-lab-summary">
        <article>
          <div className="performance-symbol">{symbol} latest regular payout</div>
          <strong>{displayNumber(summary.latest?.amount)}</strong>
          <small>{summary.latest ? `${summary.latest.frequency} · Ex-date ${dateLabel(summary.latest.date)}` : "Regular payout unavailable"}</small>
        </article>
        <article>
          <div className="performance-symbol">Estimated annual income</div>
          <strong>{displayNumber(annualIncome)}</strong>
          <label className="screener-filter"><span>Shares held</span>
            <input type="number" min="0" step="any" value={shares} onChange={(event) => setShares(event.target.value)} />
          </label>
        </article>
        <article>
          <div className="performance-symbol">Annual payout coverage</div>
          <small>{coverage ? `Fiscal year ended ${dateLabel(coverage.date)}` : "Annual company statements unavailable"}</small>
          {coverage && <dl>
            <div><dt>Common dividends paid</dt><dd>{displayNumber(coverage.paid, financialMoney)}</dd></div>
            <div><dt>Share of net income</dt><dd>{coverageValue(coverage.earnings)}</dd></div>
            <div><dt>Share of free cash flow</dt><dd>{coverageValue(coverage.freeCashFlow)}</dd></div>
          </dl>}
        </article>
      </div>
      {summary.annual.length > 0 && <section className="performance-panel">
        <h3>Annual dividends per share</h3>
        <LabChart label="Annual dividends per share" formatter={(value) => money.format(value)}
          data={summary.annual.map((row) => ({ ...row, label: row.year }))}
          bars={bars.map((bar) => ({ ...bar, name: bar.label }))} />
        <p>Split-adjusted amounts grouped by ex-dividend year through {dateLabel(asOf)}. The current year may be partial.</p>
      </section>}
      <section className="performance-panel">
        <h3>Dividend history</h3>
        <div className="performance-table-wrap">
          <table>
            <thead><tr><th scope="col">Ex-dividend date</th><th scope="col">Payment date</th><th scope="col">Type</th><th scope="col">Per share</th><th scope="col">Split-adjusted</th><th scope="col">Regular payout change</th></tr></thead>
            <tbody>{rows.slice(0, 32).map((row, i) => (
              <tr key={`${row.date}-${i}`}>
                <th scope="row">{dateLabel(row.date)}</th><td>{dateLabel(row.paymentDate)}</td><td>{row.frequency || "—"}</td>
                <td>{displayNumber(row.amount)}</td><td>{displayNumber(row.adjusted)}</td>
                <td className={percentTone(summary.changes.get(row))}>{percent(summary.changes.get(row))}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function EarningsResults({ apiUrl, data, symbol }) {
  const [metric, setMetric] = useState("eps");
  const hasActual = (row) => Number.isFinite(row.epsActual) || Number.isFinite(row.revenueActual);
  const reportsFromApi = data.rows || [];
  const rows = reportsFromApi.filter(hasActual);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = reportsFromApi.find((row) => row.date >= today && !hasActual(row));
  const hasEstimate = Number.isFinite(upcoming?.epsEstimated) || Number.isFinite(upcoming?.revenueEstimated);
  const expectedDate = upcoming ? dateLabel(upcoming.date) : null;
  const formatter = metric === "eps" ? money : compact;
  const latest = rows[0];
  const chart = rows.slice(0, 8).reverse().map((row) => ({
    label: row.date.slice(0, 7),
    actual: row[metric + "Actual"],
    estimate: row[metric + "Estimated"]
  }));
  const reports = rows.map((row) => ({ row, reaction: earningsReaction(row, data.history) }));
  const exportEarnings = () => ({
    title: "Earnings Lab", subtitle: latest ? `${symbol} · Latest report ${dateLabel(latest.date)}` : symbol,
    filename: `${symbol}-earnings-lab`, companies: [{ symbol }],
    blocks: [
      ...(upcoming ? [{
        type: "stats", title: "Next-quarter consensus",
        items: [
          ["Expected report date", expectedDate],
          ["Estimated EPS", displayNumber(upcoming.epsEstimated)],
          ["Estimated revenue", displayNumber(upcoming.revenueEstimated, compact)]
        ]
      }] : []),
      ...(latest ? [{
        type: "stats", title: "Latest earnings report",
        items: [
          ["EPS surprise", percent(latest.epsSurprisePercent)], ["EPS actual", displayNumber(latest.epsActual)],
          ["EPS estimate", displayNumber(latest.epsEstimated)], ["Revenue surprise", percent(latest.revenueSurprisePercent)],
          ["Revenue actual", displayNumber(latest.revenueActual, compact)], ["Revenue estimate", displayNumber(latest.revenueEstimated, compact)]
        ]
      },
      {
        type: "chart", title: `${metric === "eps" ? "EPS" : "Revenue"} actual vs. estimate`, rows: chart,
        format: (value) => formatter.format(value),
        series: [{ key: "estimate", label: "Estimate", color: "#67aaff", type: "bar" }, { key: "actual", label: "Actual", color: "#36dfbd", type: "bar" }]
      },
      {
        type: "table", title: "Earnings reports and price moves",
        columns: ["Report date", "EPS actual", "EPS estimate", "EPS surprise", "Revenue actual", "Revenue estimate", "Revenue surprise", "Price move"],
        rows: reports.map(({ row, reaction }) => [
          dateLabel(row.date), displayNumber(row.epsActual), displayNumber(row.epsEstimated), percent(row.epsSurprisePercent),
          displayNumber(row.revenueActual, compact), displayNumber(row.revenueEstimated, compact), percent(row.revenueSurprisePercent),
          percent(reaction?.value)
        ])
      }] : [])
    ],
    footer: latest ? "Price moves use closes around the earnings release" : "Consensus estimates from Financial Modeling Prep"
  });

  return (
    <>
      {(latest || hasEstimate) && <div className="research-actions research-image-toolbar"><ResearchImage apiUrl={apiUrl} make={exportEarnings} /></div>}
      <div className="performance-summary research-lab-summary">
        <article>
          <div className="performance-symbol">{symbol} next-quarter consensus</div>
          {hasEstimate ? <>
            <strong>{displayNumber(upcoming.epsEstimated)} <small>EPS</small></strong>
            <dl><div><dt>Estimated revenue</dt><dd>{displayNumber(upcoming.revenueEstimated, compact)}</dd></div></dl>
          </> : <p>Consensus estimates unavailable</p>}
          {expectedDate && <small>Expected report {expectedDate}</small>}
        </article>
        {latest && <>
          <article><div className="performance-symbol">{symbol} latest report</div><strong>{dateLabel(latest.date)}</strong></article>
          <article><div className="performance-symbol">EPS surprise</div><strong>{percent(latest.epsSurprisePercent)}</strong><small>{displayNumber(latest.epsActual)} actual · {displayNumber(latest.epsEstimated)} estimated</small></article>
          <article><div className="performance-symbol">Revenue surprise</div><strong>{percent(latest.revenueSurprisePercent)}</strong><small>{displayNumber(latest.revenueActual, compact)} actual · {displayNumber(latest.revenueEstimated, compact)} estimated</small></article>
        </>}
      </div>
      {!latest && <p className="performance-notice" role="status">No completed earnings reports were found for {symbol}.</p>}
      {latest && <section className="performance-panel">
        <div className="performance-toolbar">
          <h3>{metric === "eps" ? "EPS" : "Revenue"} actual vs. estimate</h3>
          <div role="group" aria-label="Earnings chart metric">
            <button type="button" aria-pressed={metric === "eps"} onClick={() => setMetric("eps")}>EPS</button>
            <button type="button" aria-pressed={metric === "revenue"} onClick={() => setMetric("revenue")}>Revenue</button>
          </div>
        </div>
        {chart.some((point) => Number.isFinite(point.actual) || Number.isFinite(point.estimate))
          ? <LabChart label="Actual versus estimated earnings data" data={chart} formatter={(value) => formatter.format(value)}
              bars={[{ key: "estimate", color: "#67aaff", name: "Estimate" }, { key: "actual", color: "#36dfbd", name: "Actual" }]} />
          : <p>No {metric === "eps" ? "EPS" : "revenue"} values are available for these reports.</p>}
      </section>}
      {latest && <section className="performance-panel">
        <div className="performance-toolbar">
          <h3>Earnings reports and price moves</h3>
          <a href={`https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(symbol)}&filter_forms=8-K`}
            target="_blank" rel="noreferrer">Find SEC filings <span className="external-arrow" aria-hidden="true" /></a>
        </div>
        <div className="performance-table-wrap">
          <table>
            <thead><tr><th scope="col">Report date</th><th scope="col">EPS actual</th><th scope="col">EPS estimate</th><th scope="col">EPS surprise</th><th scope="col">Revenue actual</th><th scope="col">Revenue estimate</th><th scope="col">Revenue surprise</th><th scope="col">Price move</th></tr></thead>
            <tbody>{reports.map(({ row, reaction }) => {
              return (
                <tr key={row.date}>
                  <th scope="row">{dateLabel(row.date)}</th>
                  <td>{displayNumber(row.epsActual)}</td><td>{displayNumber(row.epsEstimated)}</td>
                  <td className={percentTone(row.epsSurprisePercent)}>{percent(row.epsSurprisePercent)}</td>
                  <td>{displayNumber(row.revenueActual, compact)}</td><td>{displayNumber(row.revenueEstimated, compact)}</td>
                  <td className={percentTone(row.revenueSurprisePercent)}>{percent(row.revenueSurprisePercent)}</td>
                  <td className={percentTone(reaction?.value)} title={reaction ? `${dateLabel(reaction.from)} to ${dateLabel(reaction.to)}` : undefined}>
                    {percent(reaction?.value)}{reaction?.label && <small>{reaction.label}</small>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </section>}
    </>
  );
}
