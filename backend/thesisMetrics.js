const groups = {
  "Growth · quarterly YoY": [
    ["revenueGrowth", "Revenue growth", "%", "income"],
    ["grossProfitGrowth", "Gross profit growth", "%", "income"],
    ["operatingIncomeGrowth", "Operating income growth", "%", "income"],
    ["ebitdaGrowth", "EBITDA growth", "%", "income"],
    ["netIncomeGrowth", "Net income growth", "%", "income"],
    ["epsGrowth", "Diluted EPS growth", "%", "income"],
    ["shareCountGrowth", "Diluted share count growth", "%", "income"],
    ["operatingCashFlowGrowth", "Operating cash flow growth", "%", "cash"],
    ["freeCashFlowGrowth", "Free cash flow growth", "%", "cash"],
    ["dividendGrowth", "Cash dividends paid growth", "%", "cash"],
    ["debtGrowth", "Total debt growth", "%", "balance"]
  ],
  "Profitability · quarterly": [
    ["grossMargin", "Gross margin", "%", "income"],
    ["operatingMargin", "Operating margin", "%", "income"],
    ["netMargin", "Net margin", "%", "income"],
    ["ebitdaMargin", "EBITDA margin", "%", "income"],
    ["pretaxMargin", "Pretax margin", "%", "income"],
    ["rdIntensity", "R&D as a share of revenue", "%", "income"],
    ["sgaIntensity", "SG&A as a share of revenue", "%", "income"],
    ["revenue", "Revenue", "USD B", "income"],
    ["operatingIncome", "Operating income", "USD B", "income"],
    ["netIncome", "Net income", "USD B", "income"],
    ["dilutedEps", "Diluted EPS", "USD", "income"],
    ["interestCoverage", "Interest coverage (EBIT / interest expense)", "×", "income"]
  ],
  "Cash flow · quarterly": [
    ["operatingCashFlow", "Operating cash flow", "USD B", "cash"],
    ["freeCashFlow", "Free cash flow", "USD B", "cash"],
    ["capex", "Capital expenditures", "USD B", "cash"],
    ["stockCompensation", "Stock-based compensation", "USD B", "cash"],
    ["dividendsPaid", "Cash dividends paid", "USD B", "cash"],
    ["repurchases", "Common stock repurchases", "USD B", "cash"],
    ["operatingCashMargin", "Operating cash flow margin", "%", "cash"],
    ["freeCashFlowMargin", "Free cash flow margin", "%", "cash"],
    ["capexIntensity", "Capital expenditures as a share of revenue", "%", "cash"],
    ["stockCompIntensity", "Stock-based compensation as a share of revenue", "%", "cash"],
    ["cashConversion", "Operating cash flow / net income", "×", "cash"],
    ["fcfDividendCoverage", "Free cash flow / dividends paid", "×", "cash"]
  ],
  "Balance sheet · quarterly": [
    ["cash", "Cash and cash equivalents", "USD B", "balance"],
    ["totalDebt", "Total debt", "USD B", "balance"],
    ["netDebt", "Net debt", "USD B", "balance"],
    ["workingCapital", "Net working capital", "USD B", "balance"],
    ["bookEquity", "Stockholders’ equity", "USD B", "balance"],
    ["currentRatio", "Current ratio", "×", "balance"],
    ["quickRatio", "Quick ratio", "×", "balance"],
    ["cashRatio", "Cash ratio", "×", "balance"],
    ["debtToEquity", "Debt / equity", "×", "balance"],
    ["debtToAssets", "Debt / assets", "%", "balance"]
  ],
  "Returns & efficiency · TTM": [
    ["returnOnAssets", "Return on assets (ROA)", "%", "key", "returnOnAssetsTTM"],
    ["returnOnEquity", "Return on equity (ROE)", "%", "key", "returnOnEquityTTM"],
    ["roic", "Return on invested capital (ROIC)", "%", "key", "returnOnInvestedCapitalTTM"],
    ["roce", "Return on capital employed (ROCE)", "%", "key", "returnOnCapitalEmployedTTM"],
    ["cashConversionCycle", "Cash conversion cycle", "days", "key", "cashConversionCycleTTM"],
    ["daysInventory", "Days inventory outstanding", "days", "key", "daysOfInventoryOutstandingTTM"],
    ["daysReceivables", "Days sales outstanding", "days", "key", "daysOfSalesOutstandingTTM"],
    ["daysPayables", "Days payables outstanding", "days", "key", "daysOfPayablesOutstandingTTM"],
    ["assetTurnover", "Asset turnover", "×", "ratios", "assetTurnoverTTM"],
    ["inventoryTurnover", "Inventory turnover", "×", "ratios", "inventoryTurnoverTTM"]
  ],
  "Valuation & dividends · TTM": [
    ["pe", "P/E · diluted earnings", "×", "ratios", "priceToEarningsDilutedRatioTTM"],
    ["priceToSales", "P/S · price / sales", "×", "ratios", "priceToSalesRatioTTM"],
    ["priceToBook", "P/B · price / book", "×", "ratios", "priceToBookRatioTTM"],
    ["priceToFcf", "P/FCF · price / free cash flow", "×", "ratios", "priceToFreeCashFlowRatioTTM"],
    ["priceToOcf", "Price / operating cash flow", "×", "ratios", "priceToOperatingCashFlowRatioTTM"],
    ["evToEbitda", "EV/EBITDA", "×", "key", "evToEBITDATTM"],
    ["evToSales", "EV/Sales", "×", "key", "evToSalesTTM"],
    ["earningsYield", "Earnings yield", "%", "key", "earningsYieldTTM"],
    ["fcfYield", "Free cash flow yield", "%", "key", "freeCashFlowYieldTTM"],
    ["netDebtToEbitda", "Net debt / EBITDA", "×", "key", "netDebtToEBITDATTM"],
    ["dividendPayout", "Dividend payout ratio", "%", "ratios", "dividendPayoutRatioTTM"]
  ],
  "Price & trend · latest quote": [
    ["price", "Share price", "USD", "quote"],
    ["marketCap", "Market capitalization", "USD B", "quote"],
    ["dayChange", "Daily price change", "%", "quote"],
    ["fromHigh", "Change from 52-week high", "%", "quote"],
    ["fromLow", "Change from 52-week low", "%", "quote"],
    ["fromSma50", "Change from 50-day moving average", "%", "quote"],
    ["fromSma200", "Change from 200-day moving average", "%", "quote"],
    ["relativeVolume", "Session volume / 30-session average", "×", "volume"]
  ]
};

const catalog = Object.entries(groups).flatMap(([group, defs]) =>
  defs.map(([id, label, unit, source, field]) => ({ id, label, unit, group, source, field })));
const metricsById = new Map(catalog.map((metric) => [metric.id, metric]));
const legacyMetricIds = ["revenueGrowth", "grossMargin", "operatingMargin", "netMargin", "dilutedEps"];
const numeric = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
const ratio = (value, base) => value !== null && base > 0 ? value / base : null;
const times = (value, multiplier) => value === null ? null : value * multiplier;
const growth = (value, base) => {
  const compared = ratio(value, base);
  return compared === null ? null : (compared - 1) * 100;
};
const positive = (value) => value > 0 ? value : null;
const difference = (left, right) => left !== null && right !== null ? left - right : null;
const add = (left, right) => left !== null && right !== null ? left + right : null;
const amountPaid = (value) => value === null ? null : Math.abs(value);

function evaluateThesisMetrics(ids, data, today) {
  const income = data.income?.find(({ filed }) => filed <= today);
  const sourceQuarter = (source) => data[source]?.find(({ date, filed, currency }) =>
    filed <= today && (!income || (date === income.date && currency === income.currency)));
  const cash = sourceQuarter("cash");
  const balance = sourceQuarter("balance");
  const fiscalYear = (statement) => Number(statement?.row.fiscalYear || statement?.row.calendarYear);
  const priorYear = (rows, current) => current && rows?.find((quarter) =>
    quarter.date < current.date && quarter.filed <= today && quarter.currency === current.currency &&
    quarter.row.period === current.row.period && fiscalYear(quarter) === fiscalYear(current) - 1);
  const priorIncome = priorYear(data.income, income);
  const priorCash = priorYear(data.cash, cash);
  const priorBalance = priorYear(data.balance, balance);
  const from = (quarter, field) => numeric(quarter?.row[field]);
  const revenue = from(income, "revenue");
  const netIncome = from(income, "netIncome");
  const cashFlow = (quarter) => from(quarter, "operatingCashFlow") ?? from(quarter, "netCashProvidedByOperatingActivities");
  const usd = (quarter, amount) => quarter?.currency === "USD" ? times(amount, 1e-9) : null;
  const capex = amountPaid(from(cash, "capitalExpenditure"));
  const dividends = amountPaid(from(cash, "netDividendsPaid"));
  const currentLiabilities = from(balance, "totalCurrentLiabilities");
  const currentAssets = from(balance, "totalCurrentAssets");
  const cashAndInvestments = from(balance, "cashAndShortTermInvestments");
  const totalDebt = from(balance, "totalDebt");
  const equity = from(balance, "totalStockholdersEquity");
  const price = positive(numeric(data.quote?.price));
  // FMP quotes for these rules must be on a USD basis for dollar amounts.
  const quoteInUsd = data.profile?.currency === "USD";
  const pctOfRevenue = (amount) => times(ratio(amount, revenue), 100);
  const avgVolumes = (data.volume || []).slice(0, 30).map(({ volume }) => positive(numeric(volume))).filter(Boolean);
  const averageVolume = avgVolumes.length === 30 ? avgVolumes.reduce((sum, value) => sum + value, 0) / 30 : null;
  const quarterly = {
    revenueGrowth: growth(revenue, from(priorIncome, "revenue")),
    grossProfitGrowth: growth(from(income, "grossProfit"), from(priorIncome, "grossProfit")),
    operatingIncomeGrowth: growth(from(income, "operatingIncome"), from(priorIncome, "operatingIncome")),
    ebitdaGrowth: growth(from(income, "ebitda"), from(priorIncome, "ebitda")),
    netIncomeGrowth: growth(netIncome, from(priorIncome, "netIncome")),
    epsGrowth: growth(income?.eps ?? null, priorIncome?.eps ?? null),
    shareCountGrowth: growth(from(income, "weightedAverageShsOutDil"), from(priorIncome, "weightedAverageShsOutDil")),
    operatingCashFlowGrowth: growth(cashFlow(cash), cashFlow(priorCash)),
    freeCashFlowGrowth: growth(from(cash, "freeCashFlow"), from(priorCash, "freeCashFlow")),
    dividendGrowth: growth(dividends, amountPaid(from(priorCash, "netDividendsPaid"))),
    debtGrowth: growth(totalDebt, from(priorBalance, "totalDebt")),
    grossMargin: pctOfRevenue(from(income, "grossProfit")),
    operatingMargin: pctOfRevenue(from(income, "operatingIncome")),
    netMargin: pctOfRevenue(netIncome),
    ebitdaMargin: pctOfRevenue(from(income, "ebitda")),
    pretaxMargin: pctOfRevenue(from(income, "incomeBeforeTax")),
    rdIntensity: pctOfRevenue(from(income, "researchAndDevelopmentExpenses")),
    sgaIntensity: pctOfRevenue(from(income, "sellingGeneralAndAdministrativeExpenses")),
    revenue: usd(income, revenue),
    operatingIncome: usd(income, from(income, "operatingIncome")),
    netIncome: usd(income, netIncome),
    dilutedEps: income?.currency === "USD" ? income.eps : null,
    interestCoverage: ratio(from(income, "ebit"), from(income, "interestExpense")),
    operatingCashFlow: usd(cash, cashFlow(cash)),
    freeCashFlow: usd(cash, from(cash, "freeCashFlow")),
    capex: usd(cash, capex),
    stockCompensation: usd(cash, from(cash, "stockBasedCompensation")),
    dividendsPaid: usd(cash, dividends),
    repurchases: usd(cash, amountPaid(from(cash, "commonStockRepurchased"))),
    operatingCashMargin: pctOfRevenue(cashFlow(cash)),
    freeCashFlowMargin: pctOfRevenue(from(cash, "freeCashFlow")),
    capexIntensity: pctOfRevenue(capex),
    stockCompIntensity: pctOfRevenue(from(cash, "stockBasedCompensation")),
    cashConversion: ratio(cashFlow(cash), netIncome),
    fcfDividendCoverage: ratio(from(cash, "freeCashFlow"), dividends),
    cash: usd(balance, from(balance, "cashAndCashEquivalents")),
    totalDebt: usd(balance, totalDebt),
    netDebt: usd(balance, from(balance, "netDebt")),
    workingCapital: usd(balance, difference(currentAssets, currentLiabilities)),
    bookEquity: usd(balance, equity),
    currentRatio: ratio(currentAssets, currentLiabilities),
    quickRatio: ratio(add(cashAndInvestments, from(balance, "netReceivables")), currentLiabilities),
    cashRatio: ratio(cashAndInvestments, currentLiabilities),
    debtToEquity: ratio(totalDebt, equity),
    debtToAssets: times(ratio(totalDebt, from(balance, "totalAssets")), 100)
  };
  const latestQuote = {
    price: quoteInUsd ? price : null,
    marketCap: quoteInUsd ? times(positive(numeric(data.quote?.marketCap)), 1e-9) : null,
    dayChange: numeric(data.quote?.changePercentage),
    fromHigh: growth(price, numeric(data.quote?.yearHigh)),
    fromLow: growth(price, numeric(data.quote?.yearLow)),
    fromSma50: growth(price, numeric(data.quote?.priceAvg50)),
    fromSma200: growth(price, numeric(data.quote?.priceAvg200)),
    relativeVolume: ratio(numeric(data.quote?.volume), averageVolume)
  };
  const quarter = income || cash || balance;
  const positiveMultiples = new Set(["pe", "priceToSales", "priceToBook", "priceToFcf", "priceToOcf", "evToEbitda", "evToSales", "assetTurnover", "inventoryTurnover"]);
  const values = ids.map((id) => {
    const metric = metricsById.get(id);
    if (!metric) return [id, null];
    if (metric.field) {
      const value = numeric(data[metric.source]?.[metric.field]);
      return [id, metric.unit === "%" ? times(value, 100) : positiveMultiples.has(id) ? positive(value) : value];
    }
    return [id, quarterly[id] ?? latestQuote[id] ?? null];
  });
  return {
    ...(quarter && { date: quarter.date, filed: quarter.filed, currency: quarter.currency }),
    quoteTimestamp: numeric(data.quote?.timestamp),
    metrics: Object.fromEntries(values)
  };
}

module.exports = { catalog, metricsById, legacyMetricIds, evaluateThesisMetrics };
