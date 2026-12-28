import { useEffect, useState } from "react";
import ResearchImage from "./ResearchImage";
import { buildRevenueFlow, layoutRevenueFlow, revenueFlowFormatters } from "./revenueFlowModel";
import "./RevenueFlow.css";

const summaryMetrics = [
  ["revenue", "Revenue"], ["grossProfit", "Gross profit"],
  ["costOfRevenue", "Cost of revenue"], ["netIncome", "Net income"]
];
const share = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });

function FlowDiagram({ diagram, symbol }) {
  return (
    <div className="revenue-flow-diagram-scroll" tabIndex={0} role="region" aria-label="Scrollable income statement diagram">
      <svg viewBox={`0 0 ${diagram.width} ${diagram.height}`} role="img"
        aria-label={`${symbol} ${diagram.signed ? "income statement with signed values" : "revenue-to-net-income flow"}`}>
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

function RevenueFlowResults({ apiUrl, company, data }) {
  const { latest, prior, breakdown } = data;
  const flow = buildRevenueFlow(latest, breakdown);
  const fmt = revenueFlowFormatters(latest.currency);
  const diagram = layoutRevenueFlow(flow, fmt.amount);
  const periodLabel = latest.period === "FY"
    ? `FY ${latest.fiscalYear || latest.date.slice(0, 4)}`
    : `${latest.period} FY ${latest.fiscalYear || latest.date.slice(0, 4)}`;
  const metrics = summaryMetrics.filter(([key]) => Number.isFinite(latest[key]));
  const diagramTitle = diagram.signed ? "Signed income statement" : "Revenue to net income";
  const exportImage = () => ({
    title: "How It Makes Money",
    subtitle: [company.name || company.symbol, periodLabel, `Ended ${latest.date}`, latest.currency].filter(Boolean).join(" · "),
    filename: `${company.symbol}-revenue-flow-${latest.date}`,
    companies: [company],
    blocks: [
      { type: "stats", title: "Reported results", items: metrics.map(([key, label]) => [label, fmt.amount(latest[key])]) },
      { type: "revenue-flow", title: diagramTitle, diagram }
    ],
    footer: ["FMP income statement", breakdown?.source].filter(Boolean).join(" · ")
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
        <h3 id="revenue-flow-diagram-title">{diagramTitle}</h3>
        <FlowDiagram diagram={diagram} symbol={company.symbol} />
        {!breakdown && <p>Segment data is unavailable for this period. The diagram shows consolidated results.</p>}
      </section>

      <div className="revenue-flow-detail-grid">
        {flow.allSegments.length > 0 && <section>
          <h3>Revenue by source</h3>
          <dl>{flow.allSegments.map(({ label, value }, index) => (
            <div key={`${label}-${index}`}><dt>{label}</dt><dd>{fmt.amount(value)} <small>{share.format(value / latest.revenue)}</small></dd></div>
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
      </div>

      <p className="revenue-flow-source">
        FMP income statement{breakdown?.source && " · "}
        {breakdown?.url ? <a href={breakdown.url} target="_blank" rel="noreferrer">{breakdown.source} filing</a> : breakdown?.source}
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
