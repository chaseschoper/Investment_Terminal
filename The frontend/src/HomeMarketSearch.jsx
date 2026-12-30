import axios from "axios";
import { useEffect, useId, useState } from "react";

const assetLabels = { stock: "Stock", etf: "ETF", fund: "Fund", crypto: "Crypto", forex: "Forex" };
const searchSources = [
  { endpoint: "search-stocks", type: "stock", params: { includeFunds: true } },
  { endpoint: "crypto-search", type: "crypto" },
  { endpoint: "forex-search", type: "forex" }
];

function rankResult(item, query) {
  const compact = (value) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const symbol = compact(item.symbol);
  const term = compact(query);
  const name = compact(item.name || "");
  if (symbol === term) return 0;
  if (name === term || (item.type === "crypto" && name === `${term}USD`)) return 1;
  if (item.type === "crypto" && symbol === `${term}USD`) return 2;
  if (symbol.startsWith(term) || name.startsWith(term)) return 2;
  return 3;
}

export default function HomeMarketSearch({ apiUrl, renderLogo, onSelect }) {
  const listId = useId();
  const [input, setInput] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [search, setSearch] = useState(null);
  const query = input.trim().slice(0, 60);
  const canSearch = /[a-z0-9]/i.test(query);

  useEffect(() => {
    if (!isOpen || !canSearch) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const responses = await Promise.allSettled(searchSources.map(async ({ endpoint, type, params }) => {
        const { data } = await axios.get(`${apiUrl}/api/${endpoint}`, {
          params: { q: query, ...params },
          signal: controller.signal,
          timeout: 5000
        });
        return (data?.results || []).filter((item) => item.symbol).slice(0, 5).map((item) => ({
          ...item,
          type: type === "stock" ? (item.isEtf ? "etf" : item.isFund ? "fund" : "stock") : type
        }));
      }));
      if (controller.signal.aborted) return;
      const results = responses
        .flatMap((response) => response.status === "fulfilled" ? response.value : [])
        .sort((a, b) => rankResult(a, query) - rankResult(b, query));
      setSearch({ query, results, failed: responses.some((response) => response.status === "rejected") });
      setActiveIndex(-1);
    }, 225);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiUrl, canSearch, isOpen, query]);

  const showResults = isOpen && canSearch;
  const currentSearch = search?.query === query ? search : null;
  const results = currentSearch?.results || [];
  const selected = results[activeIndex];
  const status = !currentSearch ? "Searching markets…"
    : currentSearch.failed ? "Some market results are unavailable. Try again shortly."
    : !results.length ? "No matches. Try another name or ticker." : "";

  function handleKeyDown(event) {
    if (event.key === "Escape" && isOpen) {
      event.preventDefault();
      setIsOpen(false);
      setActiveIndex(-1);
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    setIsOpen(true);
    if (!results.length) return;
    const step = event.key === "ArrowDown" ? 1 : -1;
    const nextIndex = activeIndex === -1 && step === -1
      ? results.length - 1 : (activeIndex + step + results.length) % results.length;
    setActiveIndex(nextIndex);
    document.getElementById(`${listId}-${nextIndex}`)?.scrollIntoView({ block: "nearest" });
  }

  return (
    <form className="home-market-search" role="search" aria-label="Market search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setIsOpen(false);
          setActiveIndex(-1);
        }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (showResults && (selected || results[0])) onSelect(selected || results[0]);
        else setIsOpen(true);
      }}>
      <div className="home-search-field">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" />
        </svg>
        <input role="combobox" aria-autocomplete="list" aria-label="Search stocks, ETFs, crypto, or forex"
          aria-expanded={showResults} aria-controls={listId}
          aria-activedescendant={showResults && selected ? `${listId}-${activeIndex}` : undefined}
          type="text" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={60}
          placeholder="Stock, ETF, crypto, or forex"
          value={input} onFocus={() => setIsOpen(true)} onKeyDown={handleKeyDown}
          onChange={(event) => {
            setInput(event.target.value);
            setActiveIndex(-1);
            setIsOpen(true);
          }} />
        <button type="submit">Search</button>
      </div>
      <div className="home-search-panel" hidden={!showResults}>
        {status && <div className="home-search-status" role="status">{status}</div>}
        <div className="home-search-results" role="listbox" id={listId} aria-label="Matching symbols">
          {results.map((item, index) => (
            <button type="button" role="option" tabIndex={-1} key={`${item.type}-${item.symbol}`}
              id={`${listId}-${index}`} aria-selected={index === activeIndex}
              onMouseDown={(event) => event.preventDefault()} onClick={() => onSelect(item)}>
              {renderLogo(item)}
              <strong>{item.symbol}</strong>
              <span className="home-search-name">{item.name}</span>
              <span className="home-search-type">{assetLabels[item.type]}</span>
            </button>
          ))}
        </div>
      </div>
    </form>
  );
}
