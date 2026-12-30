import { useEffect, useState } from "react";
import ResearchImage from "./ResearchImage";
import { buildRevenueFlow, layoutRevenueFlow, revenueFlowFormatters } from "./revenueFlowModel";
import "./RevenueFlow.css";

const summaryMetrics = [
  ["revenue", "Revenue"], ["grossProfit", "Gross profit"],
  ["costOfRevenue", "Cost of revenue"], ["netIncome", "Net income"]
];
const share = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const revenueViews = { product: "Products & services", business: "Business segments", geography: "Geography" };
const supplementalMetrics = [
  ["costAndExpenses", "Total costs and expenses"], ["depreciationAndAmortization", "Depreciation and amortization"],
  ["netInterestIncome", "Net interest income / expense"], ["ebit", "EBIT"], ["ebitda", "EBITDA"],
  ["eps", "Basic EPS"], ["epsDiluted", "Diluted EPS"]
];
const perShare = (value, currency) => new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2, maximumFractionDigits: 4, ...(/^[A-Z]{3}$/.test(currency) ? { style: "currency", currency } : {})
}).format(value);

function FlowDiagram({ diagram, symbol }) {
  return (
    <div className="revenue-flow-diagram-scroll" tabIndex={0} role="region" aria-label="Scrollable income statement diagram">
      <svg viewBox={`0 ${diagram.viewTop} ${diagram.width} ${diagram.height}`} style={{ minWidth: Math.round(diagram.width * .76) }} role="img"
        aria-label={`${symbol} ${diagram.signed ? "income statement flow with losses" : "revenue-to-net-income flow"}`}>
        {diagram.paths.map(({ d, color, opacity }, index) => <path key={index} d={d} fill={color} fillOpacity={opacity} />)}
        {diagram.rects.map(({ x, y, w, h, color }, index) => (
          <rect key={index} x={x} y={y} width={w} height={h} rx={2} fill={color} />
        ))}
        {diagram.labels.map(({ text, x, y, color, size, align }, index) => (
          <text key={index} x={x} y={y} fill={color} fontSize={size} textAnchor={align}>{text}</text>
        ))}
      </svg>
    </div>
  );
}

function FilingSource({ item }) {
  if (!item?.url) return item?.source || null;
  return <>
    <a href={item.url} target="_blank" rel="noreferrer">{item.source}</a>
    {item.priorUrl && <> (<a href={item.priorUrl} target="_blank" rel="noreferrer">Nine-month filing</a>)</>}
  </>;
}

function RevenueFlowResults({ apiUrl, company, data }) {
  const { latest, prior, directCosts, filingAdjustments } = data;
  const [view, setView] = useState("");
  const breakdowns = data.breakdowns ?? (data.breakdown ? [{ kind: "product", ...data.breakdown }] : []);
  const breakdown = breakdowns.find((row) => row.kind === view) || breakdowns[0];
  const flow = buildRevenueFlow(latest, breakdown, directCosts, filingAdjustments);
  const fmt = revenueFlowFormatters(latest.currency);
  const diagram = layoutRevenueFlow(flow, fmt.amount, fmt.signed);
  const periodLabel = latest.period === "FY"
    ? `FY ${latest.fiscalYear || latest.date.slice(0, 4)}`
    : `${latest.period} FY ${latest.fiscalYear || latest.date.slice(0, 4)}`;
  const metrics = summaryMetrics.filter(([key]) => Number.isFinite(latest[key]));
  const supplemental = supplementalMetrics.filter(([key]) => Number.isFinite(latest[key]) && latest[key] !== 0);
  const diagramTitle = flow.stages.at(-1)?.value < 0 ? "Revenue to net loss" : "Revenue to net income";
  const exportImage = () => ({
    title: "How It Makes Money",
    subtitle: [company.name || company.symbol, periodLabel, revenueViews[breakdown?.kind], latest.currency].filter(Boolean).join(" · "),
    filename: `${company.symbol}-revenue-flow-${latest.date}`,
    companies: [company],
    blocks: [
      { type: "stats", title: "Reported results", items: metrics.map(([key, label]) => [label, fmt.amount(latest[key])]) },
      { type: "revenue-flow", title: diagramTitle, diagram }
    ],
    footer: [...new Set(["FMP income statement", breakdown?.source, directCosts?.source, filingAdjustments?.source].filter(Boolean))].join(" · ")
  });

  return (
    <>
      <div className="revenue-flow-period">
        <div><strong>{periodLabel}</strong><span>Ended {latest.date}{latest.currency ? ` · ${latest.currency}` : ""}</span></div>
        <ResearchImage apiUrl={apiUrl} make={exportImage} />
      </div>
      <dl className="revenue-flow-kpis">
        {metrics.map(([key, label]) => {
          const change = fmt.change(latest[key], prior?.[key]);
          return <div key={key}>
            <dt>{label}</dt><dd>{fmt.amount(latest[key])}</dd>
            {change && <small>{change} YoY</small>}
          </div>;
        })}
      </dl>

      <section className="revenue-flow-figure" aria-labelledby="revenue-flow-diagram-title">
        <div className="revenue-flow-figure-header">
          <h3 id="revenue-flow-diagram-title">{diagramTitle}</h3>
          <div className="revenue-flow-period-controls" role="group" aria-label="Revenue breakdown">
            {Object.entries(revenueViews).map(([kind, label]) => {
              const available = breakdowns.some((item) => item.kind === kind);
              return <button type="button" key={kind} aria-pressed={breakdown?.kind === kind} disabled={!available}
                title={available ? undefined : `${label} is unavailable for this reporting period`}
                onClick={() => setView(kind)}>{label}</button>;
            })}
          </div>
        </div>
        <FlowDiagram diagram={diagram} symbol={company.symbol} />
        {diagram.signed && <p>Subtotals below the zero line are losses. Each branch connects to the costs or adjustments behind the change.</p>}
        {!breakdown && <p>Segment data is unavailable for this period. The diagram shows consolidated results.</p>}
        {breakdown?.note && <p>{breakdown.note}</p>}
      </section>

      <div className="revenue-flow-detail-grid">
        {flow.allSegments.length > 0 && <section>
          <h3>{revenueViews[breakdown?.kind] || "Revenue by source"}</h3>
          <dl>{flow.allSegments.map(({ label, value }, index) => (
            <div key={`${label}-${index}`}>
              <dt>{label}<span className={`revenue-flow-share${value < 0 ? " deduction" : ""}`}
                style={{ "--share": `${Math.min(100, Math.abs(value / latest.revenue) * 100)}%` }} aria-hidden="true" /></dt>
              <dd>{fmt.amount(value)} <small>{share.format(value / latest.revenue)}</small></dd>
            </div>
          ))}</dl>
        </section>}
        <section>
          <h3>Income statement breakdown</h3>
          {flow.stages.map((stage, index) => (
            <div className="revenue-flow-step" key={stage.key}>
              <dl>
                {(flow.bridges[index - 1]?.adjustments || []).map(({ label, value }) => (
                  <div key={label}><dt>{label}</dt><dd className={value < 0 ? "flow-deduction" : "flow-addition"}>{fmt.signed(value)}</dd></div>
                ))}
                <div className="revenue-flow-subtotal"><dt>{stage.label}</dt><dd>{fmt.amount(stage.value)}</dd></div>
              </dl>
            </div>
          ))}
        </section>
        {supplemental.length > 0 && <section>
          <h3>Other reported figures</h3>
          <p>Reference figures from the income statement. They are already reflected in the totals where applicable.</p>
          <dl>{supplemental.map(([key, label]) => <div key={key}><dt>{label}</dt>
            <dd>{key.startsWith("eps") ? perShare(latest[key], latest.currency) : fmt.amount(latest[key])}</dd>
          </div>)}</dl>
        </section>}
      </div>

      <p className="revenue-flow-source">
        FMP income statement
        {breakdown?.source && <> · <FilingSource item={breakdown} /></>}
        {directCosts?.source && directCosts.url !== breakdown?.url && <> · Direct costs from <FilingSource item={directCosts} /></>}
        {filingAdjustments?.source && filingAdjustments.url !== breakdown?.url && filingAdjustments.url !== directCosts?.url &&
          <> · Filing details from <FilingSource item={filingAdjustments} /></>}
      </p>
    </>
  );
}

export default function RevenueFlow({ apiUrl, company }) {
  const [period, setPeriod] = useState("quarter");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null);
  const symbol = company.symbol;
  const requestKey = `${symbol}:${period}:${retry}`;
  const current = result?.key === requestKey ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => controller.abort(), 14000);
    const load = async () => {
      try {
        const response = await fetch(`${apiUrl}/api/revenue-flow/${encodeURIComponent(symbol)}?period=${period}`, { signal: controller.signal });
        if (!response.ok) throw new Error("Income statement data is temporarily unavailable.");
        const data = await response.json();
        if (data.ticker !== symbol) throw new Error("Income statement data is temporarily unavailable.");
        if (active) setResult({ key: requestKey, data });
      } catch (error) {
        if (active) setResult({ key: requestKey, error: error.name === "AbortError" ? "The request timed out." : "Income statement data is temporarily unavailable." });
      } finally {
        window.clearTimeout(timer);
      }
    };
    load();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [apiUrl, period, requestKey, symbol]);

  return (
    <section className="revenue-flow section-anchor" id="revenue-flow" aria-labelledby="revenue-flow-title">
      <header className="revenue-flow-header">
        <div>
          <span className="home-feature-label">{symbol} · {company.name || "Income statement"}</span>
          <h2 id="revenue-flow-title">How It Makes Money</h2>
        </div>
        <div className="revenue-flow-period-controls" role="group" aria-label="Income statement period">
          <button type="button" aria-pressed={period === "quarter"} onClick={() => { if (period !== "quarter") { setResult(null); setPeriod("quarter"); } }}>Quarterly</button>
          <button type="button" aria-pressed={period === "annual"} onClick={() => { if (period !== "annual") { setResult(null); setPeriod("annual"); } }}>Annual</button>
        </div>
      </header>
      {!current && <p className="revenue-flow-status" role="status">Loading {symbol} income statement…</p>}
      {current?.error && <div className="revenue-flow-status" role="status">{current.error}
        <button className="research-button" type="button" onClick={() => setRetry((value) => value + 1)}>Try again</button>
      </div>}
      {current?.data && (current.data.latest
        ? <RevenueFlowResults apiUrl={apiUrl} company={company} data={current.data} />
        : <p className="revenue-flow-status" role="status">No {period === "quarter" ? "quarterly" : "annual"} income statement was found for {symbol}.</p>)}
    </section>
  );
}
