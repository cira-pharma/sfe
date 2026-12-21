// Run: npm run test:planner   (Monthly AI Planner v2, synthetic data only: no real doctors in the repo)
import assert from 'node:assert/strict'
import * as E from '../src/features/planner/engine.ts'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok -', name) }

const dow = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7
const iso = (ms) => new Date(ms).toISOString().slice(0, 10)
/** January 2027: PM days = no Thu / Fri -> 22 open days (Jan 1 is a Friday). */
function days(closed = []) {
  const out = []
  for (let d = 1; d <= 31; d++) {
    const day = `2027-01-${String(d).padStart(2, '0')}`
    const w = dow(day)
    if (w === 4 || w === 5) continue
    out.push({ day, isodow: w, closed: closed.includes(day), reason: closed.includes(day) ? 'leave' : null })
  }
  return out
}
/**
 * A synthetic rep. spec = { brickId: { n doctors, dows: weekdays the rep works this brick, t0: first visit minute } }.
 * History Jul-Dec 2026: each doctor works 2 of his brick's weekdays (1 if the brick has one); the rep works one brick a date,
 * the bricks of a weekday taking turns week after week.
 */
function build(spec, o = {}) {
  const docs = []
  const own = []
  let id = 1
  for (const [b, s] of Object.entries(spec)) {
    for (let i = 0; i < s.n; i++) {
      const myDow = s.dows[i % s.dows.length]
      const dows = [...new Set([myDow, s.dows[(i + 1) % s.dows.length]])]
      docs.push({ dows, doctor_id: id, name: `Dr ${b}-${i}`, account: null, account_type: 'Clinics', freq: s.freq ?? 2, brick_id: Number(b), brick: `B${b}`, lat: 30 + Number(b) * 0.01, lng: 31, myDow, t: s.t0 + (i % 8) * 25, noHist: s.noHist && i < s.noHist })
      id++
    }
  }
  for (let ms = Date.UTC(2026, 6, 1); ms < Date.UTC(2027, 0, 1); ms += 86400000) {
    const day = iso(ms)
    const w = dow(day)
    // one brick a date: the bricks of this weekday take turns, week after week
    const on = Object.keys(spec).map(Number).filter((b) => spec[b].dows.includes(w))
    const wk = Math.floor(ms / (7 * 86400000))
    const b = on.length ? on[wk % on.length] : null
    const turn = Math.floor(wk / Math.max(1, on.length))
    for (const d of docs) if (!d.noHist && d.brick_id === b && d.dows.includes(w) && (d.doctor_id + turn) % 2 === 0) own.push([d.doctor_id, day, d.t, d.brick_id])
    // a few days on which the rep worked bricks 1 and 2 together
    if (o.combo && w === 6 && ms > Date.UTC(2026, 9, 1)) { own.push([999, day, 900, 1], [998, day, 960, 2]) }
  }
  return { docs: docs.map(({ dows, myDow, t, noHist, ...d }) => d), own, meta: docs }
}
const input = (docs, own, extra = {}) => ({ rep: { id: 1, name: 'R', code: 'C' }, month: '2027-01-01', list_month: '2026-12-01', box_id: 1, daily_target: 10, days: days(), doctors: docs, own, other: [], done: [], bricks: {}, fromDay: null, ...extra })
// 5 bricks, 110 doctors, each brick on 1-2 weekdays (like a real rep)
const SPEC = { 1: { n: 40, dows: [6, 7, 1, 2, 3], t0: 900 }, 2: { n: 20, dows: [7, 3], t0: 780 }, 3: { n: 18, dows: [1, 2], t0: 840 }, 4: { n: 16, dows: [2, 6], t0: 800 }, 5: { n: 16, dows: [1, 6], t0: 820 } }

t('January 2027 has 22 open PM days and wave 1 is the first 11', () => {
  const { docs, own } = build(SPEC)
  const r = E.generatePlan(input(docs, own))
  assert.equal(r.summary.openDays, 22)
  assert.equal(r.summary.wave1Days, 11)
  assert.equal(r.summary.midDay, '2027-01-16')
})

t('a realistic rep reaches Coverage 90% by mid-month, Coverage and PCF 90% at the end, and every rule holds', () => {
  const { docs, own } = build(SPEC)
  const r = E.generatePlan(input(docs, own))
  const k = r.summary.kpi
  assert.ok(k.covMid >= 0.9, `covMid ${k.covMid}`)
  assert.ok(k.covEnd >= 0.9 && k.pcf >= 0.9, `cov ${k.covEnd} pcf ${k.pcf}`)
  assert.ok(k.kpi >= 0.85)
  assert.equal(r.validation.ok, true, r.validation.failures.join('; '))
  assert.equal(r.summary.targetsMet, true)
})

t('a doctor is planned only on a weekday he was seen on, and first visits come in the first half', () => {
  const { docs, own, meta } = build(SPEC)
  const r = E.generatePlan(input(docs, own))
  const my = new Map(meta.map((d) => [d.doctor_id, d.dows]))
  for (const row of r.rows) assert.ok(my.get(row.doctor_id).includes(dow(row.day)), `doctor ${row.doctor_id} on ${row.day}`)
  const firsts = r.rows.filter((x) => x.visit_no === 1)
  assert.ok(firsts.filter((x) => x.day <= r.summary.midDay).length / firsts.length >= 0.9)
})

t('two visits of a doctor are at least 7 days apart, never above his frequency', () => {
  const { docs, own } = build(SPEC)
  const r = E.generatePlan(input(docs, own))
  const by = {}
  for (const row of r.rows) (by[row.doctor_id] ??= []).push(row.day)
  for (const [id, l] of Object.entries(by)) {
    assert.ok(l.length <= 2, `doctor ${id}`)
    if (l.length === 2) { l.sort(); assert.ok((Date.parse(l[1]) - Date.parse(l[0])) / 86400000 >= 7) }
  }
})

t('one brick a day when the rep never mixed bricks', () => {
  const { docs, own } = build(SPEC)
  const r = E.generatePlan(input(docs, own))
  for (const d of r.summary.days) assert.ok(d.bricks.length <= 1, `${d.day}: ${d.bricks}`)
})

t('a second brick only in a combination the rep worked before', () => {
  // brick 2 (Sun / Wed) also has Saturday doctors, and brick 1 + 2 were worked together on Saturdays
  const spec = { 1: { n: 30, dows: [6, 7, 1, 2, 3], t0: 900 }, 2: { n: 24, dows: [6], t0: 780 } }
  const { docs, own } = build(spec, { combo: true })
  const r = E.generatePlan(input(docs, own))
  assert.equal(r.validation.ok, true, r.validation.failures.join('; '))
  const multi = r.summary.days.filter((d) => d.bricks.length > 1)
  for (const d of multi) assert.deepEqual([...d.bricks].sort(), ['B1', 'B2'])
  const { docs: d2, own: o2 } = build(spec)
  const r2 = E.generatePlan(input(d2, o2))
  assert.ok(r2.summary.days.every((d) => d.bricks.length <= 1))
})

t('day limit: 120% of the target (8 -> 10), 12 for a target of 10; month limit 120% x target x days', () => {
  const { docs, own } = build(SPEC)
  const r8 = E.generatePlan(input(docs, own, { daily_target: 8 }))
  assert.equal(r8.summary.dayCap, 10)
  assert.equal(r8.summary.totalCap, Math.floor(1.2 * 8 * 22))
  assert.ok(r8.summary.days.every((d) => d.count <= 10))
  assert.ok(r8.rows.length <= r8.summary.totalCap)
  const r10 = E.generatePlan(input(docs, own))
  assert.equal(r10.summary.dayCap, 12)
})

t('13 a day is allowed only when the rep did 13+ on 2+ days in the last 3 months', () => {
  const { docs, own } = build(SPEC)
  const extra = []
  for (const day of ['2026-11-07', '2026-12-05']) for (let i = 0; i < 13; i++) extra.push([5000 + i, day, 900 + i * 10, 1])
  const r = E.generatePlan(input(docs, [...own, ...extra]))
  assert.equal(r.summary.dayCap, 13)
})

t('a doctor without history goes on a day of his brick with a note', () => {
  const spec = { ...SPEC, 1: { ...SPEC[1], noHist: 3 } }
  const { docs, own } = build(spec)
  const r = E.generatePlan(input(docs, own))
  assert.equal(r.summary.noHistory, 3)
  const rows = r.rows.filter((x) => x.doctor_id <= 3)
  assert.ok(rows.length >= 3)
  for (const row of rows) {
    assert.match(row.note ?? '', /No visit history/)
    const day = r.summary.days.find((d) => d.day === row.day)
    assert.ok(day.bricks.includes('B1'))
  }
})

t('closed days are never planned', () => {
  const { docs, own } = build(SPEC)
  const closed = ['2027-01-04', '2027-01-05', '2027-01-25']
  const r = E.generatePlan(input(docs, own, { days: days(closed) }))
  assert.equal(r.summary.openDays, 19)
  assert.ok(r.rows.every((x) => !closed.includes(x.day)))
})

t('re-plan: visits done before the date count, nothing is planned before it, the 7-day gap holds', () => {
  const { docs, own } = build(SPEC)
  const full = E.generatePlan(input(docs, own))
  const fromDay = '2027-01-10'
  const done = full.rows.filter((x) => x.day < fromDay).map((x) => [x.doctor_id, x.day])
  const r = E.generatePlan(input(docs, own, { done, fromDay }))
  assert.ok(r.rows.every((x) => x.day >= fromDay))
  assert.equal(r.summary.kpi.done, done.length)
  assert.equal(r.validation.ok, true, r.validation.failures.join('; '))
  assert.ok(r.summary.kpi.pcf >= 0.9)
})

t('KPI formula: PCF 50% + Coverage 35% + Ach CR 15%, Ach CR not capped', () => {
  const k = E.planKpi({ doctors: [{ doctor_id: 1, freq: 2 }, { doctor_id: 2, freq: 2 }], done: [] }, [{ doctor_id: 1, day: '2027-01-02' }, { doctor_id: 1, day: '2027-01-20' }, { doctor_id: 2, day: '2027-01-03' }], '2027-01-16', 1, 2)
  assert.equal(k.pcf, 0.75)
  assert.equal(k.covEnd, 1)
  assert.equal(k.achCr, 1.5)
  assert.ok(Math.abs(k.kpi - (0.5 * 0.75 + 0.35 + 0.15 * 1.5)) < 1e-9)
})

console.log(`\n${n} tests passed`)
