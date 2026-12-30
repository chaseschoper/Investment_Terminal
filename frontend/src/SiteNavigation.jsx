import { useEffect, useRef, useState } from "react";

const groups = [
  {
    label: "Stocks",
    pages: [
      ["overview", "Stock Overview"],
      ["etfs", "ETF Overview"],
      ["technicals", "Stock Technicals"],
      ["financial-statements", "Financial Statements"],
      ["fundamental-charts", "Fundamental Charts"],
      ["projections", "Projections"],
      ["comparison", "Compare"],
      ["stock-screener", "Stock Screener"],
      ["dcf-calculator", "DCF Calculator"]
    ]
  },
  {
    label: "Research",
    pages: [
      ["performance-lab", "Performance Lab"],
      ["thesis-tracker", "Thesis Tracker"],
      ["dividend-lab", "Dividend Lab"],
      ["earnings-lab", "Earnings Lab"],
      ["institutional-holdings", "Institutional Holdings"],
      ["congressional-trades", "Congressional Trades"]
    ]
  },
  {
    label: "Markets",
    pages: [
      ["market-overview", "Market Overview"],
      ["crypto", "Crypto Center"],
      ["forex", "Forex Overview"],
      ["treasury-rates", "Treasury Rates"],
      ["earnings-calendar", "Calendar"],
      ["news", "News"]
    ]
  },
  {
    label: "Account",
    pages: [
      ["portfolio", "Portfolio"],
      ["profile", "Profile"]
    ]
  }
];

export default function SiteNavigation({ activePage, onNavigate }) {
  const [openGroup, setOpenGroup] = useState(null);
  const trigger = useRef(null);
  const nav = useRef(null);

  useEffect(() => {
    if (!openGroup) return;
    function closeOutside(event) {
      if (!nav.current?.contains(event.target)) setOpenGroup(null);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [openGroup]);

  function navigate(page) {
    trigger.current?.focus();
    setOpenGroup(null);
    onNavigate(page);
  }

  return (
    <nav ref={nav} className="section-tabs" aria-label="MrktRally pages">
      <button type="button" className={activePage === "home" ? "active" : ""}
        aria-current={activePage === "home" ? "page" : undefined} onClick={() => { setOpenGroup(null); onNavigate("home"); }}>
        Home
      </button>
      {groups.map(({ label, pages }) => {
        const isOpen = openGroup === label;
        const isActive = pages.some(([page]) => page === activePage);
        const panelId = `nav-${label.toLowerCase()}`;
        return (
          <div className="nav-group" key={label}
            onBlur={(event) => {
              if (isOpen && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpenGroup(null);
            }}
            onKeyDown={(event) => {
              if (isOpen && event.key === "Escape") {
                event.preventDefault();
                trigger.current?.focus();
                setOpenGroup(null);
              }
            }}>
            <button type="button" className={isActive ? "active" : ""}
              aria-expanded={isOpen} aria-controls={panelId}
              onClick={(event) => {
                trigger.current = event.currentTarget;
                setOpenGroup(isOpen ? null : label);
              }}>
              {label}<span className="nav-chevron" aria-hidden="true" />
            </button>
            <div className="nav-dropdown" id={panelId} hidden={!isOpen}>
              {pages.map(([page, title]) => (
                <button type="button" key={page} aria-current={page === activePage ? "page" : undefined}
                  onClick={() => navigate(page)}>
                  {title}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}
