// Run: npm run test:edit-plan   (Rep Portal calendar: moves, side list, KPIs, learning. Synthetic data only)
import assert from 'node:assert/strict'
import * as E from '../src/features/planner/engine.ts'
import * as P from '../src/features/planner/editPlan.ts'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok -', name) }
const dow = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7
const days = (closed = []) => Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`).filter((d) => ![4, 5].includes(dow(d)))
  .map((day) => ({ day, isodow: dow(day), closed: closed.includes(day), reason: closed.includes(day) ? 'other' : null }))
// Brick 1: doctors 1-8 on Sat + Mon. Brick 2: doctors 9-14 on Sun. Doctor 15 (brick 1) has no history. Doctor 16 (brick 2): 5 Sundays, one Tuesday.
const doctors = Array.from({ length: 16 }, (_, i) => ({ doctor_id: i + 1, name: `Dr ${i + 1}`, account: null, account_type: 'Clinics', freq: 2, brick_id: i < 8 || i === 14 ? 1 : 2, brick: i < 8 || i === 14 ? 'A' : 'B', lat: null, lng: null }))
const own = []
for (let ms = Date.UTC(2026, 9, 1); ms < Date.UTC(2026, 11, 25); ms += 86400000) {
  const day = new Date(ms).toISOString().slice(0, 10), w = dow(day)
  if (w === 6 || w === 1) for (let d = 1; d <= 8; d++) own.push([d, day, 1080 + d * 10, 1])
  if (w === 7) for (let d = 9; d <= 16; d++) if (d !== 15) own.push([d, day, 1100, 2])
}
own.push([16, '2026-11-03', 1100, 2])
const input = (x = {}) => ({ rep: null, month: '2027-01-01', list_month: null, box_id: 1, daily_target: 10, days: days(), doctors, own, other: [], done: [], bricks: { 1: 'A', 2: 'B' }, fromDay: null, ...x })
const inp = input()
const ctx = P.editContext(inp)
const items = P.itemsFromResult(inp, E.generatePlan(inp))
const get = (id, l = items) => l.find((i) => i.id === id)
const put = (l, id, day) => l.map((i) => (i.id === id ? { ...i, day } : i))

t('every listed visit is there once; a doctor without history goes to the side list with a guess', () => {
  assert.equal(items.length, 32)
  assert.equal(get('15-1').day, null)
  assert.match(get('15-1').reason, /No visit history/)
  assert.ok(get('15-1').guess)
  assert.ok(get('1-1').day)
})
t('the KPIs are the engine formula on the placed visits only', () => {
  const k = P.kpiOf(ctx, items), placed = items.filter((i) => i.day)
  assert.equal(k.planned, placed.length)
  assert.ok(Math.abs(k.kpi - (0.5 * k.pcf + 0.35 * k.covEnd + 0.15 * k.achCr)) < 1e-9)
  assert.deepEqual(P.systemKpi(ctx, put(items, '1-1', null)), k)
})
t('placing a side-list visit adds exactly the promised points', () => {
  const i = get('15-1')
  const after = P.kpiOf(ctx, put(items, i.id, i.guess))
  assert.ok(Math.abs(after.kpi - P.kpiOf(ctx, items).kpi - P.gainOf(ctx, items, i)) < 1e-9)
})
t('a move is refused on a closed day, a full day, the same day twice and under 7 days', () => {
  const free = items.map((i) => ({ ...i, day: null }))
  const c2 = P.editContext(input({ days: days(['2027-01-09']) }))
  assert.equal(P.checkMove(c2, free, get('1-1', free), '2027-01-09').level, 'no')
  const one = put(free, '1-1', '2027-01-09')
  assert.match(P.checkMove(ctx, one, get('1-2', one), '2027-01-09').text, /already/)
  assert.match(P.checkMove(ctx, one, get('1-2', one), '2027-01-11').text, /Only 2 days/)
  assert.equal(P.checkMove(ctx, one, get('1-2', one), '2027-01-16').level, 'ok')
  let full = free
  for (let d = 1; d <= ctx.rep.dayCap; d++) full = put(full, `${d}-1`, '2027-01-09')
  assert.match(P.checkMove(ctx, full, get('15-1', full), '2027-01-09').text, /full/)
})
t('an unknown weekday or an area never combined is allowed with a warning', () => {
  const free = items.map((i) => ({ ...i, day: null }))
  assert.match(P.checkMove(ctx, free, get('1-1', free), '2027-01-06').text, /Never seen on Wed/)
  const other = put(free, '9-1', '2027-01-09')
  const c = P.checkMove(ctx, other, get('1-1', other), '2027-01-09')
  assert.equal(c.level, 'ask'); assert.match(c.text, /You are in B/)
})
t('rows: visit numbers follow the dates and the rep\'s change is noted', () => {
  const free = items.map((i) => ({ ...i, day: null }))
  const l = put(put(free, '1-1', '2027-01-23'), '1-2', '2027-01-09')
  const r = P.rowsOf(ctx, l)
  assert.deepEqual(r.map((x) => [x.day, x.visit_no]), [['2027-01-09', 1], ['2027-01-23', 2]])
  assert.match(r[0].note, /by the rep/)
  assert.equal(P.summaryOf(ctx, l).unplaced.length, 30)
})
t('a day closed after saving sends its visits back to the list; new and gone doctors are handled', () => {
  const d = get('1-1').day
  const c2 = P.editContext(input({ days: days([d]), doctors: [...doctors.slice(1), doctors[0], { ...doctors[0], doctor_id: 99 }].filter((x) => x.doctor_id !== 2) }))
  const s = P.syncItems(c2, items)
  assert.equal(get('1-1', s).day, null); assert.match(get('1-1', s).reason, /now closed/)
  assert.equal(get('2-1', s), undefined); assert.equal(get('99-1', s).reason, 'New on your list.')
})
t('learning: a confirmed weekday is planned, an unconfirmed one is only a guess', () => {
  const tue = 2
  const yes = E.doctorProfiles(input({ hints: [[1, tue, true]] })).get(1)
  assert.ok(yes.dows.has(tue))
  const no = E.doctorProfiles(input({ hints: [[1, tue, false]] })).get(1)
  assert.ok(!no.dows.has(tue) && no.loose.has(tue))
  const h = input({ hints: [[15, 6, false]] })
  const l = P.itemsFromResult(h, E.generatePlan(h))
  assert.equal(get('15-1', l).day, null)
  if (get('15-1', l).guess) { assert.equal(dow(get('15-1', l).guess), 6); assert.match(get('15-1', l).reason, /You chose this weekday/) }
})
t('a doctor the rep reported as closed is not planned', () => {
  const l = P.itemsFromResult(inp, E.generatePlan(inp), [1])
  assert.equal(get('1-1', l).day, null); assert.match(get('1-1', l).reason, /moved or closed/)
})
// Month in progress: visits up to 12 Jan are on the system, planning starts on 13 Jan.
const FROM = '2027-01-13'
const doneList = [[1, '2027-01-02'], [2, '2027-01-02'], [9, '2027-01-03'], [10, '2027-01-10'], [3, '2027-01-11'], [99, '2027-01-11']]
const midInp = input({ done: doneList, fromDay: FROM })
const mid = P.editContext(midInp)
const midItems = P.itemsFromResult(midInp, E.generatePlan(midInp))
t('month in progress: done visits are locked and only the days left are planned', () => {
  assert.equal(midItems.length, 32)
  assert.deepEqual(midItems.filter((i) => i.done).map((i) => [i.doctor_id, i.day]), [[1, '2027-01-02'], [2, '2027-01-02'], [9, '2027-01-03'], [10, '2027-01-10'], [3, '2027-01-11']].sort((a, b) => a[1].localeCompare(b[1])).sort((a, b) => a[0] - b[0]))
  assert.ok(midItems.filter((i) => i.day && !i.done).every((i) => i.day >= FROM))
  assert.ok(P.rowsOf(mid, midItems).every((r) => r.day >= FROM))
  assert.equal(P.checkMove(mid, midItems, get('1-1', midItems), '2027-01-23').level, 'no')
  const free = midItems.map((i) => (i.done ? i : { ...i, day: null }))
  assert.match(P.checkMove(mid, free, get('1-2', free), '2027-01-09').text, /done/)
  assert.match(P.checkMove(mid, free, get('3-2', free), '2027-01-16').text, /Only 5 days/)
})
t('month in progress: the KPIs count done and planned visits, off-list ones in the call rate only', () => {
  const k = P.kpiOf(mid, midItems), d = P.doneKpi(mid)
  assert.equal(k.done, 6)
  assert.ok(Math.abs(d.covEnd - 5 / 16) < 1e-9 && Math.abs(d.pcf - 5 / 32) < 1e-9)
  assert.ok(Math.abs(d.achCr - 6 / (10 * mid.open.filter((x) => x < FROM).length)) < 1e-9)
  assert.ok(k.covEnd > d.covEnd)
  assert.equal(P.doneKpi(ctx), null)
})
t('a plan saved before the visits came in: done ones take their place, missed days go to the side list', () => {
  const saved = items.map((i) => ({ ...i, day: null, orig: null }))
  const plan = put(put(put(put(saved, '1-1', '2027-01-02'), '1-2', '2027-01-16'), '4-1', '2027-01-04'), '3-1', '2027-01-16')
  const s = P.syncItems(mid, plan)
  assert.equal(s.length, 32)
  assert.deepEqual(s.filter((i) => i.doctor_id === 1).map((i) => [i.day, i.done === true]), [['2027-01-02', true], ['2027-01-16', false]])
  assert.match(get('4-1', s).reason, /no visit is on the system/)
  assert.equal(get('3-2', s).day, null)
  assert.match(get('3-2', s).reason, /7 days/)
  assert.ok(s.every((i) => i.done || i.day === null || i.day >= FROM))
})

console.log(`\n${n} tests passed`)
