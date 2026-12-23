/**
 * Pure helpers of the rep's 360° overview: year-to-date figures, attendance totals and the "Needs attention" list.
 * Ratios are always sums divided by sums (never averages of ratios). No runtime imports: also run by scripts/profile360.test.mjs.
 */

export interface YtdKpiMonth {
  month: string
  list_doctors: number | null; covered_doctors: number | null
  valid_visits: number | null; target_visits: number | null
  total_visits: number | null; expected_visits: number | null
}
export interface YtdKpi { months: number; pcf: number | null; coverage: number | null; ach_cr: number | null; total: number | null }

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null)

/** Total KPI = PCF 50% + Coverage 35% + Ach CR 15% (Ach CR is not capped, as in the monthly KPI). */
export function totalKpi(pcf: number | null, coverage: number | null, achCr: number | null): number | null {
  return pcf === null && coverage === null && achCr === null ? null : (pcf ?? 0) * 0.5 + (coverage ?? 0) * 0.35 + (achCr ?? 0) * 0.15
}

/** KPIs over several months: numerators and denominators are summed first. */
export function ytdKpi(rows: YtdKpiMonth[], from: string, to: string): YtdKpi {
  const ms = rows.filter((r) => r.month >= from && r.month <= to)
  const sum = (k: Exclude<keyof YtdKpiMonth, 'month'>) => ms.reduce((a, r) => a + (r[k] ?? 0), 0)
  const pcf = div(sum('valid_visits'), sum('target_visits'))
  const coverage = div(sum('covered_doctors'), sum('list_doctors'))
  const ach_cr = div(sum('total_visits'), sum('expected_visits'))
  return { months: new Set(ms.map((r) => r.month)).size, pcf, coverage, ach_cr, total: totalKpi(pcf, coverage, ach_cr) }
}

/** The month where every year-to-date card stops: the last month with sales, not after the selected month. */
export function ytdEnd(salesMonths: string[], month: string): string | null {
  const year = month.slice(0, 4)
  return salesMonths.filter((m) => m.slice(0, 4) === year && m <= month).sort().pop() ?? null
}

/** 1-based position of `id` (largest value first); null when it has no value. */
export function rankOf(rows: { id: number; v: number | null }[], id: number): { rank: number; of: number } | null {
  const ok = rows.filter((r): r is { id: number; v: number } => r.v !== null)
  const me = ok.find((r) => r.id === id)
  return me ? { rank: ok.filter((r) => r.v > me.v).length + 1, of: ok.length } : null
}

/* ------------------------------------ attendance ------------------------------------ */
export interface Slot { day: string; shift: 'AM' | 'PM'; status: string }
export interface LeaveRow { leave_type: string; start_date: string; end_date: string }

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const weekday = (iso: string): string => WD[new Date(`${iso}T00:00:00Z`).getUTCDay()]

export interface LeaveDay { day: string; days: number; shifts: string; type: string }
/** Vacation days from the day slots: 0.5 per shift, so a full day counts 1 (as in the Leaves report). */
export function leaveDays(slots: Slot[], leaves: LeaveRow[]): LeaveDay[] {
  const by = new Map<string, Set<string>>()
  for (const s of slots) if (s.status === 'leave') by.set(s.day, (by.get(s.day) ?? new Set()).add(s.shift))
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([day, sh]) => ({
    day, days: sh.size * 0.5, shifts: sh.size === 2 ? 'Full day' : [...sh][0],
    type: leaves.find((l) => l.start_date <= day && l.end_date >= day)?.leave_type ?? 'Leave',
  }))
}
export function sumByType(days: LeaveDay[]): { type: string; days: number }[] {
  const m = new Map<string, number>()
  for (const d of days) m.set(d.type, (m.get(d.type) ?? 0) + d.days)
  return [...m].map(([type, n]) => ({ type, days: n })).sort((a, b) => b.days - a.days || a.type.localeCompare(b.type))
}
export const missingDays = (slots: Slot[], shift: 'AM' | 'PM'): string[] => slots.filter((s) => s.shift === shift && s.status === 'missing').map((s) => s.day).sort()

/** Days per weekday, Saturday first (the working week); Friday only when it has any. */
export function byWeekday(days: string[]): { day: string; n: number }[] {
  const c = new Map<string, number>()
  for (const d of days) c.set(weekday(d), (c.get(weekday(d)) ?? 0) + 1)
  return ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((day) => ({ day, n: c.get(day) ?? 0 })).filter((x) => x.day !== 'Fri' || x.n > 0)
}

/* ------------------------------------ recent days ------------------------------------ */
export interface VisitLite { visit_date: string; visit_time: string | null; visit_key: string; deviation_m: number | null }
export interface DaySummary { day: string; visits: number; first: string | null; last: string | null }
export function daySummaries(rows: VisitLite[]): DaySummary[] {
  const m = new Map<string, { keys: Set<string>; times: string[] }>()
  for (const r of rows) {
    const d = m.get(r.visit_date) ?? { keys: new Set<string>(), times: [] }
    d.keys.add(r.visit_key)
    if (r.visit_time) d.times.push(r.visit_time.slice(0, 5))
    m.set(r.visit_date, d)
  }
  return [...m].map(([day, d]) => { const t = d.times.sort(); return { day, visits: d.keys.size, first: t[0] ?? null, last: t[t.length - 1] ?? null } }).sort((a, b) => b.day.localeCompare(a.day))
}
export const FAR_METERS = 300
export function farVisits(rows: VisitLite[]): { far: number; withGps: number } {
  const g = rows.filter((r) => r.deviation_m !== null)
  return { far: g.filter((r) => (r.deviation_m as number) > FAR_METERS).length, withGps: g.length }
}

/* ------------------------------------ needs attention ------------------------------------ */
export interface AttentionInput {
  notVisited: number | null; listSize: number | null
  sales: { month: string; ach: number | null }[]
  callRatePm: number | null; targetPm: number | null
  callRateAm: number | null; targetAm: number | null
  coachAvg: number | null; coachCompany: number | null; weakestSkill: string | null
}
export type AttentionKind = 'doctors' | 'sales' | 'am' | 'pm' | 'coaching'
export interface Attention { kind: AttentionKind; tone: 'danger' | 'warning'; title: string; text: string }

/** Months in a row under target, counted back from the last month that has a target. */
export function monthsUnderTarget(sales: { ach: number | null }[]): number {
  let n = 0
  for (let i = sales.length - 1; i >= 0; i--) {
    const a = sales[i].ach
    if (a === null || a >= 1) break
    n++
  }
  return n
}

export function attention(i: AttentionInput): Attention[] {
  const out: Attention[] = []
  const tone = (v: number, t: number): 'danger' | 'warning' => (v / t < 0.8 ? 'danger' : 'warning')
  const under = monthsUnderTarget(i.sales)
  const last = i.sales[i.sales.length - 1]
  if (under > 0 && last?.ach != null) out.push({ kind: 'sales', tone: tone(last.ach, 1), title: under === 1 ? 'Sales under target' : `Sales under target for ${under} months`, text: `${MON[Number(last.month.slice(5, 7)) - 1]}: ${Math.round(last.ach * 100)}% of target` })
  if (i.notVisited !== null && i.notVisited > 0) out.push({ kind: 'doctors', tone: i.listSize && i.notVisited / i.listSize > 0.2 ? 'danger' : 'warning', title: `${i.notVisited} list doctor${i.notVisited === 1 ? '' : 's'} not visited this month`, text: `Out of ${i.listSize ?? 0} on the PM list` })
  for (const [kind, v, t] of [['pm', i.callRatePm, i.targetPm], ['am', i.callRateAm, i.targetAm]] as const) {
    if (v !== null && t !== null && t > 0 && v < t) out.push({ kind, tone: tone(v, t), title: `${kind.toUpperCase()} call rate under target`, text: `${v.toFixed(2)} against ${t}` })
  }
  if (i.coachAvg !== null && i.coachCompany !== null && i.coachAvg < i.coachCompany) out.push({ kind: 'coaching', tone: 'warning', title: 'Coaching score under the company average', text: `${i.coachAvg.toFixed(2)} against ${i.coachCompany.toFixed(2)}${i.weakestSkill ? `, weakest skill: ${i.weakestSkill}` : ''}` })
  return out.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === 'danger' ? -1 : 1))
}
