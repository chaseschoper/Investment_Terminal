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

module.exports = { extractSecFlowDetails, reconcileRevenueSegments, deriveQuarterSegments };
