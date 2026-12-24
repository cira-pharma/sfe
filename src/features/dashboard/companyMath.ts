/**
 * Pure maths of the company Dashboard: scoping, KPI roll-ups, the sales vs KPI matrix and the findings.
 * Ratios are always sums divided by sums (never averages of ratios). No runtime imports: also run by scripts/companyDashboard.test.mjs.
 */

export interface KpiRow {
  m: number; r: number; l: number | null; g: number | null
  list: number | null; covered: number | null; valid: number | null; target: number | null; visits: number | null; expected: number | null
  am: number | null; pm: number | null; days_am: number | null; days_pm: number | null; miss_am: number | null; miss_pm: number | null
  leave: number | null; ow: number | null; act: number | null
}
export interface SalesRow { m: number; l: number; g: number | null; r: number | null; s: number; t: number }
export interface ProductRow { m: number; p: number; l: number; s: number; t: number }
/** `months` = [sales, target] per month number. */
export interface TerritoryRow { n: string; l: number; r: number | null; months: Record<string, [number, number]> }
export interface CoachRow { m: number; r: number | null; n: number; avg: number | null }
export interface Named { id: number; n: string }
export interface Person extends Named { active: boolean }
export interface Rep extends Person { hired: string | null }

export interface CompanyData {
  year: number; years: number[] | null; last_sales: number | null
  kpi: KpiRow[]; sales: SalesRow[]; products: ProductRow[]; territories: TerritoryRow[]; coaching: CoachRow[]
  org: { n: string; l: number; r: number | null }[]; teams: { g: number; l: number }[]
  reps: Rep[]; managers: Person[]; lines: Named[]; product_names: Named[]
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const div = (a: number, b: number): number | null => (b > 0 ? a / b : null)
export const sumOf = <T,>(rows: T[], pick: (r: T) => number | null): number => rows.reduce((a, r) => a + (pick(r) ?? 0), 0)

/* ------------------------------------ period ------------------------------------ */
export type PeriodMode = 'ytd' | 'current' | 'quarter' | 'semester' | 'custom'
/** What the user picked. `n` = the quarter (1-4) or semester (1-2); `from` / `to` = the months of a custom range. */
export interface PeriodPick { mode: PeriodMode; n: number; from: number; to: number }
/** What the page shows. `kpiOnly` = no sales file for these months yet; `waiting` = months left out because they have KPIs but no sales yet. */
export interface Period { mode: PeriodMode; from: number; to: number; label: string; kpiOnly: boolean; waiting: number[] }

export const monthSpan = (from: number, to: number): string => (from === to ? MONTHS[from - 1] : `${MONTHS[from - 1]} to ${MONTHS[to - 1]}`)
const clampInt = (v: unknown, lo: number, hi: number, fallback: number): number => { const n = Number(v); return v !== null && v !== '' && Number.isInteger(n) && n >= lo && n <= hi ? n : fallback }

/** ?period=ytd | current | q1..q4 | h1 | h2 | custom (with pf / pt = months 1-12). Anything else is the year to date. */
export function parsePick(get: (k: string) => string | null): PeriodPick {
  const p = get('period') ?? ''
  const base = { n: 1, from: 1, to: 12 }
  if (/^q[1-4]$/.test(p)) return { ...base, mode: 'quarter', n: Number(p[1]) }
  if (/^h[12]$/.test(p)) return { ...base, mode: 'semester', n: Number(p[1]) }
  if (p === 'current') return { ...base, mode: 'current' }
  if (p === 'custom') {
    const a = clampInt(get('pf'), 1, 12, 1)
    const b = clampInt(get('pt'), 1, 12, a)
    return { mode: 'custom', n: 1, from: Math.min(a, b), to: Math.max(a, b) }
  }
  return { ...base, mode: 'ytd' }
}
export function pickQuery(p: PeriodPick): Record<string, string | null> {
  const period = p.mode === 'ytd' ? null : p.mode === 'quarter' ? `q${p.n}` : p.mode === 'semester' ? `h${p.n}` : p.mode
  return { period, pf: p.mode === 'custom' ? String(p.from) : null, pt: p.mode === 'custom' ? String(p.to) : null }
}

/** Last month of the year with any clinic visit in the KPIs; 0 = none. */
export const lastKpiMonth = (rows: KpiRow[]): number => rows.reduce((a, r) => ((r.visits ?? 0) > 0 && r.m > a ? r.m : a), 0)

/**
 * The months to show. Sales and KPI must cover the same months, so a range that goes past the last sales month stops there.
 * A range that lies completely after it (the current month, usually) shows KPIs only. Null = no data at all in the range.
 */
export function resolvePeriod(p: PeriodPick, lastSales: number, lastKpi: number, currentMonth: number): Period | null {
  const [from, rawTo] = p.mode === 'ytd' ? [1, 12] : p.mode === 'current' ? [currentMonth, currentMonth]
    : p.mode === 'quarter' ? [p.n * 3 - 2, p.n * 3] : p.mode === 'semester' ? [p.n * 6 - 5, p.n * 6] : [p.from, p.to]
  const kpiOnly = from > lastSales
  const to = Math.min(rawTo, kpiOnly ? lastKpi : lastSales)
  if (from > to) return null
  const waiting: number[] = []
  if (!kpiOnly) for (let m = lastSales + 1; m <= Math.min(rawTo, lastKpi); m++) waiting.push(m)
  const name = p.mode === 'ytd' ? 'Year to date, ' : p.mode === 'current' ? 'Current month, ' : p.mode === 'quarter' ? `Q${p.n}, ` : p.mode === 'semester' ? `Semester ${p.n}, ` : ''
  return { mode: p.mode, from, to, label: name + monthSpan(from, to), kpiOnly, waiting }
}

/** Rows inside the period, and inside the line when one is chosen (null = all lines). */
export function scope<T extends { m: number; l: number | null }>(rows: T[], p: { from: number; to: number }, line: number | null): T[] {
  return rows.filter((r) => r.m >= p.from && r.m <= p.to && (line === null || r.l === line))
}

/* ------------------------------------ roll-ups ------------------------------------ */
export interface Kpi { pcf: number | null; coverage: number | null; ach_cr: number | null; total: number | null }

/** Total KPI = PCF 50% + Coverage 35% + Ach CR 15% (Ach CR is not capped, as in the monthly KPI). */
export function kpiOf(rows: KpiRow[]): Kpi {
  const pcf = div(sumOf(rows, (r) => r.valid), sumOf(rows, (r) => r.target))
  const coverage = div(sumOf(rows, (r) => r.covered), sumOf(rows, (r) => r.list))
  const ach_cr = div(sumOf(rows, (r) => r.visits), sumOf(rows, (r) => r.expected))
  return { pcf, coverage, ach_cr, total: pcf === null && coverage === null && ach_cr === null ? null : (pcf ?? 0) * 0.5 + (coverage ?? 0) * 0.35 + (ach_cr ?? 0) * 0.15 }
}

export interface Sales { s: number; t: number; gap: number; ach: number | null }
export function salesOf(rows: { s: number; t: number }[]): Sales {
  const s = sumOf(rows, (r) => r.s)
  const t = sumOf(rows, (r) => r.t)
  return { s, t, gap: s - t, ach: div(s, t) }
}

/** Coaching average weighted by the number of coaching visits. */
export function coachingOf(rows: CoachRow[]): { visits: number; avg: number | null } {
  const ok = rows.filter((r) => r.avg !== null)
  const n = sumOf(ok, (r) => r.n)
  return { visits: sumOf(rows, (r) => r.n), avg: div(sumOf(ok, (r) => (r.avg ?? 0) * r.n), n) }
}

/** Coaching rows with the line the rep had that month (from the KPI rows). */
export function coachingWithLine(d: CompanyData): (CoachRow & { l: number | null })[] {
  const line = new Map(d.kpi.map((k) => [`${k.r}|${k.m}`, k.l]))
  return d.coaching.map((c) => ({ ...c, l: line.get(`${c.r}|${c.m}`) ?? null }))
}

/* ------------------------------------ matrix ------------------------------------ */
export type Quadrant = 'hh' | 'hl' | 'lh' | 'll'
export const QUADRANTS: { key: Quadrant; title: string; hint: string }[] = [
  { key: 'hh', title: 'High sales, high KPI', hint: 'Keep and learn from them' },
  { key: 'hl', title: 'High sales, low KPI', hint: 'Sales come without the field work: check territory potential' },
  { key: 'lh', title: 'Low sales, high KPI', hint: 'Work is not converting: check doctor choice and call quality' },
  { key: 'll', title: 'Low sales, low KPI', hint: 'First priority for coaching and follow-up' },
]
export const quadrantOf = (ach: number, kpi: number, highSales: number, highKpi: number): Quadrant =>
  ach >= highSales ? (kpi >= highKpi ? 'hh' : 'hl') : kpi >= highKpi ? 'lh' : 'll'

export interface RepPoint {
  id: number; name: string; active: boolean; isNew: boolean; line: number; manager: number | null
  sales: Sales; kpi: Kpi; total: number; ach: number; months: number; q: Quadrant
}

/** Hired in the six months that end with the last month of the period. */
export function isNewHire(hired: string | null, year: number, toMonth: number): boolean {
  return hired !== null && hired >= new Date(Date.UTC(year, toMonth - 6, 1)).toISOString().slice(0, 10)
}

/** One point per rep that has both a sales target and a KPI in the period. The line and manager are those of the rep's last month in it. */
export function repPoints(d: CompanyData, p: { from: number; to: number }, line: number | null, o: { highSales: number; highKpi: number; resigned: boolean }): RepPoint[] {
  const byRep = new Map<number, { s: SalesRow[]; k: KpiRow[] }>()
  const of = (id: number) => { let e = byRep.get(id); if (!e) { e = { s: [], k: [] }; byRep.set(id, e) } return e }
  for (const r of scope(d.sales, p, line)) if (r.r !== null) of(r.r).s.push(r)
  for (const r of scope(d.kpi, p, line)) of(r.r).k.push(r)
  const reps = new Map(d.reps.map((r) => [r.id, r]))
  const out: RepPoint[] = []
  for (const [id, e] of byRep) {
    const rep = reps.get(id)
    const sales = salesOf(e.s)
    const kpi = kpiOf(e.k)
    if (!rep || sales.ach === null || kpi.total === null || (!o.resigned && !rep.active)) continue
    const last = e.s.reduce((a, r) => (r.m >= a.m ? r : a))
    out.push({
      id, name: rep.n, active: rep.active, isNew: isNewHire(rep.hired, d.year, p.to), line: last.l, manager: last.g,
      sales, kpi, total: kpi.total, ach: sales.ach, months: new Set(e.s.map((r) => r.m)).size, q: quadrantOf(sales.ach, kpi.total, o.highSales, o.highKpi),
    })
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export const countQuadrants = (pts: RepPoint[]): Record<Quadrant, number> =>
  pts.reduce((a, p) => { a[p.q]++; return a }, { hh: 0, hl: 0, lh: 0, ll: 0 })

/* ------------------------------------ products ------------------------------------ */
export interface ProductGap extends Sales { id: number; name: string }
/** Sales per product, largest shortfall first. */
export function productGaps(d: CompanyData, rows: ProductRow[]): ProductGap[] {
  const names = new Map(d.product_names.map((x) => [x.id, x.n]))
  const by = new Map<number, ProductRow[]>()
  for (const r of rows) by.set(r.p, [...(by.get(r.p) ?? []), r])
  return [...by].map(([id, rs]) => ({ id, name: names.get(id) ?? `Product ${id}`, ...salesOf(rs) })).sort((a, b) => a.gap - b.gap)
}

export interface TerritoryGap extends Sales { name: string; line: number; rep: number | null }
/** Territories below target in the period, largest shortfall first. */
export function territoryGaps(rows: TerritoryRow[], p: { from: number; to: number }, line: number | null): TerritoryGap[] {
  return rows.filter((r) => line === null || r.l === line).map((r) => {
    const inside = Object.entries(r.months).filter(([m]) => Number(m) >= p.from && Number(m) <= p.to).map(([, [s, t]]) => ({ s, t }))
    return { name: r.n, line: r.l, rep: r.r, ...salesOf(inside) }
  }).filter((r) => r.gap < 0).sort((a, b) => a.gap - b.gap)
}

/* ------------------------------------ findings ------------------------------------ */
export interface Finding { value: string; text: string }
const p0 = (v: number | null) => (v === null ? 'n/a' : `${Math.round(v * 100)}%`)
export const fmtM = (v: number): string => `${(v / 1e6).toFixed(1)}M`
export const signedM = (v: number): string => { const x = (Math.abs(v) / 1e6).toFixed(1); return `${x === '0.0' ? '' : v < 0 ? '−' : '+'}${x}M` }

/** Plain facts about the selection, each computed from the same rows as the cards. */
export function findings(d: CompanyData, p: { mode: PeriodMode; from: number; to: number }, line: number | null, pts: RepPoint[]): Finding[] {
  const out: Finding[] = []
  if (p.mode === 'ytd' && p.to > 6) {
    const part = (from: number, to: number) => ({ a: salesOf(scope(d.sales, { from, to }, line)).ach, k: kpiOf(scope(d.kpi, { from, to }, line)).total })
    const h1 = part(1, 6)
    const h2 = part(7, p.to)
    if (h1.a !== null && h2.a !== null) out.push({ value: p0(h2.a), text: `of target since July, against ${p0(h1.a)} from January to June. Over the same time Total KPI went from ${p0(h1.k)} to ${p0(h2.k)}.` })
  }
  const total = salesOf(scope(d.sales, p, line))
  const prods = productGaps(d, scope(d.products, p, line))
  const top = [...prods].sort((a, b) => b.s - a.s)
  if (top.length > 2 && total.s > 0) out.push({ value: p0((top[0].s + top[1].s) / total.s), text: `of sales come from two products: ${top[0].name} and ${top[1].name}.` })
  if (prods.length > 0 && prods[0].gap < 0) out.push({ value: signedM(prods[0].gap), text: `is the largest product gap: ${prods[0].name}, at ${p0(prods[0].ach)} of target.` })
  const vacant = salesOf(scope(d.sales, p, line).filter((r) => r.r === null))
  if (vacant.s > 0 && total.s > 0) out.push({ value: p0(vacant.s / total.s), text: `of sales (EGP ${fmtM(vacant.s)}) came from territories with no rep that month.` })
  const ll = pts.filter((x) => x.q === 'll')
  if (pts.length > 0) out.push({ value: String(ll.length), text: `of ${pts.length} reps are low on both sales and KPI; ${ll.filter((x) => x.isNew).length} of them were hired in the last 6 months.` })
  return out
}
