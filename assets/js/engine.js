/**
 * ChildcareRateMath engine — pure functions, no DOM.
 *
 * The same formulas exist in scripts/engine.py for the server-rendered pages.
 * tests/verify.py loads this file in Chromium and compares it with Python for
 * all 51 states.
 */

export const DEFAULTS = {
  wage: 16.82,
  burden: 0.2,
  hoursPerDay: 8,
  daysPerWeek: 5,
  weeksPerYear: 52,
  coverage: 1.08,
  overheadMonth: 1200,
  variableWeek: 40,
  attendance: 0.85,
  subsidyShare: 0.5,
  copay: 0,
  supportPct: 0.15,
  payrollShare: 0.6,
  targetMargin: 0.15,
  fixedMonth: 18000,
  variableMonth: 170,
};

export const AGE_ROOM = { infant: 8, toddler: 12, preschool: 16 };

export function num(value, fallback = 0) {
  const n = Number(String(value ?? '').replace(/[$,%\s]/g, '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function teachersFor(children, ratio) {
  const c = Math.max(0, num(children));
  const r = Math.max(0.5, num(ratio, 4));
  if (c <= 0) return 0;
  return Math.max(1, Math.ceil(c / r - 1e-9));
}

export function staffCost({ teachers, wage, burden, hoursPerDay, daysPerWeek, weeks, coverage }) {
  return (
    Math.max(0, teachers) *
    Math.max(0, num(wage)) *
    Math.max(0, num(hoursPerDay)) *
    Math.max(0, num(daysPerWeek)) *
    Math.max(0, num(weeks)) *
    Math.max(0, num(coverage)) *
    (1 + Math.max(0, num(burden)))
  );
}

export function subsidyScenario(p) {
  const capacity = Math.max(1, num(p.capacity, 12));
  const attendance = clamp(num(p.attendance, 0.85), 0.01, 1);
  const share = clamp(num(p.subsidyShare, 0.5), 0, 1);
  const rate = Math.max(0, num(p.rate));
  const copay = Math.max(0, num(p.copay));
  const tuition = Math.max(0, num(p.tuition));
  const weeks = Math.max(1, num(p.weeks, 52));
  const enrolled = capacity * attendance;
  const teachers = teachersFor(enrolled, p.ratio);

  const staff = staffCost({
    teachers, wage: p.wage, burden: p.burden, hoursPerDay: p.hoursPerDay,
    daysPerWeek: p.daysPerWeek, weeks, coverage: p.coverage,
  }) * (1 + Math.max(0, num(p.supportPct, 0.15)));
  const overhead = Math.max(0, num(p.overheadMonth)) * 12;
  const variable = enrolled * weeks * Math.max(0, num(p.variableWeek));
  const cost = staff + overhead + variable;

  const subsidyWeek = rate + copay;
  const revenue = enrolled * weeks * (share * subsidyWeek + (1 - share) * tuition);
  const net = revenue - cost;
  const unitCostWeek = enrolled > 0 ? cost / (enrolled * weeks) : 0;
  const denom = subsidyWeek - tuition;
  const breakevenShare = Math.abs(denom) > 1e-9 ? (unitCostWeek - tuition) / denom : NaN;
  const breakevenRate = share > 1e-9 ? (unitCostWeek - tuition) / share + tuition - copay : NaN;

  return {
    enrolled, teachers, staff, overhead, variable, cost, revenue, net,
    margin: revenue ? net / revenue : 0,
    subsidyYear: subsidyWeek * weeks,
    privateYear: tuition * weeks,
    gapYear: (tuition - subsidyWeek) * weeks,
    gapPct: tuition ? (tuition - subsidyWeek) / tuition : 0,
    netPerChildYear: enrolled ? net / enrolled : 0,
    unitCostWeek,
    netSubsidyChildYear: (subsidyWeek - unitCostWeek) * weeks,
    netPrivateChildYear: (tuition - unitCostWeek) * weeks,
    breakevenShare,
    breakevenRate,
    costPerTeacherWeek: teachers ? staff / teachers / weeks : 0,
    revenuePerTeacherWeek: teachers ? revenue / teachers / weeks : 0,
  };
}

export function ccdfMaxWage({ rate, ratio, payrollShare, hoursPerDay, daysPerWeek, coverage, burden }) {
  const r = Math.max(0, num(rate));
  const ratioN = Math.max(0.5, num(ratio, 4));
  const share = clamp(num(payrollShare, 0.6), 0, 1);
  const weeklyHours = Math.max(1, num(hoursPerDay, 10) * num(daysPerWeek, 5) * num(coverage, 1.1));
  return (r * ratioN * share) / (weeklyHours * (1 + Math.max(0, num(burden, 0.2))));
}

export function payrollModel(p) {
  const children = Math.max(1, num(p.children, 8));
  const teachers = teachersFor(children, p.ratio);
  const teaching = staffCost({
    teachers, wage: p.wage, burden: p.burden, hoursPerDay: p.hoursPerDay,
    daysPerWeek: p.daysPerWeek, weeks: p.weeks, coverage: p.coverage,
  });
  const payroll = teaching * (1 + Math.max(0, num(p.supportPct)));
  const revenueTuition = children * Math.max(0, num(p.tuitionWeek)) * p.weeks;
  const revenueCcdf = children * Math.max(0, num(p.ccdfWeek)) * p.weeks;
  const share = clamp(num(p.payrollShare, 0.6), 0.01, 1);
  const weeklyHours = Math.max(1, num(p.hoursPerDay) * num(p.daysPerWeek) * num(p.coverage));
  const divisor =
    teachers * weeklyHours * p.weeks * (1 + Math.max(0, num(p.burden))) * (1 + Math.max(0, num(p.supportPct)));
  return {
    children, teachers,
    childrenPerTeacher: children / teachers,
    teaching, payroll,
    payrollPerChild: payroll / children,
    payrollPerChildWeek: payroll / children / Math.max(1, p.weeks),
    payrollShareTuition: revenueTuition ? payroll / revenueTuition : 0,
    payrollShareCcdf: revenueCcdf ? payroll / revenueCcdf : 0,
    maxWageTuition: divisor ? (share * revenueTuition) / divisor : 0,
    maxWageCcdf: divisor ? (share * revenueCcdf) / divisor : 0,
    weeklyHours,
  };
}

export function ratioRows({ children, wage, burden, hoursPerDay, daysPerWeek, weeks, coverage, supportPct, tuitionWeek, ratios }) {
  const c = Math.max(1, num(children, 8));
  return ratios.map((ratio) => {
    const teachers = teachersFor(c, ratio);
    const teaching = staffCost({ teachers, wage, burden, hoursPerDay, daysPerWeek, weeks, coverage });
    const payroll = teaching * (1 + Math.max(0, num(supportPct)));
    const revenue = c * Math.max(0, num(tuitionWeek)) * weeks;
    return {
      ratio, teachers,
      payroll,
      payrollPerChildYear: payroll / c,
      share: revenue ? payroll / revenue : 0,
      breakevenTuitionWeek: payroll / (c * Math.max(1, weeks)),
    };
  });
}

export function capacityModel(p) {
  const capacity = Math.max(1, num(p.capacity, 60));
  const rows = p.rows.map((share) => {
    const children = Math.max(0, Math.min(capacity, capacity * share));
    const teachers = teachersFor(children, p.ratio);
    const staffYear = staffCost({
      teachers, wage: p.wage, burden: p.burden, hoursPerDay: p.hoursPerDay,
      daysPerWeek: p.daysPerWeek, weeks: p.weeks, coverage: p.coverage,
    });
    const staff = (staffYear * (1 + Math.max(0, num(p.supportPct)))) / 12;
    const revenue = children * Math.max(0, num(p.tuitionMonth));
    const variable = children * Math.max(0, num(p.variableMonth));
    const fixed = Math.max(0, num(p.fixedMonth));
    const profit = revenue - staff - variable - fixed;
    return {
      share, children, teachers, revenue, staff, variable, fixed, profit,
      margin: revenue ? profit / revenue : 0,
    };
  });

  const profits = [];
  for (let children = 0; children <= Math.floor(capacity); children += 1) {
    const teachers = teachersFor(children, p.ratio);
    const staffYear = staffCost({
      teachers, wage: p.wage, burden: p.burden, hoursPerDay: p.hoursPerDay,
      daysPerWeek: p.daysPerWeek, weeks: p.weeks, coverage: p.coverage,
    });
    const staff = (staffYear * (1 + Math.max(0, num(p.supportPct)))) / 12;
    profits.push(
      children * Math.max(0, num(p.tuitionMonth)) -
        children * Math.max(0, num(p.variableMonth)) -
        staff -
        Math.max(0, num(p.fixedMonth))
    );
  }

  const firstProfitable = profits.findIndex((v) => v >= 0);
  let breakeven = null;
  let runningMin = null;
  for (let children = profits.length - 1; children >= 0; children -= 1) {
    runningMin = runningMin === null ? profits[children] : Math.min(runningMin, profits[children]);
    if (runningMin >= 0) breakeven = children;
  }

  return {
    rows,
    breakevenChildren: breakeven,
    breakevenShare: breakeven === null ? null : breakeven / capacity,
    firstProfitable: firstProfitable < 0 ? null : firstProfitable,
    capacity,
  };
}

export function tuitionModel(p) {
  const group = Math.max(1, num(p.group, 12));
  const occupancy = clamp(num(p.occupancy, 0.85), 0.1, 1);
  const enrolled = group * occupancy;
  const teachers = teachersFor(enrolled, p.ratio);
  const staffYear = staffCost({
    teachers, wage: p.wage, burden: p.burden, hoursPerDay: p.hoursPerDay,
    daysPerWeek: p.daysPerWeek, weeks: p.weeks, coverage: p.coverage,
  });
  const payrollYear = staffYear * (1 + Math.max(0, num(p.supportPct)));
  const overheadYear = Math.max(0, num(p.overheadMonth)) * 12;
  const variableYear = enrolled * Math.max(0, num(p.variableWeek)) * Math.max(1, p.weeks);
  const costYear = payrollYear + overheadYear + variableYear;
  const costPerChildYear = costYear / enrolled;
  const margin = clamp(num(p.targetMargin, 0.15), 0, 0.9);
  const priceYear = costPerChildYear / (1 - margin);
  const market = num(p.marketAnnual) || null;
  return {
    enrolled, teachers, payrollYear, overheadYear, variableYear, costYear,
    costPerChildYear,
    costPerChildWeek: costPerChildYear / Math.max(1, p.weeks),
    priceYear,
    priceMonth: priceYear / 12,
    priceWeek: priceYear / Math.max(1, p.weeks),
    marketMargin: market ? 1 - costPerChildYear / market : null,
    marketCostRoom: market ? market / (1 - margin) : null,
    ccdfVsPrice: p.ccdfWeek ? num(p.ccdfWeek) / (priceYear / Math.max(1, p.weeks)) : null,
  };
}

export function fmtMoney(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const n = Number(value);
  const body = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return n < 0 ? `−$${body}` : `$${body}`;
}

export function fmtNumber(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return Number(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtPct(value, digits = 0) {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const n = value * 100;
  return `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(digits)}%`;
}
