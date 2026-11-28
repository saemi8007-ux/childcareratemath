/**
 * ChildcareRateMath UI layer.
 *
 * Each calculator page renders <form data-calculator="..."> with inputs tagged
 * data-field="...", and an empty box tagged data-results="...". This file reads
 * the inputs, calls engine.js and writes the result HTML. No framework, no
 * network calls except one shared fetch of the state data file.
 */
import {
  subsidyScenario,
  ccdfMaxWage,
  payrollModel,
  ratioRows,
  capacityModel,
  tuitionModel,
  teachersFor,
  DEFAULTS,
  AGE_ROOM,
  fmtMoney,
  fmtNumber,
  fmtPct,
  num,
  clamp,
} from './engine.js';

const dataUrl = new URL('../data/state-childcare-rates.json', import.meta.url);
let DOC = null;
let dataPromise = null;

function loadData() {
  if (!dataPromise) {
    dataPromise = fetch(dataUrl)
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('state data unavailable'))))
      .then((doc) => {
        DOC = doc;
        document.dispatchEvent(new CustomEvent('rates:ready'));
        return doc;
      })
      .catch(() => null);
  }
  return dataPromise;
}

/* ------------------------------------------------------------------ helpers */

const $ = (root, selector) => root.querySelector(selector);

function field(form, name) {
  return form.querySelector(`[data-field="${name}"]`);
}

function val(form, name, fallback = 0) {
  const el = field(form, name);
  return el ? num(el.value, fallback) : fallback;
}

function text(form, name, fallback = '') {
  const el = field(form, name);
  return el ? String(el.value) : fallback;
}

function setVal(form, name, value) {
  const el = field(form, name);
  if (el && value !== undefined && value !== null && value !== '') el.value = value;
}

function money(value, digits = 0) {
  return fmtMoney(value, digits);
}

function signed(value, digits = 0) {
  if (!Number.isFinite(value)) return '—';
  const sign = value < 0 ? '−' : '';
  return `${sign}${fmtMoney(Math.abs(value), digits)}`;
}

function stat(label, value, hint = '', tone = '') {
  return `<div class="stat${tone ? ` stat--${tone}` : ''}">
    <span class="stat__label">${label}</span>
    <span class="stat__value">${value}</span>
    ${hint ? `<span class="stat__hint">${hint}</span>` : ''}
  </div>`;
}

function hero(label, value, hint = '', tone = '') {
  return `<div class="result-hero${tone ? ` result-hero--${tone}` : ''}">
    <span class="result-hero__label">${label}</span>
    <span class="result-hero__value">${value}</span>
    ${hint ? `<span class="result-hero__hint">${hint}</span>` : ''}
  </div>`;
}

function table(headers, rows, className = '') {
  const head = headers.map((h) => `<th scope="col">${h}</th>`).join('');
  const body = rows
    .map((row) => {
      const cls = row.class ? ` class="${row.class}"` : '';
      const cells = row.cells || row;
      return `<tr${cls}>${cells
        .map((cell, i) => (i === 0 ? `<th scope="row">${cell}</th>` : `<td>${cell}</td>`))
        .join('')}</tr>`;
    })
    .join('');
  return `<div class="table-wrap"><table class="data-table ${className}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const AGE_LABEL = { infant: 'infant', toddler: 'toddler', preschool: 'preschool' };

/* ------------------------------------------------------- state / age syncing */

function stateRecord(code) {
  if (!DOC) return null;
  if (!code || code === 'US') {
    return {
      code: 'US',
      name: 'U.S. median',
      ccdf: {
        infantCenter: DOC.national.ccdfInfantCenter,
        toddlerCenter: DOC.national.ccdfToddlerCenter,
        preschoolCenter: DOC.national.ccdfPreschoolCenter,
      },
      market: {
        infant: DOC.national.marketInfant,
        toddler: DOC.national.marketToddler,
        preschool: DOC.national.marketPreschool,
      },
      ratios: {
        infant: DOC.national.ratioInfant,
        toddler: DOC.national.ratioToddler,
        preschool: DOC.national.ratioPreschool,
      },
    };
  }
  return DOC.states.find((s) => s.code === code) || null;
}

function dataFor(form) {
  const code = text(form, 'state', 'US');
  const age = text(form, 'age', 'infant');
  const rec = stateRecord(code);
  if (!rec) return null;
  const ccdf = rec.ccdf[`${age}Center`];
  const market = rec.market[age];
  return {
    code: rec.code,
    name: rec.name,
    age,
    label: AGE_LABEL[age] || age,
    ccdf,
    market,
    marketWeek: market ? market / 52 : null,
    marketMonth: market ? market / 12 : null,
    ratio: rec.ratios[age],
    note: rec.ccdfNote || '',
  };
}

function syncFromSelection(form, { force = false } = {}) {
  const info = dataFor(form);
  if (!info) return;
  const ratioEl = field(form, 'ratio');
  if (ratioEl && (force || ratioEl.dataset.auto !== 'false')) ratioEl.value = info.ratio;

  const ccdfEl = field(form, 'rate');
  if (ccdfEl && info.ccdf && (force || ccdfEl.dataset.auto !== 'false')) ccdfEl.value = info.ccdf;

  const ccdf2 = field(form, 'ccdf');
  if (ccdf2 && info.ccdf && (force || ccdf2.dataset.auto !== 'false')) ccdf2.value = info.ccdf;

  const tuitionEl = field(form, 'tuition');
  if (tuitionEl && info.marketWeek && (force || tuitionEl.dataset.auto !== 'false')) {
    tuitionEl.value = info.marketWeek.toFixed(2);
  }

  const tuition2 = field(form, 'tuitionWeek');
  if (tuition2 && info.marketWeek && (force || tuition2.dataset.auto !== 'false')) {
    tuition2.value = info.marketWeek.toFixed(2);
  }

  const marketMonth = field(form, 'tuitionMonth');
  if (marketMonth && info.marketMonth && (force || marketMonth.dataset.auto !== 'false')) {
    marketMonth.value = Math.round(info.marketMonth);
  }

  const marketYear = field(form, 'marketAnnual');
  if (marketYear && info.market && (force || marketYear.dataset.auto !== 'false')) marketYear.value = info.market;

  const note = form.querySelector('[data-role="state-note"]');
  if (note && DOC) {
    const bits = [`${info.name}`];
    if (info.ccdf) bits.push(`CCDF ${info.label} rate ${money(info.ccdf)}/week`);
    else bits.push('no statewide CCDF base rate reported');
    if (info.market) bits.push(`market price ${money(info.market)}/year (${money(info.marketWeek)}/week)`);
    bits.push(`1:${info.ratio} ratio`);
    note.textContent = `${bits.join(' · ')}. Every number stays editable.`;
  }
}

/* ------------------------------------------------------------- calculators */

function renderSubsidy(form) {
  const info = dataFor(form);
  const weeks = val(form, 'weeks', 52);
  const r = subsidyScenario({
    rate: val(form, 'rate'),
    copay: val(form, 'copay'),
    tuition: val(form, 'tuition'),
    capacity: val(form, 'capacity', 8),
    attendance: val(form, 'attendance', 85) / 100,
    subsidyShare: val(form, 'subsidyShare', 50) / 100,
    weeks,
    ratio: val(form, 'ratio', 4),
    wage: val(form, 'wage', DEFAULTS.wage),
    burden: val(form, 'burden', 20) / 100,
    hoursPerDay: val(form, 'hours', 8),
    daysPerWeek: val(form, 'days', 5),
    coverage: 1.08,
    overheadMonth: val(form, 'overhead', 1200),
    variableWeek: val(form, 'variable', 40),
    supportPct: val(form, 'support', 15) / 100,
  });

  const tone = r.net >= 0 ? 'good' : 'bad';
  const sharePct = val(form, 'subsidyShare', 50);
  const beShare = r.breakevenShare;
  let beText;
  if (!Number.isFinite(beShare)) {
    beText = 'A subsidy mix cannot close the gap: even a fully private room does not cover this cost structure.';
  } else if (beShare <= 0) {
    beText = 'Profitable at any mix: the private tuition alone already covers the room.';
  } else if (beShare > 1) {
    beText = `Never breaks even on subsidy alone: at a ${money(val(form, 'rate'))} weekly rate the room loses money even at 100% subsidy.`;
  } else {
    beText = `Breaks even at a ${fmtPct(beShare, 0)} subsidy mix (${Math.ceil(r.enrolled * beShare)} of ${Math.round(r.enrolled)} enrolled children on CCDF).`;
  }

  const perChildRows = [
    ['Annual revenue', money(r.subsidyYear), money(r.privateYear)],
    ['Cost allocated per child', money(r.unitCostWeek * weeks), money(r.unitCostWeek * weeks)],
    ['Net per child per year', signed(r.netSubsidyChildYear), signed(r.netPrivateChildYear)],
    ['Net per child per week', signed(r.netSubsidyChildYear / weeks, 2), signed(r.netPrivateChildYear / weeks, 2)],
  ];

  return `
    ${hero(
      `Net per classroom, per year — ${r.enrolled.toFixed(1)} children, ${fmtPct(val(form, 'subsidyShare', 50) / 100, 0)} on subsidy`,
      signed(r.net),
      `${money(r.revenue)} revenue against ${money(r.cost)} of cost · margin ${fmtPct(r.margin, 1)}`,
      tone
    )}
    <div class="stats">
      ${stat('Subsidy revenue per child', money(r.subsidyYear) + '/yr', `${money(val(form, 'rate'))} state rate + ${money(val(form, 'copay'))} copay × ${weeks} weeks`)}
      ${stat('Private tuition per child', money(r.privateYear) + '/yr', `${money(val(form, 'tuition'), 2)} per week × ${weeks} weeks`)}
      ${stat('Subsidy gap per child', signed(r.gapYear) + '/yr',
        r.gapYear > 0 ? `${fmtPct(r.gapPct, 0)} below private tuition` : `state pays ${fmtPct(-r.gapPct, 0)} above private tuition`,
        r.gapYear > 0 ? 'warn' : 'good')}
      ${stat('Cost per child-week', money(r.unitCostWeek, 2), `${money(r.cost)} total ÷ ${Math.round(r.enrolled * weeks)} child-weeks`)}
      ${stat('Break-even subsidy mix', !Number.isFinite(beShare) ? '—' : beShare > 1 ? 'Never' : beShare <= 0 ? '0%' : fmtPct(beShare, 0),
        !Number.isFinite(beShare) ? 'cost and revenue never meet' : beShare > 1 ? 'no mix covers this cost' : 'share of enrolled children on CCDF')}
      ${stat('Break-even CCDF rate', Number.isFinite(r.breakevenRate) ? money(r.breakevenRate) + '/wk' : '—', 'to cover cost at your current mix')}
    </div>
    ${table(['Per child, per year', 'CCDF-subsidised child', 'Private-pay child'], perChildRows)}
    <div class="callout callout--${r.net >= 0 ? 'teal' : 'accent'}">
      <h3>What the mix has to be</h3>
      <p>${beText}</p>
      <p class="fine">Staff are stepped: ${r.teachers} teacher${r.teachers === 1 ? '' : 's'} for ${r.enrolled.toFixed(1)} children at 1:${val(form, 'ratio')}, paid ${money(val(form, 'wage'), 2)}/hour for ${val(form, 'hours')} paid hours a day, ${val(form, 'days')} days a week, ${weeks} weeks, plus ${val(form, 'burden')}% payroll burden, ${val(form, 'support')}% non-teaching staff and 8% relief coverage. Teaching payroll including the non-teaching allocation is ${money(r.costPerTeacherWeek)} per teacher-week, against ${money(r.revenuePerTeacherWeek)} of total revenue per teacher-week.</p>
    </div>`;
}

function renderPayroll(form) {
  const children = val(form, 'children', 8);
  const wage = val(form, 'wage', DEFAULTS.wage);
  const weeks = val(form, 'weeks', 52);
  const base = {
    children,
    wage,
    burden: val(form, 'burden', 20) / 100,
    hoursPerDay: val(form, 'hours', 8),
    daysPerWeek: val(form, 'days', 5),
    weeks,
    coverage: 1.08,
    supportPct: val(form, 'support', 15) / 100,
    payrollShare: val(form, 'payrollShare', 60) / 100,
  };
  const r = payrollModel({
    ...base,
    ratio: val(form, 'ratio', 4),
    tuitionWeek: val(form, 'tuitionWeek'),
    ccdfWeek: val(form, 'ccdf'),
  });
  const shares = [55, 60, 65].map((p) => {
    const w = ccdfMaxWage({
      rate: val(form, 'ccdf'),
      ratio: val(form, 'ratio', 4),
      payrollShare: p / 100,
      hoursPerDay: base.hoursPerDay,
      daysPerWeek: base.daysPerWeek,
      coverage: base.coverage,
      burden: base.burden,
    });
    return [`${p}% of CCDF revenue`, money(w, 2) + '/hour', `${money(val(form, 'ccdf'))} × ${val(form, 'ratio')} children = ${money(val(form, 'ccdf') * val(form, 'ratio'))} per teacher-week`];
  });

  const rows = ratioRows({
    ...base,
    tuitionWeek: val(form, 'tuitionWeek'),
    ratios: [3, 4, 5, 6, 8, 10, 12, 15],
  }).map((row) => ({
    cells: [
      `1:${row.ratio}`,
      row.teachers,
      money(row.payroll),
      fmtPct(row.share, 0),
      money(row.payrollPerChildYear),
      money(row.breakevenTuitionWeek, 2),
    ],
    class: row.ratio === val(form, 'ratio', 4) ? 'is-best' : '',
  }));

  const gap = r.maxWageCcdf - wage;

  return `
    ${hero(
      `Annual payroll for a ${fmtNumber(children)}-child ${text(form, 'age')} room`,
      money(r.payroll),
      `${r.teachers} teacher${r.teachers === 1 ? '' : 's'} at ${money(wage, 2)}/hour, ${fmtNumber(r.childrenPerTeacher, 1)} children per teacher`,
      'plain'
    )}
    <div class="stats">
      ${stat('Payroll per child', money(r.payrollPerChild) + '/yr', `${money(r.payrollPerChildWeek)} per child-week`)}
      ${stat('Payroll share of tuition', fmtPct(r.payrollShareTuition, 0), `at ${money(val(form, 'tuitionWeek'))}/week tuition`)}
      ${stat('Payroll share of CCDF', fmtPct(r.payrollShareCcdf, 0), `at ${money(val(form, 'ccdf'))}/week CCDF rate`)}
      ${stat(`Max wage at ${val(form, 'payrollShare', 60)}% of CCDF`, money(r.maxWageCcdf, 2) + '/hr', gap < 0 ? `${money(Math.abs(gap), 2)} below the wage you entered` : `${money(gap, 2)} of headroom`, gap < 0 ? 'warn' : 'good')}
      ${stat(`Max wage at ${val(form, 'payrollShare', 60)}% of tuition`, money(r.maxWageTuition, 2) + '/hr', 'what private tuition supports')}
      ${stat('Weekly paid hours per teacher', fmtNumber(r.weeklyHours, 0), `${val(form, 'hours')} hours × ${val(form, 'days')} days + 8% relief`)}
    </div>
    ${table(['Payroll share of CCDF revenue', 'Hourly wage it allows', 'Revenue per teacher-week'], shares)}
    ${table(['Ratio', 'Teachers', 'Annual payroll', 'Share of tuition', 'Payroll per child', 'Break-even tuition/wk'], rows,
      'data-table--compact')}
    <div class="callout callout--${gap < 0 ? 'accent' : 'teal'}">
      <h3>${gap < 0 ? 'The ratio and the rate do not both fit' : 'This room can pay the wage'}</h3>
      <p>${gap < 0
        ? `At ${val(form, 'ratio')}:1 and a ${money(val(form, 'ccdf'))} weekly CCDF rate, a ${val(form, 'payrollShare', 60)}% payroll share supports ${money(r.maxWageCcdf, 2)} an hour. Paying ${money(wage, 2)} pushes payroll to ${fmtPct(r.payrollShareCcdf, 0)} of subsidy revenue — the gap has to come from private tuition, add-on payments, or a lower staffing level than the rule requires (which is not allowed).`
        : `At ${val(form, 'ratio')}:1 and a ${money(val(form, 'ccdf'))} weekly CCDF rate, ${money(r.maxWageCcdf, 2)} an hour keeps payroll at ${val(form, 'payrollShare', 60)}% of subsidy revenue, ${money(gap, 2)} above the wage you entered.`}</p>
    </div>`;
}

function renderCapacity(form) {
  const capacity = val(form, 'capacity', 60);
  const current = clamp(val(form, 'current', 85) / 100, 0.05, 1);
  const r = capacityModel({
    capacity,
    tuitionMonth: val(form, 'tuitionMonth'),
    variableMonth: val(form, 'variableMonth', 170),
    fixedMonth: val(form, 'fixedMonth', 18000),
    ratio: val(form, 'ratio', 6),
    wage: val(form, 'wage', DEFAULTS.wage),
    burden: val(form, 'burden', 20) / 100,
    hoursPerDay: val(form, 'hours', 8),
    daysPerWeek: val(form, 'days', 5),
    weeks: val(form, 'weeks', 52),
    coverage: 1.08,
    supportPct: val(form, 'support', 15) / 100,
    rows: [0.6, 0.7, 0.8, 0.85, 0.9, 0.95, 1.0],
  });

  const atCurrent = capacityModel({
    capacity,
    tuitionMonth: val(form, 'tuitionMonth'),
    variableMonth: val(form, 'variableMonth', 170),
    fixedMonth: val(form, 'fixedMonth', 18000),
    ratio: val(form, 'ratio', 6),
    wage: val(form, 'wage', DEFAULTS.wage),
    burden: val(form, 'burden', 20) / 100,
    hoursPerDay: val(form, 'hours', 8),
    daysPerWeek: val(form, 'days', 5),
    weeks: val(form, 'weeks', 52),
    coverage: 1.08,
    supportPct: val(form, 'support', 15) / 100,
    rows: [current],
  }).rows[0];

  const be = r.breakevenChildren;
  const rows = r.rows.map((row) => ({
    cells: [
      `${Math.round(row.share * 100)}%`,
      row.children.toFixed(1),
      row.teachers,
      money(row.revenue),
      money(row.staff),
      money(row.variable),
      money(row.fixed),
      signed(row.profit),
      fmtPct(row.margin, 0),
    ],
    class: be !== null && row.children >= be && (row.share - 0.6) < 0.05 ? 'is-best' : '',
  }));

  const contribution = val(form, 'tuitionMonth') - val(form, 'variableMonth');

  return `
    ${hero(
      `Monthly profit at ${fmtPct(current, 0)} enrollment`,
      signed(atCurrent.profit),
      `${atCurrent.children.toFixed(1)} of ${fmtNumber(capacity)} places filled · margin ${fmtPct(atCurrent.margin, 0)}`,
      atCurrent.profit >= 0 ? 'good' : 'bad'
    )}
    <div class="stats">
      ${stat('Break-even enrollment', be === null ? 'Not reachable' : `${be} children`,
        be === null ? 'no enrollment covers fixed cost at this price'
          : `${fmtPct(be / capacity, 0)} of ${fmtNumber(capacity)} places${r.firstProfitable !== null && r.firstProfitable !== be ? ` · first profitable at ${r.firstProfitable}, but the next staffing step pushes it back into the red` : ''}`)}
      ${stat('Monthly revenue', money(atCurrent.revenue), `${money(val(form, 'tuitionMonth'))} per child-month`)}
      ${stat('Monthly staff cost', money(atCurrent.staff), `${atCurrent.teachers} teachers at ${val(form, 'ratio')}:1`)}
      ${stat('Contribution per child', money(contribution), `tuition minus ${money(val(form, 'variableMonth'))} variable cost`, 'good')}
      ${stat('Fixed cost per month', money(val(form, 'fixedMonth')), 'rent, insurance, admin, utilities')}
      ${stat('Empty-place cost', money(val(form, 'fixedMonth') / Math.max(1, capacity)), 'fixed cost carried by each licensed place')}
    </div>
    ${table(['Enrollment', 'Children', 'Teachers', 'Revenue', 'Staff', 'Variable', 'Fixed', 'Profit', 'Margin'], rows)}
    <div class="callout callout--accent">
      <h3>Why the margin jumps between staffing steps</h3>
      <p>Each extra child adds about ${money(contribution)} a month until the next teacher is hired — at ${val(form, 'ratio')}:1 that is every ${val(form, 'ratio')} children, and each step adds ${money(atCurrent.staff / Math.max(1, atCurrent.teachers))} a month of payroll. ${be === null
        ? 'At this price the steps are never absorbed, so no enrollment level is sustainably profitable.'
        : `So the first profitable level is ${r.firstProfitable === null ? 'above capacity' : `${r.firstProfitable} children`}, but the center is not safe from steps until ${be} children (${fmtPct(be / capacity, 0)} of capacity), where profit stays positive all the way to full.`}</p>
    </div>`;
}

function renderTuition(form) {
  const weeks = val(form, 'weeks', 52);
  const base = {
    ratio: val(form, 'ratio', 4),
    group: val(form, 'group', AGE_ROOM[text(form, 'age', 'infant')] || 12),
    wage: val(form, 'wage', DEFAULTS.wage),
    burden: val(form, 'burden', 20) / 100,
    hoursPerDay: val(form, 'hours', 8),
    daysPerWeek: val(form, 'days', 5),
    weeks,
    coverage: 1.08,
    occupancy: val(form, 'occupancy', 85) / 100,
    variableWeek: val(form, 'variable', 40),
    overheadMonth: val(form, 'overhead', 1200),
    supportPct: val(form, 'support', 15) / 100,
    marketAnnual: val(form, 'marketAnnual'),
    ccdfWeek: val(form, 'ccdf'),
  };
  const margin = val(form, 'margin', 15) / 100;
  const r = tuitionModel({ ...base, targetMargin: margin });

  const marginRows = [5, 10, 15, 20, 25, 30].map((m) => {
    const row = tuitionModel({ ...base, targetMargin: m / 100 });
    return {
      cells: [
        `${m}%`,
        money(row.priceWeek, 2),
        money(row.priceMonth),
        money(row.priceYear),
        row.marketMargin !== null ? fmtPct(row.marketMargin, 0) : '—',
      ],
      class: m === Math.round(margin * 100) ? 'is-best' : '',
    };
  });

  const vsMarket = r.marketCostRoom !== null ? r.priceYear / r.marketCostRoom - 1 : null;

  return `
    ${hero(
      `Weekly tuition for a ${fmtPct(margin, 0)} margin`,
      money(r.priceWeek, 2),
      `${money(r.priceMonth)} a month · ${money(r.priceYear)} a year for ${text(form, 'age') === 'infant' ? 'an' : 'a'} ${text(form, 'age')} place`,
      'plain'
    )}
    <div class="stats">
      ${stat('Cost per child', money(r.costPerChildYear) + '/yr', `${money(r.costPerChildWeek, 2)} per child-week`)}
      ${stat('Your staff cost', money(r.payrollYear), `${r.teachers} teachers, ${fmtNumber(r.enrolled, 1)} children enrolled`)}
      ${stat('Break-even tuition', money(r.costPerChildYear / weeks, 2) + '/wk', 'the floor: 0% margin')}
      ${stat('State market price', val(form, 'marketAnnual') ? money(val(form, 'marketAnnual')) + '/yr' : '—', val(form, 'marketAnnual') ? `${money(val(form, 'marketAnnual') / 52, 2)} per week` : 'no published state average')}
      ${stat('Margin at market price', r.marketMargin !== null ? fmtPct(r.marketMargin, 0) : '—', r.marketMargin !== null ? `if you charge ${money(val(form, 'marketAnnual') / 52, 2)}/week` : '', r.marketMargin !== null && r.marketMargin < margin ? 'warn' : 'good')}
      ${stat('CCDF vs this price', r.ccdfVsPrice !== null ? fmtPct(r.ccdfVsPrice, 0) : '—', 'subsidy rate as a share of the price you need')}
    </div>
    ${table(['Target margin', 'Weekly', 'Monthly', 'Annual', 'Margin at market'], marginRows)}
    <div class="callout callout--${vsMarket !== null && vsMarket > 0.1 ? 'accent' : 'teal'}">
      <h3>${vsMarket === null ? 'Check it against your own market survey' : vsMarket > 0 ? 'Your cost-based price sits above the state average' : 'The state average leaves room'}</h3>
      <p>${vsMarket === null
        ? 'No state average price is published for this age group, so compare the figure with your own market survey and with what neighbouring centers charge.'
        : `The cost-based price is ${fmtPct(Math.abs(vsMarket), 0)} ${vsMarket > 0 ? 'above' : 'below'} the state average of ${money(val(form, 'marketAnnual'))} a year. ${vsMarket > 0 ? 'Every dollar above the local market is a place you have to fill with waitlist demand, a niche (extended hours, special needs, dual-language) or a subsidy contract — not with a nicer brochure.' : 'That gap is either margin, a wage increase you have been postponing, or a signal that the market will not bear a higher price.'}`}</p>
      <p class="fine">The price includes ${val(form, 'occupancy')}% occupancy: you staff for the enrolled children but spread overhead across the same children. Cutting occupancy raises the cost per child and the tuition you need.</p>
    </div>`;
}

const RENDERERS = {
  subsidy: renderSubsidy,
  payroll: renderPayroll,
  capacity: renderCapacity,
  tuition: renderTuition,
};

function render(form) {
  const kind = form.dataset.calculator;
  const target = document.querySelector(`[data-results="${kind}"]`);
  if (!target || !RENDERERS[kind]) return;
  try {
    target.innerHTML = RENDERERS[kind](form);
  } catch (error) {
    target.innerHTML = `<div class="callout callout--accent"><h3>Check the inputs</h3><p>One of the numbers is out of range. Reset the calculator and try again.</p></div>`;
  }
}

function boost(form) {
  form.querySelectorAll('[data-field]').forEach((el) => {
    el.addEventListener('input', () => render(form));
    el.addEventListener('change', () => render(form));
    if (el.type === 'number') el.addEventListener('change', () => { el.dataset.auto = 'false'; });
  });
  const stateSel = form.querySelector('[data-role="state"]');
  const ageSel = form.querySelector('[data-field="age"]');
  if (stateSel) {
    stateSel.addEventListener('change', () => {
      form.querySelectorAll('[data-field]').forEach((el) => { el.dataset.auto = 'true'; });
      syncFromSelection(form, { force: true });
      render(form);
    });
  }
  if (ageSel) {
    ageSel.addEventListener('change', () => {
      syncFromSelection(form, { force: true });
      render(form);
    });
  }
  form.addEventListener('reset', () => {
    window.setTimeout(() => {
      form.querySelectorAll('[data-field]').forEach((el) => { el.dataset.auto = 'true'; });
      syncFromSelection(form, { force: true });
      render(form);
    }, 0);
  });

  const params = new URLSearchParams(window.location.search);
  const wanted = params.get('state');
  if (wanted && stateSel) {
    const option = Array.from(stateSel.options).find((o) => o.value.toUpperCase() === wanted.toUpperCase());
    if (option) stateSel.value = option.value;
  }
  syncFromSelection(form, { force: true });
  render(form);
}

/* --------------------------------------------------------------- site chrome */

function initNav() {
  const toggle = document.querySelector('[data-nav-toggle]');
  const nav = document.querySelector('[data-nav]');
  if (!toggle || !nav) return;
  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
}

function initPrint() {
  document.querySelectorAll('[data-print]').forEach((button) => {
    button.addEventListener('click', () => window.print());
  });
}

function initStateFilter() {
  const input = document.querySelector('[data-state-filter]');
  const body = document.querySelector('[data-state-table] tbody');
  if (!input || !body) return;
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    body.querySelectorAll('tr').forEach((row) => {
      const hit = row.textContent.toLowerCase().includes(q);
      row.hidden = !hit;
      if (hit) shown += 1;
    });
    const out = document.querySelector('[data-state-count]');
    if (out) out.textContent = `${shown} of ${body.querySelectorAll('tr').length} jurisdictions`;
  });
}

function boot() {
  initNav();
  initPrint();
  initStateFilter();
  loadData().then(() => {
    document.querySelectorAll('form[data-calculator]').forEach(boost);
  });
  // Charts/notes that need data but no calculator
  loadData().then(() => {
    document.querySelectorAll('[data-needs-rates]').forEach((el) => el.removeAttribute('hidden'));
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
