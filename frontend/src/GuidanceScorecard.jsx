import { useState } from "react";
import { GUIDANCE } from "./guidanceData";

const formatDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const formatRevenue = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const dollars = (number) => "$" + formatRevenue.format(number) + "B";
const range = (low, high) => `${dollars(low)} – ${dollars(high)}`;
const dateLabel = (date) => formatDate.format(new Date(date + "T00:00:00Z"));
const outcome = (actual, low, high) => actual > high ? "Above range" : actual < low ? "Below range" : "Within range";

function GuidancePeriod({ period, forecasts, actual }) {
  const [, low, high] = forecasts[0];
  const [, finalLow, finalHigh] = forecasts.at(-1);
  const baseline = actual ? outcome(actual[1], low, high) : "Result pending";
  const final = actual ? outcome(actual[1], finalLow, finalHigh) : "";
  return <article className="research-card guidance-period">
    <div className="research-card-heading">
      <h4>{period}</h4>
      <span className={final === "Above range" ? "gain" : final === "Below range" ? "loss" : "research-muted"}>
        {final || baseline}
      </span>
    </div>
    <dl className="research-details">
      <div><dt>Original guidance</dt><dd>{range(low, high)}</dd></div>
      {forecasts.length > 1 && <div><dt>Latest guidance</dt><dd>{range(finalLow, finalHigh)}</dd></div>}
      <div><dt>Reported revenue</dt><dd>{actual ? dollars(actual[1]) : "Pending"}</dd></div>
      {actual && forecasts.length > 1 && <div><dt>Against original</dt><dd>{baseline}</dd></div>}
    </dl>
    <details className="research-method">
      <summary>{forecasts.length > 1 ? "Revision history and sources" : "Release sources"}</summary>
      <ol className="guidance-timeline">
        {forecasts.map(([date, lower, upper, url], index) => <li key={date}>
          <span>{dateLabel(date)} · {index ? "Revision" : "Original"}</span>
          <a href={url} target="_blank" rel="noopener noreferrer">{range(lower, upper)}</a>
        </li>)}
        {actual && <li>
          <span>{dateLabel(actual[0])} · Reported</span>
          <a href={actual[2]} target="_blank" rel="noopener noreferrer">{dollars(actual[1])}</a>
        </li>}
      </ol>
    </details>
  </article>;
}

export default function GuidanceScorecard() {
  const [symbol, setSymbol] = useState("NVDA");
  const { company, periods } = GUIDANCE[symbol];
  const resolved = periods.filter(({ actual }) => actual);
  const above = resolved.filter(({ actual, forecasts }) => actual[1] > forecasts.at(-1)[2]).length;
  const within = resolved.filter(({ actual, forecasts }) => outcome(actual[1], ...forecasts.at(-1).slice(1, 3)) === "Within range").length;
  return <section className="performance-lab" aria-labelledby="guidance-title">
    <header className="financial-statement-hero comparison-hero performance-hero">
      <div><h2 id="guidance-title">Guidance Scorecard</h2>
        <p>Compare management’s revenue outlook and revisions with what the company reported.</p>
      </div>
    </header>
    <section className="performance-panel" aria-labelledby="guidance-company">
      <div className="research-result-header guidance-header">
        <div><h3 id="guidance-company">{company}</h3><p>Curated revenue guidance from company releases · USD</p></div>
        <div className="research-actions" role="group" aria-label="Covered companies">
          {Object.keys(GUIDANCE).map((ticker) => <button className="research-button" key={ticker} type="button"
            aria-pressed={ticker === symbol} onClick={() => setSymbol(ticker)}>{ticker}</button>)}
        </div>
      </div>
      <dl className="guidance-counts" aria-label="Reported periods versus latest guidance">
        <div><dt>Above latest range</dt><dd className="gain">{above}</dd></div>
        <div><dt>Within latest range</dt><dd>{within}</dd></div>
        <div><dt>Below latest range</dt><dd className="loss">{resolved.length - above - within}</dd></div>
      </dl>
      <div className="guidance-grid">{periods.map((item) => <GuidancePeriod key={item.period} {...item} />)}</div>
    </section>
  </section>;
}
