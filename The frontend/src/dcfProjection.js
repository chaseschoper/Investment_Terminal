export function calculateDcfProjection(inputs, assumptions) {
  const latestFreeCashFlow = Number(inputs?.latestFreeCashFlow);
  const cash = Number(inputs?.cashAndEquivalents || 0);
  const debt = Number(inputs?.totalDebt || 0);
  const shares = Number(inputs?.sharesOutstanding);
  const growthRate = Number(assumptions.growthRate) / 100;
  const discountRate = Number(assumptions.discountRate) / 100;
  const terminalGrowthRate = Number(assumptions.terminalGrowthRate) / 100;
  const years = Math.max(1, Math.min(10, Math.round(Number(assumptions.years) || 5)));

  if (
    !Number.isFinite(latestFreeCashFlow) ||
    !Number.isFinite(shares) ||
    shares <= 0 ||
    !Number.isFinite(discountRate) ||
    discountRate <= terminalGrowthRate
  ) {
    return null;
  }

  let projectedFreeCashFlow = latestFreeCashFlow;
  let presentValue = 0;
  const rows = [];

  for (let year = 1; year <= years; year += 1) {
    projectedFreeCashFlow *= 1 + growthRate;
    const discountedFreeCashFlow = projectedFreeCashFlow / ((1 + discountRate) ** year);
    presentValue += discountedFreeCashFlow;
    rows.push({
      year: `Y${year}`,
      freeCashFlow: projectedFreeCashFlow,
      presentValue: discountedFreeCashFlow
    });
  }

  const terminalValue = projectedFreeCashFlow * (1 + terminalGrowthRate) / (discountRate - terminalGrowthRate);
  const presentTerminalValue = terminalValue / ((1 + discountRate) ** years);
  const enterpriseValue = presentValue + presentTerminalValue;
  const equityValue = enterpriseValue + cash - debt;
  const fairValuePerShare = equityValue / shares;

  return {
    rows,
    terminalValue,
    presentTerminalValue,
    enterpriseValue,
    equityValue,
    fairValuePerShare
  };
}
