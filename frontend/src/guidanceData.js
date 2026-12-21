// Revenue in USD billions. Each entry references the release that supplied the value.
const nvidia = (quarter) => `https://nvidianews.nvidia.com/news/nvidia-announces-financial-results-for-${quarter}-quarter-fiscal-2027`;
const amd = (number, quarter) => `https://ir.amd.com/news-events/press-releases/detail/${number}/amd-reports-${quarter}-quarter-2026-financial-results`;
const salesforce = (year, slug) => `https://investor.salesforce.com/news/news-details/${year}/${slug}/`;
const crmQ4 = salesforce(2026, "Salesforce-Delivers-Record-Fourth-Quarter-Fiscal-2026-Results");
const crmQ1 = salesforce(2026, "Salesforce-Delivers-Record-First-Quarter-Fiscal-2027-Results");
const crmQ2 = salesforce(2026, "Salesforce-Delivers-Record-Second-Quarter-Fiscal-2027-Results");
const crmQ3 = salesforce(2026, "Salesforce-Delivers-Record-Third-Quarter-Fiscal-2027-Results");

export const GUIDANCE = {
  NVDA: { company: "NVIDIA", periods: [
    { period: "Q4 FY2027", forecasts: [["2026-11-17", 126.1, 133.9, nvidia("third")]] },
    { period: "Q3 FY2027", forecasts: [["2026-08-26", 105.84, 110.16, nvidia("second")]],
      actual: ["2026-11-17", 115.8, nvidia("third")] },
    { period: "Q2 FY2027", forecasts: [["2026-05-20", 89.18, 92.82, nvidia("first")]],
      actual: ["2026-08-26", 96.221, nvidia("second")] }
  ] },
  AMD: { company: "Advanced Micro Devices", periods: [
    { period: "Q4 FY2026", forecasts: [["2026-11-03", 16.49, 17.51, amd(1303, "third")]] },
    { period: "Q3 FY2026", forecasts: [["2026-08-04", 12.7, 13.3, amd(1295, "second")]],
      actual: ["2026-11-03", 13.377, amd(1303, "third")] },
    { period: "Q2 FY2026", forecasts: [["2026-05-05", 10.9, 11.5, amd(1284, "first")]],
      actual: ["2026-08-04", 11.536, amd(1295, "second")] }
  ] },
  CRM: { company: "Salesforce", periods: [
    { period: "FY2027", forecasts: [
      ["2026-02-25", 45.8, 46.2, crmQ4],
      ["2026-05-27", 45.9, 46.2, crmQ1],
      ["2026-08-26", 46.1, 46.4, crmQ2],
      ["2026-12-02", 46.25, 46.4, crmQ3]
    ] },
    { period: "Q3 FY2027", forecasts: [["2026-08-26", 11.42, 11.50, crmQ2]],
      actual: ["2026-12-02", 11.6, crmQ3] },
    { period: "FY2026", forecasts: [
      ["2025-02-26", 40.5, 40.9, salesforce(2025, "Salesforce-Announces-Fourth-Quarter-and-Fiscal-Year-2025-Results")],
      ["2025-05-28", 41, 41.3, salesforce(2025, "Salesforce-Reports-Record-First-Quarter-Fiscal-2026-Results")],
      ["2025-09-03", 41.1, 41.3, salesforce(2025, "Salesforce-Reports-Record-Second-Quarter-Fiscal-2026-Results")],
      ["2025-12-03", 41.45, 41.55, salesforce(2025, "Salesforce-Delivers-Record-Third-Quarter-Fiscal-2026-Results-Driven-by-Agentforce--Data-360")]
    ], actual: ["2026-02-25", 41.525, crmQ4] }
  ] }
};
