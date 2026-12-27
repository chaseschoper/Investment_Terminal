import "./HomeTourPreview.css";

const previewMeta = {
  fundamentals: ["Cash flow valuation", "Fair value", "Discount rate", "Terminal growth"],
  projections: ["2027–2031 Scenarios", "Revenue growth", "Net income", "Implied price"],
  market: ["Market dashboard", "Index quotes", "Gainers", "Losers"],
  funds: ["Fund exposure", "Sectors", "Countries", "Fees"],
  forex: ["Currency pairs", "Open", "Previous close", "Daily range"],
  technicals: ["Price and momentum", "Candles", "Volume", "Indicators"],
  performance: ["Growth of $10,000", "Benchmark", "Drawdown", "Return breakdown"],
  thesis: ["Thesis checklist", "Metric", "Threshold", "Status"],
  dividends: ["Dividend history", "Payout coverage", "Payment dates", "Income estimate"],
  earnings: ["Quarterly earnings", "EPS", "Revenue", "Price reaction"],
  congress: ["Trade disclosures", "Member", "Transaction", "Filing"],
  institutions: ["13F position changes", "New", "Increased", "Reduced"],
  profile: ["Account settings", "Saved research", "Mobile setup", "Policies"]
};

function PreviewBody({ preview }) {
  switch (preview) {
    case "fundamentals":
      return <div className="tour-art-dcf">
        <div><span>Free cash flow</span><i className="tour-art-dcf-step" /></div>
        <div><span>Discounted cash flows</span><i className="tour-art-dcf-step" /></div>
        <div><span>Terminal value</span><i className="tour-art-dcf-step" /></div>
        <strong>Fair value per share</strong>
      </div>;
    case "projections":
      return <div className="tour-art-scenarios">
        {[["Bull", [30, 42, 60, 75, 94]], ["Base", [30, 38, 47, 57, 68]], ["Bear", [30, 29, 33, 35, 37]]].map(([label, heights]) => (
          <div key={label}><strong>{label}</strong><div>{heights.map((height, i) => <i key={i} style={{ height: `${height}%` }} />)}</div></div>
        ))}
      </div>;
    case "market":
      return <div className="tour-art-market">
        {["S&P 500", "Nasdaq", "Dow", "Russell 2000"].map((label) => <div key={label}><strong>{label}</strong><i /></div>)}
        <span>Top gainers</span><span>Top losers</span>
      </div>;
    case "funds":
      return <div className="tour-art-funds">
        <strong>Sector allocation</strong>
        <div className="tour-art-fund-band"><i /><i /><i /><i /></div>
        {["Technology", "Financials", "Healthcare", "Other"].map((label) => <span key={label}><i />{label}</span>)}
      </div>;
    case "forex":
      return <div className="tour-art-forex">
        {[["EUR", "USD"], ["GBP", "USD"], ["USD", "JPY"]].map(([base, quote]) => (
          <div key={base}><b>{base}</b><span>⇄</span><b>{quote}</b><i /></div>
        ))}
      </div>;
    case "technicals":
      return <div className="tour-art-technicals">
        {[[23, 32], [32, 48], [45, 35], [35, 55], [54, 47], [48, 62], [62, 73], [72, 68], [68, 82]].map(([open, close], i) => (
          <div key={i} className={close < open ? "down" : ""} style={{
            "--candle-low": `${Math.min(open, close)}%`, "--candle-size": `${Math.abs(open - close)}%`,
            "--candle-volume": `${12 + i % 3 * 4 + Math.abs(open - close)}%`
          }}><i /><span /></div>
        ))}
      </div>;
    case "performance":
      return <div className="tour-art-performance">
        <strong>$10,000 starting value</strong>
        <div>{[[25, 27], [31, 29], [40, 37], [36, 34], [55, 42], [63, 48], [77, 55], [92, 59]].map(([stock, benchmark], i) => (
          <span key={i}><i style={{ height: `${stock}%` }} /><i style={{ height: `${benchmark}%` }} /></span>
        ))}</div>
        <small><b>Stock</b><b>Benchmark</b></small>
      </div>;
    case "thesis":
      return <div className="tour-art-thesis">
        {[["Revenue growth", "Above threshold", true], ["Operating margin", "Near target", true], ["Free cash flow", "Needs review", false]].map(([metric, rule, met]) => (
          <div key={metric}><i className={met ? "met" : ""} /><span><strong>{metric}</strong><small>{rule}</small></span></div>
        ))}
      </div>;
    case "dividends":
      return <div className="tour-art-dividends">
        {[["Q1", 30], ["Q2", 42], ["Q3", 64], ["Q4", 81]].map(([label, value]) => (
          <div key={label}><i style={{ width: `${value}%` }} /><b>{label}</b></div>
        ))}
      </div>;
    case "earnings":
      return <div className="tour-art-earnings">
        <div><strong>Actual</strong><span>Reported EPS</span></div>
        <div><strong>Estimate</strong><span>Consensus EPS</span></div>
        <div><strong>Next quarter</strong><span>Expected EPS and revenue</span></div>
      </div>;
    case "congress":
      return <div className="tour-art-congress">
        <strong>House & Senate filings</strong>
        <div><i /><span><b>House</b><small>Purchase disclosure</small></span></div>
        <div><i /><span><b>Senate</b><small>Sale disclosure</small></span></div>
      </div>;
    case "institutions":
      return <div className="tour-art-institutions">
        {[["New position", 52], ["Shares added", 85], ["Shares reduced", 35], ["Exited position", 68]].map(([label, width]) => (
          <div key={label}><span>{label}</span><i style={{ width: `${width}%` }} /></div>
        ))}
      </div>;
    case "profile":
      return <div className="tour-art-profile">
        <div><i className="tour-art-avatar" /><strong>Your MrktRally account</strong></div>
        <span>Account details</span><span>Install on mobile</span><span>Policies</span>
      </div>;
  }
}

export default function HomeTourPreview({ snapshot, renderFallback }) {
  if (!Object.hasOwn(previewMeta, snapshot)) return renderFallback(snapshot);
  const [title, ...labels] = previewMeta[snapshot];
  return (
    <div className={`home-tour-snapshot tour-art tour-art-${snapshot}-container`} aria-hidden="true">
      <div className="snapshot-header"><strong>{title}</strong><small>Preview</small></div>
      <div className="tour-art-body"><PreviewBody preview={snapshot} /></div>
      <div className="snapshot-chip-row">{labels.map((label) => <span key={label}>{label}</span>)}</div>
    </div>
  );
}
