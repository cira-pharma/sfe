// Run: npm run test:profile   (Node >= 22.18 strips TypeScript types natively)
import assert from 'node:assert/strict'
import { profileHref, parseProfileParams, toSearchHits, groupSearchHits } from '../src/features/profile/profileLinks.ts'
import { salesByMonth, salesByProduct } from '../src/features/profile/salesFold.ts'
import { attention, byWeekday, daySummaries, farVisits, leaveDays, missingDays, monthsUnderTarget, rankOf, sumByType, ytdEnd, ytdKpi } from '../src/features/profile/rep360Math.ts'
import { coachSummary, edgeMonths, findings, focusSkills, groupViews, monthlyAvg, recommendations, skillViews } from '../src/features/profile/coachingAnalysis.ts'
import { toRepPeriods, boxSegments, vacancyGaps, daysInclusive } from '../src/features/profile/boxHistory.ts'

let n = 0
const t = (name, fn) => { fn(); n++; console.log('ok -', name) }

t('search results are grouped Reps, Managers, Staff, Boxes; empty groups dropped; order kept', () => {
  const hits = toSearchHits([
    { kind: 'box', id: 3, name: 'Nasr 1', code: null, line: 'CIRA 1', extra: 'East' },
    { kind: 'rep', id: 7, name: 'Samar', code: 'R7', line: 'CIRA 2', extra: null },
    { kind: 'rep', id: 2, name: 'Ali', code: 'R2', line: 'CIRA 1', extra: null },
    { kind: 'manager', id: 9, name: 'Dr Hany', code: 'M9', line: 'CIRA 1', extra: null },
    { kind: 'alien', id: 1, name: 'x' }, // unknown kind dropped
    { kind: 'rep', name: 'no id' }, // no id dropped
    null,
  ])
  assert.equal(hits.length, 4)
  const g = groupSearchHits(hits)
  assert.deepEqual(g.map((x) => [x.label, x.hits.map((h) => h.id)]), [['Reps', [7, 2]], ['Managers', [9]], ['Boxes', [3]]])
  assert.deepEqual(groupSearchHits([]), [])
  assert.deepEqual(toSearchHits(null), [])
})

t('link builder: /360?type=..&id=..', () => {
  assert.equal(profileHref('rep', 12), '/360?type=rep&id=12')
  assert.equal(profileHref('box', '5'), '/360?type=box&id=5')
  assert.equal(profileHref('staff', 1), '/360?type=staff&id=1')
  assert.equal(profileHref('manager', null), '/360')
  assert.deepEqual(parseProfileParams('?type=manager&id=4'), { type: 'manager', id: 4 })
  assert.equal(parseProfileParams('?type=nope&id=4'), null)
  assert.equal(parseProfileParams('?type=rep'), null)
  assert.equal(parseProfileParams(''), null)
  // round trip
  assert.deepEqual(parseProfileParams(profileHref('box', 88).split('?')[1] ? '?' + profileHref('box', 88).split('?')[1] : ''), { type: 'box', id: 88 })
})

const per = (rep_id, from, to) => ({ rep_id, rep_name: `R${rep_id}`, rep_code: `C${rep_id}`, valid_from: from, valid_to: to })

t('vacancy gaps between periods, with length in days', () => {
  const p = toRepPeriods([per(2, '2026-04-01', '2026-06-30'), per(1, '2026-01-01', '2026-02-28'), per(3, '2026-07-01', null)])
  assert.deepEqual(p.map((x) => x.repId), [1, 2, 3]) // oldest first
  const gaps = vacancyGaps(p, '2026-10-18')
  assert.deepEqual(gaps, [{ from: '2026-03-01', to: '2026-03-31', days: 31 }]) // Mar = 31 days; 06-30 -> 07-01 has no gap
  const seg = boxSegments(p, '2026-10-18')
  assert.deepEqual(seg.map((s) => s.type), ['rep', 'vacant', 'rep', 'rep'])
})

t('a box whose last rep left is vacant until today (open gap)', () => {
  const g = vacancyGaps(toRepPeriods([per(1, '2026-01-01', '2026-09-30')]), '2026-10-18')
  assert.deepEqual(g, [{ from: '2026-10-01', to: null, days: 18 }])
})

t('back-to-back periods and overlaps give no gap; leap-year arithmetic is exact', () => {
  assert.deepEqual(vacancyGaps(toRepPeriods([per(1, '2026-01-01', '2026-03-31'), per(2, '2026-04-01', null)]), '2026-10-18'), [])
  assert.deepEqual(vacancyGaps(toRepPeriods([per(1, '2026-01-01', '2026-05-31'), per(2, '2026-04-01', '2026-06-30'), per(3, '2026-07-01', null)]), '2026-10-18'), [])
  assert.equal(daysInclusive('2024-02-28', '2024-03-01'), 3)
  assert.deepEqual(vacancyGaps(toRepPeriods([per(1, '2024-01-01', '2024-02-28'), per(2, '2024-03-05', null)]), '2024-06-01'), [{ from: '2024-02-29', to: '2024-03-04', days: 5 }])
})

t('history rows read tolerantly; empty / junk input gives an empty timeline', () => {
  const p = toRepPeriods([{ id: 5, name: 'Mona', code: 'M', from: '2026-02-01T00:00:00', to: '2026-02-10' }, { rep_name: 'no date' }])
  assert.deepEqual(p, [{ repId: 5, name: 'Mona', code: 'M', from: '2026-02-01', to: '2026-02-10' }])
  assert.deepEqual(boxSegments([], '2026-10-18'), [])
  assert.deepEqual(toRepPeriods(null), [])
})

t('sales aggregation: sums per month and product, ratios from sums, vacant months marked', () => {
  const rows = [
    { month: '2026-01-01', product: 'A', sales: 100, target: 200, units: 1, vacant: false },
    { month: '2026-01-01', product: 'B', sales: 100, target: 0, units: 1, vacant: false },
    { month: '2026-02-01', product: 'A', sales: 50, target: 50, units: 1, vacant: true },
  ]
  const m = salesByMonth(rows, ['2026-01-01', '2026-02-01', '2026-03-01'])
  assert.deepEqual(m.map((x) => [x.sales, x.target, x.ach, x.vacant, x.hasData]), [[200, 200, 1, false, true], [50, 50, 1, true, true], [0, 0, null, false, false]])
  const p = salesByProduct(rows, ['2026-01-01'])
  assert.deepEqual(p.map((x) => [x.product, x.ach, x.gap]), [['A', 0.5, 100], ['B', null, -100]])
})

t('YTD KPI sums numerators and denominators, then weighs 50 / 35 / 15; months outside the period are ignored', () => {
  const row = (month, l, c, v, tv, tot, e) => ({ month, list_doctors: l, covered_doctors: c, valid_visits: v, target_visits: tv, total_visits: tot, expected_visits: e })
  const k = ytdKpi([row('2026-01-01', 100, 50, 100, 200, 120, 100), row('2026-02-01', 300, 300, 100, 100, 80, 100), row('2026-12-01', 1, 0, 0, 1, 0, 1)], '2026-01-01', '2026-11-01')
  assert.equal(k.months, 2)
  assert.equal(k.pcf, 200 / 300)
  assert.equal(k.coverage, 350 / 400)
  assert.equal(k.ach_cr, 1)
  assert.ok(Math.abs(k.total - (0.5 * 2 / 3 + 0.35 * 0.875 + 0.15)) < 1e-12)
  assert.equal(ytdKpi([], '2026-01-01', '2026-11-01').total, null)
})

t('the YTD cards stop at the last month with sales, not after the selected month', () => {
  const m = ['2025-12-01', '2026-01-01', '2026-10-01', '2026-11-01']
  assert.equal(ytdEnd(m, '2026-12-01'), '2026-11-01')
  assert.equal(ytdEnd(m, '2026-10-01'), '2026-10-01')
  assert.equal(ytdEnd(['2025-12-01'], '2026-12-01'), null)
  assert.deepEqual(rankOf([{ id: 1, v: 0.5 }, { id: 2, v: 0.9 }, { id: 3, v: null }], 1), { rank: 2, of: 2 })
  assert.equal(rankOf([{ id: 3, v: null }], 3), null)
})

t('vacation counts 0.5 per shift and takes the type of the leave covering the day; missing days per shift and weekday', () => {
  const sl = (day, shift, status) => ({ day, shift, status })
  const slots = [sl('2026-11-21', 'AM', 'leave'), sl('2026-11-21', 'PM', 'leave'), sl('2026-10-12', 'PM', 'leave'), sl('2026-10-12', 'AM', 'worked'), sl('2026-11-19', 'AM', 'missing'), sl('2026-10-31', 'AM', 'missing'), sl('2026-10-31', 'PM', 'missing')]
  const l = leaveDays(slots, [{ leave_type: 'Annual Leave', start_date: '2026-11-20', end_date: '2026-11-22' }])
  assert.deepEqual(l, [{ day: '2026-10-12', days: 0.5, shifts: 'PM', type: 'Leave' }, { day: '2026-11-21', days: 1, shifts: 'Full day', type: 'Annual Leave' }])
  assert.deepEqual(sumByType(l), [{ type: 'Annual Leave', days: 1 }, { type: 'Leave', days: 0.5 }])
  assert.deepEqual(missingDays(slots, 'AM'), ['2026-10-31', '2026-11-19'])
  assert.deepEqual(missingDays(slots, 'PM'), ['2026-10-31'])
  assert.deepEqual(byWeekday(missingDays(slots, 'AM')).filter((x) => x.n > 0), [{ day: 'Sat', n: 1 }, { day: 'Thu', n: 1 }])
})

t('visits per day count a Double once; far visits only among those with a position', () => {
  const v = (visit_date, visit_time, visit_key, deviation_m) => ({ visit_date, visit_time, visit_key, deviation_m })
  const rows = [v('2026-12-21', '12:53:00', 'a', 10), v('2026-12-22', '22:11:00', 'b', 301), v('2026-12-22', '12:32:00', 'c', null), v('2026-12-22', '12:32:00', 'c', 300)]
  assert.deepEqual(daySummaries(rows), [{ day: '2026-12-22', visits: 2, first: '12:32', last: '22:11' }, { day: '2026-12-21', visits: 1, first: '12:53', last: '12:53' }])
  assert.deepEqual(farVisits(rows), { far: 1, withGps: 3 })
})

t('needs attention: only what is under target, the serious ones first', () => {
  assert.equal(monthsUnderTarget([{ ach: 0.5 }, { ach: 1.2 }, { ach: 0.9 }, { ach: 0.7 }]), 2)
  assert.equal(monthsUnderTarget([{ ach: 0.5 }, { ach: null }]), 0)
  const base = { notVisited: 0, listSize: 90, sales: [{ month: '2026-11-01', ach: 1.1 }], callRatePm: 8, targetPm: 8, callRateAm: 2.1, targetAm: 2, coachAvg: 3, coachCompany: 2.9, weakestSkill: 'Probe' }
  assert.deepEqual(attention(base), [])
  const a = attention({ ...base, notVisited: 5, callRateAm: 1.5, sales: [{ month: '2026-10-01', ach: 0.67 }, { month: '2026-11-01', ach: 0.78 }], coachAvg: 2.5 })
  assert.deepEqual(a.map((x) => [x.kind, x.tone]), [['sales', 'danger'], ['am', 'danger'], ['doctors', 'warning'], ['coaching', 'warning']])
  assert.equal(a[0].title, 'Sales under target for 2 months')
  assert.equal(a[0].text, 'November: 78% of target')
})

const cv = (month, q6, q15, group = 'MANAGER') => ({ visit_date: month.slice(0, 8) + '05', month, evaluator: 'E', eval_group: group, avg_score: (q6 + q15) / 2, scores: { Q6: q6, Q15: q15 } })
const CAT = [{ code: 'Q6', name: 'Probe', sort: 6, company: 2.6, team: 2.4 }, { code: 'Q15', name: 'Product Knowledge', sort: 15, company: 2.8, team: null }, { code: 'Q1', name: 'Never scored', sort: 1, company: 3, team: 3 }]

t('coaching analysis: status against the company, change between the first and latest months, months without coaching stay empty', () => {
  const visits = [cv('2026-01-01', 1, 2), cv('2026-02-01', 2, 3), cv('2026-04-01', 2, 3), cv('2026-05-01', 2, 4)]
  assert.deepEqual(edgeMonths(['a', 'b', 'c', 'd']), { early: ['a', 'b'], recent: ['c', 'd'] })
  assert.equal(edgeMonths(['a']), null)
  const s = skillViews(visits, CAT, ['2026-01-01', '2026-02-01', '2026-03-01'])
  assert.deepEqual(s.map((x) => [x.name, x.score, x.status, x.move]), [['Probe', 1.75, 'priority', 'up'], ['Product knowledge', 3, 'strength', 'up']]) // the unscored skill is left out
  assert.deepEqual(s[0].monthly, [1, 2, null])
  assert.deepEqual(monthlyAvg(visits, ['2026-01-01', '2026-03-01']), [1.5, null])
  const sum = coachSummary(visits)
  assert.deepEqual([sum.visits, sum.months, sum.early, sum.recent, sum.lastVisit], [4, 4, 2, 2.75, '2026-05-05'])
  assert.deepEqual(groupViews(s).map((g) => g.id), ['knowledge', 'selling'])
  assert.ok(findings(sum, s, groupViews(s), 2.7).some((f) => f.text.includes('below the company average of 2.70')))
})

t('coaching recommendations: priorities first, a stuck skill asks for another method, evaluators far apart are flagged, one skill at least', () => {
  const flat = Array.from({ length: 8 }, (_, i) => cv(`2026-0${i + 1}-01`, 2, 3))
  const s = skillViews(flat, CAT, [])
  assert.deepEqual(focusSkills(s).map((x) => x.code), ['Q6'])
  assert.deepEqual(recommendations(coachSummary(flat), s).map((r) => r.id), ['Q6', 'method', 'trainer'])
  const mixed = [...flat, cv('2026-08-01', 5, 5, 'TRAINING')]
  assert.ok(recommendations(coachSummary(mixed), skillViews(mixed, CAT, [])).some((r) => r.id === 'align'))
  const good = skillViews([cv('2026-01-01', 4, 4)], CAT, [])
  assert.equal(focusSkills(good).length, 1)
  assert.equal(coachSummary([]).avg, null)
  assert.deepEqual(findings(coachSummary([]), [], [], null), [])
})

console.log(`\n${n} tests passed`)
