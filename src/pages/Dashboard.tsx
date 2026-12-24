import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BarChart3, Info, RefreshCw } from 'lucide-react'
import { EmptyState, ErrorState, PageHeader } from '../components/app/states'
import { Button } from '../components/ui/button'
import { Badge, Card, Skeleton } from '../components/ui/misc'
import { fetchCompanyYear } from '../lib/api/dash'
import { kpiTone, toneBg } from '../lib/kpi'
import { cn } from '../lib/utils'
import { todayIso } from '../lib/norm'
import { FieldTime, KpiCharts, ProductGaps, SalesByMonth, Section, StatCard, TeamTable, TerritoryGaps, type TeamRow } from '../features/dashboard/CompanySections'
import { PeriodFilter } from '../features/dashboard/PeriodFilter'
import { QuadrantLists, RepMatrix } from '../features/dashboard/RepMatrix'
import {
  MONTHS, coachingOf, coachingWithLine, div, findings, fmtM, kpiOf, lastKpiMonth, monthSpan, parsePick, pickQuery, productGaps, repPoints, resolvePeriod, salesOf, scope, signedM, sumOf, territoryGaps, type CompanyData, type KpiRow, type PeriodPick,
} from '../features/dashboard/companyMath'
import { fmtInt, fmtPct, fmtRate } from '../features/dashboard/kpiMath'
import { PRIORITY, useDash } from '../features/dashboard/useDash'

const pct = (v: number | null) => (v === null ? 'n/a' : fmtPct(v))
const rate = (v: number | null) => (v === null ? 'n/a' : fmtRate(v))

function Meter({ v }: { v: number | null }) {
  return <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', toneBg[v === null ? 'neutral' : kpiTone(v, 1)])} style={{ width: `${Math.max(0, Math.min(1, v ?? 0)) * 100}%` }} /></div>
}

/** The whole company on one page. Year, line and period live in the URL (?year=2026&line=1&period=q3, or period=custom&pf=2&pt=5). */
export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const pick = parsePick((k) => params.get(k))
  const yearParam = pick.mode === 'current' ? Number(todayIso().slice(0, 4)) : Number(params.get('year')) || null
  const q = useDash(`dash:company:${yearParam ?? 'latest'}`, PRIORITY.kpi, (signal) => fetchCompanyYear(yearParam, signal))
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) if (v === null) next.delete(k); else next.set(k, v)
    setParams(next, { replace: true })
  }
  return (
    <div className="space-y-6">
      {q.error ? (
        <><PageHeader title="Dashboard" /><Card><ErrorState title="Could not load the dashboard" message={q.error} onRetry={q.reload} /></Card></>
      ) : q.data === null ? (
        <div aria-busy="true" className="space-y-6">
          <PageHeader title="Dashboard" />
          <Skeleton className="h-64" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-36" />)}</div>
          <Skeleton className="h-96" />
        </div>
      ) : <Company d={q.data} lineParam={Number(params.get('line')) || null} pick={pick} set={set} onReload={q.reload} />}
    </div>
  )
}

function Company({ d, lineParam, pick, set, onReload }: { d: CompanyData; lineParam: number | null; pick: PeriodPick; set: (c: Record<string, string | null>) => void; onReload: () => void }) {
  const [selected, setSelected] = useState<number | null>(null)
  const [highSales, setHighSales] = useState(1)
  const [ownKpi, setOwnKpi] = useState<number | null>(null)
  const [resigned, setResigned] = useState(false)

  const last = d.last_sales ?? 0
  const lastKpi = useMemo(() => lastKpiMonth(d.kpi), [d.kpi])
  const today = todayIso()
  const currentMonth = Number(today.slice(5, 7))
  const { mode, n, from, to } = pick
  const period = useMemo(() => resolvePeriod({ mode, n, from, to }, last, lastKpi, currentMonth), [mode, n, from, to, last, lastKpi, currentMonth])
  const years = useMemo(() => [...new Set([Number(today.slice(0, 4)), d.year, ...(d.years ?? [])])].sort((a, b) => b - a), [today, d.year, d.years])
  const lines = useMemo(() => new Map(d.lines.map((l) => [l.id, l.n])), [d.lines])
  const managers = useMemo(() => new Map(d.managers.map((m) => [m.id, m])), [d.managers])
  const managerNames = useMemo(() => new Map(d.managers.map((m) => [m.id, m.n])), [d.managers])
  const repNames = useMemo(() => new Map(d.reps.map((r) => [r.id, r.n])), [d.reps])
  const line = lineParam !== null && lines.has(lineParam) ? lineParam : null

  const v = useMemo(() => {
    if (!period) return null
    const highKpi = ownKpi ?? kpiOf(scope(d.kpi, period, null)).total ?? 0
    const all = repPoints(d, period, null, { highSales, highKpi, resigned })
    const points = line === null ? all : repPoints(d, period, line, { highSales, highKpi, resigned })
    const year = { from: 1, to: Math.max(last, period.to) }
    const coach = coachingWithLine(d)
    const kpiYear = scope(d.kpi, year, line)
    const coachYear = scope(coach, year, line)
    return {
      highKpi, all, points, kpiYear, months: year.to,
      kpi: scope(d.kpi, period, line), sales: scope(d.sales, period, line), coaching: coachingOf(scope(coach, period, line)),
      kpiAll: scope(d.kpi, period, null), salesAll: scope(d.sales, period, null),
      products: productGaps(d, scope(d.products, period, line)), found: findings(d, period, line, points),
      territories: territoryGaps(d.territories, period, line),
      coachByMonth: MONTHS.slice(0, year.to).map((_, i) => coachingOf(coachYear.filter((c) => c.m === i + 1)).avg),
    }
  }, [d, period, line, last, highSales, ownKpi, resigned])

  const header = (
    <PageHeader
      title="Dashboard"
      description={`${line === null ? 'Whole company' : lines.get(line)}, ${d.year}${period ? `. ${period.label}` : ''}`}
      actions={<Button size="sm" onClick={onReload} aria-label="Reload dashboard data"><RefreshCw className="h-4 w-4" aria-hidden /> Reload</Button>}
    />
  )
  const filters = (
    <div className="sticky top-14 z-20 -mx-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-background/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6" role="search" aria-label="Dashboard filters">
      <div role="group" aria-label="Line" className="flex flex-wrap items-center gap-1.5">
        {[{ id: null as number | null, n: 'All lines' }, ...d.lines].map((l) => (
          <button key={l.n} type="button" aria-pressed={line === l.id} onClick={() => { set({ line: l.id === null ? null : String(l.id) }); setSelected(null) }}
            className={cn('h-8 rounded-full border px-3 text-13 transition-colors hover:bg-muted', line === l.id ? 'border-primary bg-accent font-medium text-accent-foreground' : 'text-muted-foreground')}>{l.n}</button>
        ))}
      </div>
      <PeriodFilter value={pick} shown={period ?? { from: 1, to: Math.max(1, last) }} years={years} year={d.year}
        onChange={(p) => { set(pickQuery(p)); setSelected(null) }} onYear={(y) => { set({ year: String(y) }); setSelected(null) }} />
    </div>
  )
  if (!period || !v) {
    return <>{header}{filters}<Card><EmptyState icon={BarChart3} title="No data for this period" description={`Nothing is uploaded for these months of ${d.year} yet. Pick another period, or upload the data.`} action={<Link to="/uploads" className="text-sm font-medium text-accent-foreground underline underline-offset-2">Go to Uploads</Link>} /></Card></>
  }

  const k = kpiOf(v.kpi)
  const s = salesOf(v.sales)
  const sum = (pick: (r: KpiRow) => number | null) => sumOf(v.kpi, pick)
  const point = (i: number, x: number | null) => ({ m: MONTHS[i], v: x, on: i + 1 >= period.from && i + 1 <= period.to })
  const trend = (f: (rows: KpiRow[]) => number | null) => MONTHS.slice(0, v.months).map((_, i) => point(i, f(v.kpiYear.filter((r) => r.m === i + 1))))
  const org = d.org.filter((o) => line === null || o.l === line)
  const vacant = org.filter((o) => o.r === null)
  const missAm = sum((r) => r.miss_am) / 2
  const missPm = sum((r) => r.miss_pm) / 2
  const withSales = new Set(d.sales.map((r) => r.r))
  const tooNew = d.reps.filter((r) => r.active && !withSales.has(r.id)).length

  const lineRows: TeamRow[] = [
    ...d.lines.map((l) => ({ key: String(l.id), name: l.n, sales: v.salesAll.filter((r) => r.l === l.id), kpi: v.kpiAll.filter((r) => r.l === l.id), points: v.all.filter((p) => p.line === l.id) })),
    { key: 'all', name: 'Company', sales: v.salesAll, kpi: v.kpiAll, points: v.all },
  ]
  // managers of the last sales month; a period without sales takes those of its own KPI rows
  const teamIds = period.kpiOnly ? v.kpi.flatMap((r) => (r.g === null ? [] : [r.g])) : d.teams.filter((t) => line === null || t.l === line).map((t) => t.g)
  const managerRows: TeamRow[] = [...new Set(teamIds)].map((g) => {
    const sales = v.sales.filter((r) => r.g === g)
    const kpi = v.kpi.filter((r) => r.g === g)
    return {
      key: String(g), sales, kpi, points: v.points.filter((p) => p.manager === g),
      name: <>{managers.get(g)?.n ?? 'n/a'} {managers.get(g)?.active === false && <Badge>Left</Badge>} <span className="font-normal text-muted-foreground">{[...new Set([...sales, ...kpi].flatMap((r) => (r.l === null ? [] : [lines.get(r.l)])))].join(', ')}</span></>,
    }
  }).filter((r) => r.sales.length > 0 || r.kpi.length > 0)
    .sort((a, b) => (period.kpiOnly ? (kpiOf(a.kpi).total ?? 0) - (kpiOf(b.kpi).total ?? 0) : (salesOf(a.sales).ach ?? 0) - (salesOf(b.sales).ach ?? 0)))

  return (
    <>
      {header}
      {filters}
      {(period.kpiOnly || period.waiting.length > 0) && (
        <div role="status" className="flex items-start gap-2 rounded-card border bg-info-soft px-4 py-3 text-sm text-info">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{period.kpiOnly
            ? `No sales file for ${monthSpan(period.from, period.to)} yet, so this shows field KPIs only.${period.to === currentMonth && d.year === Number(today.slice(0, 4)) ? ' The month is not finished: Coverage and PCF keep rising until it ends.' : ''}`
            : `${monthSpan(period.waiting[0], period.waiting[period.waiting.length - 1])} has no sales file yet, so sales and KPI both stop at ${MONTHS[period.to - 1]}.`}</span>
        </div>
      )}

      <Card className="grid gap-x-8 gap-y-6 p-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-4">
          <div>
            <p className="text-13 font-semibold text-muted-foreground">Sales achievement</p>
            <p className="tnum font-display text-6xl font-extrabold tracking-tight">{pct(s.ach)}</p>
          </div>
          <Meter v={s.ach} />
          {period.kpiOnly ? <p className="text-muted-foreground">No sales file for this period yet</p> : <p><b>EGP {fmtM(s.s)}</b> of {fmtM(s.t)} target <Badge tone={s.ach === null ? 'neutral' : kpiTone(s.ach, 1)}>{signedM(s.gap)}</Badge></p>}
          <div>
            <p className="text-13 font-semibold text-muted-foreground">Total KPI</p>
            <p className="flex flex-wrap items-baseline gap-x-3"><span className="tnum font-display text-kpi font-extrabold tracking-tight">{pct(k.total)}</span><span className="text-13 text-muted-foreground">PCF 50%, Coverage 35%, Ach CR 15%</span></p>
          </div>
          <Meter v={k.total} />
        </div>
        <div>
          <h2 className="mb-3 font-display text-base font-bold">What stands out</h2>
          {v.found.length === 0 && <p className="text-muted-foreground">The findings compare sales with KPIs, so they appear once the sales file is uploaded.</p>}
          <ul className="divide-y">
            {v.found.map((f) => <li key={f.text} className="grid grid-cols-[64px_1fr] items-baseline gap-3 py-2.5 first:pt-0"><b className="tnum font-display text-lg font-extrabold">{f.value}</b><span>{f.text}</span></li>)}
          </ul>
        </div>
      </Card>

      <KpiCharts rows={scope(d.kpi, { from: 1, to: 12 }, line)} months={v.months} period={period} facts={{
        total: '',
        pcf: `${fmtInt(sum((r) => r.valid))} of ${fmtInt(sum((r) => r.target))} target visits.`,
        coverage: `${fmtInt(sum((r) => r.covered))} of ${fmtInt(sum((r) => r.list))} doctors, added up over the months.`,
        ach_cr: `${fmtInt(sum((r) => r.visits))} of ${fmtInt(Math.round(sum((r) => r.expected)))} visits.`,
      }} />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <StatCard label="PM call rate" value={rate(div(sum((r) => r.pm), sum((r) => r.days_pm)))} hint="Clinic visits per rep per PM working day" months={trend((r) => div(sumOf(r, (x) => x.pm), sumOf(r, (x) => x.days_pm)))} fmt={(x) => x.toFixed(1)} />
        <StatCard label="AM call rate" value={rate(div(sum((r) => r.am), sum((r) => r.days_am)))} hint="Hospital and AM center visits per rep per AM working day" months={trend((r) => div(sumOf(r, (x) => x.am), sumOf(r, (x) => x.days_am)))} fmt={(x) => x.toFixed(1)} />
        <StatCard label="Coaching skills" value={v.coaching.avg === null ? 'n/a' : v.coaching.avg.toFixed(2)} hint={v.coaching.visits === 0 ? 'No coaching visits uploaded for this period' : `Average score of ${fmtInt(v.coaching.visits)} coaching visits`} months={v.coachByMonth.map((x, i) => point(i, x))} fmt={(x) => x.toFixed(1)} />
        <StatCard label="Missing days" value={fmtInt(Math.round(missAm + missPm))} hint={`AM ${fmtInt(Math.round(missAm))}, PM ${fmtInt(Math.round(missPm))}. A missing shift counts as half a day`} months={trend((r) => (r.length ? (sumOf(r, (x) => x.miss_am) + sumOf(r, (x) => x.miss_pm)) / 2 : null))} fmt={(x) => fmtInt(Math.round(x))} />
        <StatCard label="Leave days" value={fmtInt(sum((r) => r.leave))} hint={`Also ${fmtInt(sum((r) => r.ow))} office work days and ${fmtInt(sum((r) => r.act))} activity days`} months={trend((r) => (r.length ? sumOf(r, (x) => x.leave) : null))} fmt={(x) => fmtInt(x)} />
        <Card className="flex min-w-0 flex-col p-5">
          <h3 className="font-display text-base font-bold">Team today</h3>
          <div className="tnum font-display text-kpi font-extrabold tracking-tight">{org.length - vacant.length} of {org.length}</div>
          <p className="text-13 text-muted-foreground">areas have a rep. Vacant areas ({vacant.length}):</p>
          <div className="mt-3 flex flex-wrap gap-1.5">{vacant.map((o) => <Badge key={`${o.l}|${o.n}`}>{o.n}, {lines.get(o.l)}</Badge>)}</div>
        </Card>
      </div>

      {last > 0 && <SalesByMonth rows={scope(d.sales, { from: 1, to: last }, line)} last={last} from={period.from} to={period.to} />}

      <Section title="Lines"><TeamTable kpiOnly={period.kpiOnly} head="Line" rows={lineRows} /></Section>
      <Section title="District managers" hint={period.kpiOnly ? 'Lowest Total KPI first' : `Teams as of ${MONTHS[last - 1]}, lowest sales achievement first. Includes sales of their vacant territories.`}><TeamTable kpiOnly={period.kpiOnly} head="Manager" rows={managerRows} /></Section>

      {!period.kpiOnly && (
        <div className="grid gap-4 xl:grid-cols-2">
          <ProductGaps rows={v.products} />
          <TerritoryGaps rows={v.territories} reps={repNames} lines={lines} period={period.label} repMonth={MONTHS[last - 1]} />
        </div>
      )}
      <FieldTime rows={v.kpi} lines={[...lines].filter(([id]) => line === null || id === line)} />

      {!period.kpiOnly && (
        <>
          <RepMatrix points={v.points} highSales={highSales} highKpi={v.highKpi} kpiIsAverage={ownKpi === null} onHighSales={(x) => setHighSales(x ?? 1)} onHighKpi={setOwnKpi} resigned={resigned} onResigned={setResigned}
            selected={selected} onSelect={setSelected} lines={lines} managers={managerNames}
            note={line === null && tooNew > 0 ? `${tooNew} active reps have no sales month yet, so they are not on the chart.` : undefined} />
          <QuadrantLists points={v.points} selected={selected} onSelect={(id) => { setSelected(id); document.getElementById('rep-matrix')?.scrollIntoView({ block: 'start' }) }} lines={lines} />
        </>
      )}
    </>
  )
}
