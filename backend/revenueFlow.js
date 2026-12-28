const cheerio = require("cheerio");

const DAY = 86400000;
const revenueConcepts = new Set([
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "RevenueFromContractWithCustomerIncludingAssessedTax",
  "SalesRevenueNet", "Revenues", "SalesRevenueGoodsNet", "SalesRevenueServicesNet"
]);
const localName = (qualifiedName = "") => qualifiedName.split(":").at(-1);
const isAggregate = (label) => /^(?:total|consolidated)\b|^all segments$/i.test(label);

function reconcileRevenueSegments(entries, revenue, requireFullCoverage = false) {
  if (!Number.isFinite(revenue) || revenue <= 0 || !entries.length) return [];
  const segments = entries.filter(({ label, value }) => label && !isAggregate(label) && Number.isFinite(value) && value !== 0);
  if (!segments.length || segments.some(({ value }) => value < 0)) return [];
  const total = segments.reduce((sum, item) => sum + item.value, 0);
  const rounding = Math.max(1, revenue * .001);
  if (total > revenue + rounding || total < revenue * (requireFullCoverage ? .99 : .7)) return [];
  const sorted = segments.slice().sort((a, b) => b.value - a.value);
  const remainder = revenue - total;
  if (remainder > rounding) sorted.push({ label: "Unallocated revenue", value: remainder });
  return sorted;
}

function extractSecRevenueSegments(html, { date, period, currency, revenue }) {
  if (!date || !currency || !Number.isFinite(revenue) || revenue <= 0) return [];
  const $ = cheerio.load(html);
  const contexts = new Map();
  $("xbrli\\:context").each((_, element) => {
    const context = $(element);
    const members = context.find("xbrldi\\:explicitmember");
    if (!members.length || members.length > 2 || context.find("xbrldi\\:typedmember").length) return;
    const dimensions = new Map(members.toArray().map((node) => [localName($(node).attr("dimension")), localName($(node).text().trim())]));
    const product = dimensions.get("ProductOrServiceAxis");
    const business = dimensions.get("StatementBusinessSegmentsAxis");
    const detailed = dimensions.size === 2 && product && business;
    const operating = dimensions.size === 2 && business && dimensions.get("ConsolidationItemsAxis") === "OperatingSegmentsMember";
    const axis = detailed ? "business-products" : (operating || dimensions.size === 1 && business) ? "business" : dimensions.size === 1 && product ? "products" : null;
    if (!axis) return;
    const end = context.find("xbrli\\:enddate").text().trim();
    if (end !== date) return;
    const start = context.find("xbrli\\:startdate").text().trim();
    const days = (Date.parse(end) - Date.parse(start)) / DAY;
    if (period === "FY" ? !(days >= 350 && days <= 380) : !(days >= 75 && days <= 105)) return;
    const member = product || business;
    const label = member
      .replace(/Member$/, "").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/_/g, " ").trim();
    if (label) contexts.set(context.attr("id"), { axis, start, label, member: detailed ? business + ":" + member : member });
  });

  const units = new Set();
  $("xbrli\\:unit").each((_, element) => {
    if ($(element).find("xbrli\\:measure").text().trim() === `iso4217:${currency}`) units.add($(element).attr("id"));
  });

  const groups = new Map();
  $("ix\\:nonfraction").each((_, element) => {
    const fact = $(element);
    const context = contexts.get(fact.attr("contextref"));
    const concept = localName(fact.attr("name"));
    if (!context || !revenueConcepts.has(concept) || !units.has(fact.attr("unitref")) || fact.attr("xsi:nil") === "true") return;
    const text = fact.text().trim().replace(/[,\s]/g, "");
    const scale = Number(fact.attr("scale") || 0);
    if (!/^\d+(?:\.\d+)?$/.test(text) || !Number.isInteger(scale) || Math.abs(scale) > 12) return;
    const amount = Number(text) * 10 ** scale * (fact.attr("sign") === "-" ? -1 : 1);
    const key = [context.axis, context.start, concept].join(":");
    const group = groups.get(key) || { axis: context.axis, values: new Map(), conflicting: false };
    const prior = group.values.get(context.member);
    if (prior && prior.value !== amount) group.conflicting = true;
    const cell = fact.closest("tr").children("td").first().text().trim().replace(/\(\d+\)$/, "").trim();
    const label = cell.length > 2 && cell.length <= 75 && /[a-z]/i.test(cell) &&
      !/^(?:net |total )?(?:revenue|revenues|sales)$/i.test(cell)
      ? cell : context.label;
    if (!prior) group.values.set(context.member, { label, value: amount });
    groups.set(key, group);
  });

  const matched = [...groups.values()].filter(({ values, conflicting }) => !conflicting && values.size >= 2)
    .map(({ axis, values }) => ({
      axis,
      difference: Math.abs(revenue - [...values.values()].reduce((sum, row) => sum + row.value, 0)),
      segments: reconcileRevenueSegments([...values.values()], revenue, true)
    }))
    .filter(({ segments }) => segments.length >= 2)
    .sort((a, b) => ["business-products", "business", "products"].indexOf(a.axis) -
      ["business-products", "business", "products"].indexOf(b.axis) || a.difference - b.difference);
  return matched[0]?.segments || [];
}

module.exports = { extractSecRevenueSegments, reconcileRevenueSegments };
