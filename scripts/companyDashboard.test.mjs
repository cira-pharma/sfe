// Run: npm run test:company-dashboard   (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict'
import * as c from '../src/features/dashboard/companyMath.ts'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok -', name) }
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)
const kpi = (m, r, l, o = {}) => ({ m, r, l, g: 1, list: 100, covered: 80, valid: 60, target: 100, visits: 90, expected: 100, am: 20, pm: 90, days_am: 10, days_pm: 10, miss_am: 0, miss_pm: 0, leave: 0, ow: 0, act: 0, ...o })
const sale = (m, r, l, s, tg, g = 1) => ({ m, l, g, r, s, t: tg })
const data = (o = {}) => ({
  year: 2026, years: [2026], last_sales: 8, kpi: [], sales: [], products: [], territories: [], coaching: [], org: [], teams: [],
  reps: [{ id: 1, n: 'Ali', active: true, hired: '2020-01-01' }, { id: 2, n: 'Mona', active: true, hired: '2026-06-01' }, { id: 3, n: 'Zed', active: false, hired: null }],
  managers: [], lines: [], product_names: [{ id: 9, n: 'Gel' }, { id: 8, n: 'Oil' }, { id: 7, n: 'Tab' }], ...o,
})

t('periods end at the last month with sales; an unfinished quarter says so', () => {
  const p = c.periodOptions(11)
  assert.deepEqual(p.slice(0, 5).map((x) => [x.key, x.from, x.to]), [['ytd', 1, 11], ['q1', 1, 3], ['q2', 4, 6], ['q3', 7, 9], ['q4', 10, 11]])
  assert.equal(p[4].label, 'Q4 so far, to Nov')
  assert.equal(p.length, 16)
  assert.deepEqual(c.periodOptions(0), [])
  assert.equal(c.periodOptions(1)[0].label, 'Year to date, Jan')
})

t('Total KPI is 50/35/15 on sums over the months, never an average of ratios; Ach CR is not capped', () => {
  const k = c.kpiOf([kpi(1, 1, 1), kpi(2, 1, 1, { valid: 300, target: 300, visits: 210, expected: 100 })])
  near(k.pcf, 360 / 400); near(k.coverage, 0.8); near(k.ach_cr, 1.5)
  near(k.total, 0.9 * 0.5 + 0.8 * 0.35 + 1.5 * 0.15)
  assert.equal(c.kpiOf([]).total, null)
})

t('a limit counts as high; the four groups', () => {
  assert.equal(c.quadrantOf(1, 0.7, 1, 0.7), 'hh')
  assert.equal(c.quadrantOf(1, 0.69, 1, 0.7), 'hl')
  assert.equal(c.quadrantOf(0.99, 0.7, 1, 0.7), 'lh')
  assert.equal(c.quadrantOf(0.99, 0.69, 1, 0.7), 'll')
})

t('points: vacant sales and resigned reps left out, line and manager of the last month, only the period counts', () => {
  const d = data({
    kpi: [kpi(1, 1, 1), kpi(2, 1, 2), kpi(2, 2, 1), kpi(2, 3, 1), kpi(9, 1, 2, { visits: 0 })],
    sales: [sale(1, 1, 1, 50, 100, 5), sale(2, 1, 2, 150, 100, 6), sale(2, 2, 1, 10, 100), sale(2, 3, 1, 10, 100), sale(2, null, 1, 99, 100)],
  })
  const o = { highSales: 1, highKpi: 0.5, resigned: false }
  const p = c.repPoints(d, { from: 1, to: 8 }, null, o)
  assert.deepEqual(p.map((x) => [x.name, x.ach, x.line, x.manager, x.months, x.q, x.isNew]), [['Ali', 1, 2, 6, 2, 'hh', false], ['Mona', 0.1, 1, 1, 1, 'lh', true]])
  assert.equal(c.repPoints(d, { from: 1, to: 8 }, null, { ...o, resigned: true }).length, 3)
  assert.deepEqual(c.repPoints(d, { from: 1, to: 8 }, 1, o).map((x) => [x.name, x.ach]), [['Ali', 0.5], ['Mona', 0.1]])
  assert.deepEqual(c.countQuadrants(p), { hh: 1, hl: 0, lh: 1, ll: 0 })
})

t('a rep without a target or without KPIs is not placed', () => {
  const d = data({ kpi: [kpi(1, 1, 1)], sales: [sale(1, 1, 1, 50, 0), sale(1, 2, 1, 50, 100)] })
  assert.deepEqual(c.repPoints(d, { from: 1, to: 1 }, null, { highSales: 1, highKpi: 0.5, resigned: true }), [])
})

t('new hire = hired in the six months that end with the period, also across a year', () => {
  assert.equal(c.isNewHire('2026-06-01', 2026, 11), true)
  assert.equal(c.isNewHire('2026-05-31', 2026, 11), false)
  assert.equal(c.isNewHire('2025-09-01', 2026, 2), true)
  assert.equal(c.isNewHire(null, 2026, 11), false)
})

t('coaching is weighted by visits and takes the line of that month', () => {
  const d = data({ kpi: [kpi(1, 1, 1), kpi(2, 1, 2)], coaching: [{ m: 1, r: 1, n: 3, avg: 2 }, { m: 2, r: 1, n: 1, avg: 4 }] })
  const rows = c.coachingWithLine(d)
  assert.deepEqual(rows.map((r) => r.l), [1, 2])
  assert.deepEqual(c.coachingOf(rows), { visits: 4, avg: 2.5 })
})

t('products: largest shortfall first; findings use the same numbers; no "since July" before August', () => {
  const products = [{ m: 1, p: 9, l: 1, s: 50e6, t: 40e6 }, { m: 1, p: 8, l: 1, s: 30e6, t: 35e6 }, { m: 1, p: 7, l: 1, s: 20e6, t: 21e6 }]
  const d = data({ products, sales: [sale(1, 1, 1, 90e6, 90e6), sale(8, null, 1, 10e6, 20e6)], kpi: [kpi(1, 1, 1), kpi(8, 1, 1)] })
  assert.deepEqual(c.productGaps(d, products).map((p) => p.name), ['Oil', 'Tab', 'Gel'])
  const f = c.findings(d, { key: 'ytd', from: 1, to: 8 }, null, [])
  assert.deepEqual(f.map((x) => x.value), ['50%', '80%', '−5.0M', '10%'])
  assert.ok(!c.findings(d, { key: 'ytd', from: 1, to: 6 }, null, []).some((x) => x.text.includes('since July')))
  assert.equal(c.signedM(-10), '0.0M')
})

console.log(`${n} tests passed`)
