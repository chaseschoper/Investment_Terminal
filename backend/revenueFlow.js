const cheerio = require("cheerio");

const DAY = 86400000;
const revenueConcepts = new Set([
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "RevenueFromContractWithCustomerIncludingAssessedTax",
  "SalesRevenueNet", "Revenues", "SalesRevenueGoodsNet", "SalesRevenueServicesNet"
]);
const costConcepts = new Set(["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfServices"]);
const adjustmentConcepts = {
  InvestmentIncomeInterest: "interestIncome",
  InterestExpenseNonoperating: "interestExpense",
  OtherNonoperatingIncomeExpense: "otherIncome",
  NetIncomeLossAttributableToNoncontrollingInterest: "noncontrolling",
  RestructuringCharges: "restructuring"
};
const localName = (name = "") => name.split(":").at(-1);
const isAggregate = (label) => /^(?:total|consolidated)\b|^all segments$/i.test(label);
const keyOf = (label) => label.toLowerCase().replace(/[^a-z0-9]/g, "");

function reconcileRevenueSegments(entries, revenue, requireFullCoverage = false) {
  if (!Number.isFinite(revenue) || revenue <= 0) return [];
  const segments = entries.filter(({ label, value }) => label && !isAggregate(label) && Number.isFinite(value) && value !== 0);
  if (!segments.some(({ value }) => value > 0)) return [];
  const hasDeductions = segments.some(({ value }) => value < 0);
  if (hasDeductions && segments.some(({ label, value }) => value < 0 && !/reconcil|elimination|intersegment/i.test(label))) return [];
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  const rounding = Math.max(1, revenue * .001);
  const minimum = requireFullCoverage || hasDeductions ? .99 : .7;
  if (total > revenue + rounding || total < revenue * minimum) return [];
  const sorted = segments.slice().sort((a, b) => b.value - a.value);
  if (revenue - total > rounding) sorted.push({ label: "Unallocated revenue", value: revenue - total });
  return sorted;
}

function segmentDimension(dimensions) {
  const product = dimensions.get("ProductOrServiceAxis");
  const business = dimensions.get("StatementBusinessSegmentsAxis");
  const geography = dimensions.get("StatementGeographicalAxis") || dimensions.get("GeographyAxis");
  if (dimensions.size === 1) {
    if (product) return { kind: "product", member: product };
    if (business) return { kind: "business", member: business };
    if (geography) return { kind: "geography", member: geography };
  }
  if (dimensions.size === 2 && business) {
    if (product) return { kind: "product", member: product, parent: business };
    if (dimensions.get("ConsolidationItemsAxis") === "OperatingSegmentsMember") return { kind: "business", member: business };
  }
  return null;
}

function reconcileTaggedGroup(entries, total, kind, type) {
  const complete = reconcileRevenueSegments(entries, total, true);
  if (complete.length || kind !== "product" || type !== "revenue") return complete;

  // Some filers tag both the Products/Services subtotals and the individual categories.
  const aggregateMembers = new Set(["ProductMember", "ServiceMember"]);
  const detailed = entries.filter((row) => !aggregateMembers.has(row.memberKey));
  if (detailed.length < 2) return [];
  const subtotals = entries.filter((row) => aggregateMembers.has(row.memberKey));
  for (const { memberKey, value } of subtotals) {
    const detailTotal = detailed.reduce((sum, row) => sum + row.value, 0);
    if (Math.abs(detailTotal - value) > Math.max(1, value * .001)) continue;
    const reconciled = reconcileRevenueSegments(entries.filter((row) => row.memberKey !== memberKey), total, true);
    if (reconciled.length) return reconciled;
  }
  return [];
}

function extractSecFlowDetails(html, { date, period, currency, revenue, costOfRevenue }) {
  if (!date || !currency) return { breakdowns: [], directCosts: [] };
  const $ = cheerio.load(html, { xml: { xmlMode: false } });
  const contexts = new Map();
  const consolidated = new Set();
  const [minDays, maxDays] = period === "FY" ? [350, 380] : period === "YTD9" ? [257, 287] : [75, 105];
  $("xbrli\\:context").each((_, element) => {
    const context = $(element);
    if (context.find("xbrldi\\:typedmember").length || context.find("xbrli\\:enddate").text().trim() !== date) return;
    const start = context.find("xbrli\\:startdate").text().trim();
    const days = (Date.parse(date) - Date.parse(start)) / DAY;
    if (!(days >= minDays && days <= maxDays)) return;
    const dimensions = new Map(context.find("xbrldi\\:explicitmember").toArray().map((node) => [
      localName($(node).attr("dimension")), localName($(node).text().trim())
    ]));
    if (!dimensions.size) consolidated.add(context.attr("id"));
    const segment = segmentDimension(dimensions);
    if (!segment) return;
    const label = segment.member.replace(/Member$/, "").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").trim();
    if (label) contexts.set(context.attr("id"), { ...segment, start, label });
  });

  const units = new Set();
  $("xbrli\\:unit").each((_, element) => {
    if ($(element).find("xbrli\\:measure").text().trim() === `iso4217:${currency}`) units.add($(element).attr("id"));
  });

  const groups = new Map();
  const adjustments = new Map();
  $("ix\\:nonfraction").each((_, element) => {
    const fact = $(element);
    const contextRef = fact.attr("contextref");
    const context = contexts.get(contextRef);
    const name = fact.attr("name") || "";
    const concept = localName(name);
    const type = revenueConcepts.has(concept) ? "revenue" : costConcepts.has(concept) ? "cost" : null;
    const adjustment = name.startsWith("us-gaap:") && consolidated.has(contextRef) && Object.hasOwn(adjustmentConcepts, concept)
      ? adjustmentConcepts[concept] : null;
    if (!(context && type || adjustment) || !units.has(fact.attr("unitref")) || fact.attr("xsi:nil") === "true") return;
    const text = fact.text().trim().replace(/[,\s]/g, "");
    const scale = Number(fact.attr("scale") || 0);
    if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isInteger(scale) || Math.abs(scale) > 12) return;
    const value = Number(text) * 10 ** scale * (fact.attr("sign") === "-" ? -1 : 1);
    const cell = fact.closest("tr").children("td").first().text().trim().replace(/\(\d+\)$/, "").trim();
    if (adjustment) {
      if (!adjustments.has(adjustment)) {
        const label = adjustment === "otherIncome" && cell.length <= 75 && /interest|income|expense/i.test(cell) ? cell : null;
        adjustments.set(adjustment, { label, value });
      } else if (adjustments.get(adjustment)?.value !== value) adjustments.set(adjustment, null);
      return;
    }
    // The goods-only and services-only cost concepts can form a single product split.
    const metric = /^(CostOfGoodsSold|CostOfServices)$/.test(concept) ? "SeparateDirectCosts" : concept;
    const key = [type, context.kind, Boolean(context.parent), context.start, metric].join(":");
    const group = groups.get(key) || { type, kind: context.kind, detailed: Boolean(context.parent), values: new Map(), conflicting: false };
    const memberKey = [context.parent, context.member].filter(Boolean).join(":");
    const prior = group.values.get(memberKey);
    if (prior && prior.value !== value) group.conflicting = true;
    const label = cell.length > 2 && cell.length <= 75 && /[a-z]/i.test(cell) &&
      !/^(?:net |total )?(?:revenue|revenues|sales|cost of (?:revenue|sales))$/i.test(cell)
      ? cell : context.label;
    if (!prior) group.values.set(memberKey, { label, value, memberKey });
    groups.set(key, group);
  });

  const matches = [...groups.values()].filter(({ values, conflicting }) => !conflicting && values.size >= 2)
    .map(({ kind, type, values, detailed }) => {
      const total = type === "cost" ? costOfRevenue : revenue;
      const list = [...values.values()];
      return {
        kind, type, detailed,
        difference: Math.abs(total - list.reduce((sum, row) => sum + row.value, 0)),
        segments: reconcileTaggedGroup(list, total, kind, type)
      };
    })
    .filter(({ segments }) => segments.filter((row) => row.memberKey).length >= 2)
    .sort((a, b) => Number(b.detailed) - Number(a.detailed) || a.difference - b.difference || b.segments.length - a.segments.length);
  return {
    breakdowns: ["product", "business", "geography"].flatMap((kind) => {
      const match = matches.find((row) => row.kind === kind && row.type === "revenue");
      return match ? [{ kind, segments: match.segments }] : [];
    }),
    directCosts: matches.find(({ kind, type }) => kind === "product" && type === "cost")?.segments || [],
    adjustments: Object.fromEntries([...adjustments].filter(([, fact]) => fact))
  };
}

function deriveQuarterSegments(annual, yearToDate, total) {
  const identity = (row) => row.memberKey || keyOf(row.label);
  const prior = new Map(yearToDate.map((row) => [identity(row), row]));
  if (annual.length !== yearToDate.length || prior.size !== annual.length ||
      annual.some((row) => !prior.has(identity(row)) || row.label === "Unallocated revenue")) return [];
  return reconcileRevenueSegments(annual.map((row) => ({ ...row, value: row.value - prior.get(identity(row)).value })), total, true);
}

function readReleaseRevenueTables(html, statement) {
  // The supplied statement currency also guards against parsing constant-currency or foreign-currency amounts.
  if (statement.currency !== "USD" || !Number.isFinite(statement.revenue)) return [];
  const $ = cheerio.load(html, { xml: { xmlMode: false } });
  const firstDate = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/i;
  return $("table").toArray().flatMap((table) => {
    const cells = $(table).find("tr").toArray().map((row) =>
      $(row).children("td, th").toArray().map((cell) => $(cell).text().trim().replace(/\s+/g, " ")).filter(Boolean)
    ).filter((row) => row.length);
    const head = cells.slice(0, 9).flat().join(" ");
    const dateText = head.match(firstDate)?.[0];
    const parsedDate = dateText ? new Date(dateText + " UTC") : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== statement.date) return [];
    if (!/three months|quarter ended/i.test(head) || !/revenue|sales/i.test(head)) return [];
    if (/constant currency|euros in|in euros|in renminbi/i.test(head) && !/dollars? in|in millions of dollars|USD/i.test(head)) return [];
    const unit = /\bin (?:USD )?millions\b|\bmillions of (?:U\.S\. )?dollars\b/i.test(head) ? 1e6 :
      /\bin (?:USD )?thousands\b|\bthousands of (?:U\.S\. )?dollars\b/i.test(head) ? 1e3 : null;
    if (!unit) return [];
    const rows = cells.map(([label, ...rest]) => {
      const values = rest.filter((text) => text !== "$" && text !== "USD");
      const column = values[0] === "(" ? values.slice(0, 3).join("") : values[0] || "";
      const value = /^\(?-?[\d,]+(?:\.\d+)?\)?$/.test(column)
        ? Number(column.replace(/[,)]/g, "").replace("(", "-")) * unit
        : /^[-—–]$/.test(column) ? 0 : null;
      return { label, value };
    });
    return [{ head, unit, rows }];
  });
}

function reconcileReleaseRows(rows, revenue, unit) {
  if (!Number.isFinite(revenue) || rows.length < 2 || rows.some((row) => !Number.isFinite(row?.value))) return [];
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  if (Math.abs(total - revenue) > Math.min(unit, revenue * .001)) return [];
  return reconcileRevenueSegments(rows, revenue, true);
}

function extractNikeReleaseViews({ head, rows, unit }, statement) {
  if (!/DIVISIONAL REVENUES/i.test(head)) return [];
  const total = rows.find(({ label }) => /^TOTAL NIKE,? INC\.? REVENUES$/i.test(label));
  const brand = rows.find(({ label }) => /^TOTAL NIKE BRAND$/i.test(label));
  const converse = rows.find(({ label }) => /^Converse$/i.test(label));
  const corporate = rows.find(({ label }) => /^Corporate\s*\(?\d?\)?$/i.test(label));
  if (!total || !brand || !converse || !corporate || Math.abs(total.value - statement.revenue) > unit) return [];

  const shared = [converse, { ...corporate, label: "Corporate revenue reconciliation" }];
  const overview = [{ ...brand, label: "NIKE Brand" }, ...shared];
  const business = reconcileReleaseRows(overview, statement.revenue, unit);
  if (!business.length) return [];
  const brandMixStart = rows.findIndex(({ label }) => /^NIKE Brand Revenues by[:\s]*$/i.test(label));
  const brandMix = brandMixStart < 0 ? [] : rows.slice(brandMixStart + 1).filter(({ label, value }) =>
    Number.isFinite(value) && /^(?:Footwear|Apparel|Equipment|Global Brand Divisions\s*\(?\d?\)?)$/i.test(label));
  const unallocatedBrand = brandMix.find(({ label }) => /^Global Brand Divisions/i.test(label));
  const product = reconcileReleaseRows([
    ...brandMix.map((row) => row === unallocatedBrand ? { ...row, label: "Global Brand Divisions" } : row),
    ...shared
  ], statement.revenue, unit);

  const regions = [
    /^North America$/i, /^Europe,? Middle East (?:&|and) Africa$/i,
    /^Greater China$/i, /^Asia Pacific (?:&|and) Latin America$/i
  ].map((pattern) => {
    const start = rows.findIndex(({ label }) => pattern.test(label));
    const subtotal = start < 0 ? null : rows.slice(start + 1, start + 6).find(({ label }) => /^Total$/i.test(label));
    return subtotal ? { label: rows[start].label, value: subtotal.value } : null;
  });
  const geography = regions.every(Boolean) && unallocatedBrand ? reconcileReleaseRows([
    ...regions, { ...unallocatedBrand, label: "Global Brand Divisions" }, ...shared
  ], statement.revenue, unit) : [];
  return [
    { kind: "product", segments: product, note: "Nike reports the product mix for NIKE Brand. Converse is reported separately." },
    { kind: "business", segments: business, note: "NIKE Brand groups its geographic operating segments." },
    { kind: "geography", segments: geography, note: "Converse, Global Brand Divisions, and the corporate adjustment are reported outside NIKE Brand’s geographic regions." }
  ].filter(({ segments }) => segments.length);
}

function extractEarningsReleaseBreakdowns(html, statement, symbol) {
  const tables = readReleaseRevenueTables(html, statement);
  const results = new Map();
  for (const table of tables) {
    if (symbol === "NKE") {
      for (const view of extractNikeReleaseViews(table, statement)) results.set(view.kind, view);
    }
    const { head, rows, unit } = table;
    const title = head.split(/(?:three months|quarter ended)/i)[0];
    const kind = /(?:revenue|sales) (?:by|from) (?:product|service)|(?:product|service) (?:revenues|sales)/i.test(title) ? "product" :
      /(?:revenue|sales) (?:by|from) (?:region|geograph)|geographic(?:al)? (?:revenues|sales)/i.test(title) ? "geography" :
      /(?:revenue|sales) (?:by|from) (?:business |operating )?segment|segment (?:revenues|sales)/i.test(title) ? "business" : null;
    if (!kind || results.has(kind)) continue;
    const last = rows.findIndex(({ label, value }) =>
      /^(?:consolidated|total)(?: net)? (?:revenue|revenues|sales)$/i.test(label) && Math.abs(value - statement.revenue) <= unit);
    if (last < 0) continue;
    const entries = rows.slice(0, last)
      .filter(({ label, value }) => Number.isFinite(value) && /[a-z]/i.test(label) && !isAggregate(label));
    if (new Set(entries.map(({ label }) => keyOf(label))).size !== entries.length) continue;
    const segments = reconcileReleaseRows(entries, statement.revenue, unit);
    if (segments.length) results.set(kind, { kind, segments });
  }
  return [...results.values()];
}

module.exports = { extractSecFlowDetails, reconcileRevenueSegments, deriveQuarterSegments, extractEarningsReleaseBreakdowns };
