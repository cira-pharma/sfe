import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BarChart3, RefreshCw } from 'lucide-react'
import { EmptyState, ErrorState, PageHeader } from '../components/app/states'
import { Button } from '../components/ui/button'
import { Badge, Card, Skeleton } from '../components/ui/misc'
import { fetchCompanyYear } from '../lib/api/dash'
import { kpiTone, toneBg } from '../lib/kpi'
import { cn } from '../lib/utils'
import { FieldTime, KpiByMonth, ProductGaps, SalesByMonth, Section, StatCard, TeamTable, TerritoryGaps, type TeamRow } from '../features/dashboard/CompanySections'
import { QuadrantLists, RepMatrix } from '../features/dashboard/RepMatrix'
import {
  MONTHS, coachingOf, coachingWithLine, div, findings, fmtM, kpiOf, periodOptions, productGaps, repPoints, salesOf, scope, signedM, sumOf, type CompanyData, type KpiRow,
} from '../features/dashboard/companyMath'
import { fmtInt, fmtPct, fmtRate } from '../features/dashboard/kpiMath'
import { PRIORITY, useDash } from '../features/dashboard/useDash'

const pct = (v: number | null) => (v === null ? 'n/a' : fmtPct(v))
const rate = (v: number | null) => (v === null ? 'n/a' : fmtRate(v))
const selectClass = 'h-9 rounded-control border bg-card px-2 text-13'

function Meter({ v }: { v: number | null }) {
  return <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', toneBg[v === null ? 'neutral' : kpiTone(v, 1)])} style={{ width: `${Math.max(0, Math.min(1, v ?? 0)) * 100}%` }} /></div>
}

/** The whole company on one page. Year, line and period live in the URL (?year=2026&line=1&period=q3). */
export default function Dashboard() {
  const [params, setParams] = useSearchParams()
  const yearParam = Number(params.get('year')) || null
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
      ) : <Company d={q.data} lineParam={Number(params.get('line')) || null} periodParam={params.get('period')} set={set} onReload={q.reload} />}
    </div>
  )
}

function Company({ d, lineParam, periodParam, set, onReload }: { d: CompanyData; lineParam: number | null; periodParam: string | null; set: (c: Record<string, string | null>) => void; onReload: () => void }) {
  const [selected, setSelected] = useState<number | null>(null)
  const [highSales, setHighSales] = useState(1)
  const [ownKpi, setOwnKpi] = useState<number | null>(null)
  const [resigned, setResigned] = useState(false)

  const last = d.last_sales ?? 0
  const periods = useMemo(() => periodOptions(last), [last])
  const period = periods.find((p) => p.key === periodParam) ?? periods[0]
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
    const year = { from: 1, to: last }
    const coach = coachingWithLine(d)
    const kpiYear = scope(d.kpi, year, line)
    const coachYear = scope(coach, year, line)
    return {
      highKpi, all, points, kpiYear,
      kpi: scope(d.kpi, period, line), sales: scope(d.sales, period, line), coaching: coachingOf(scope(coach, period, line)),
      kpiAll: scope(d.kpi, period, null), salesAll: scope(d.sales, period, null),
      products: productGaps(d, scope(d.products, period, line)), found: findings(d, period, line, points),
      coachByMonth: MONTHS.slice(0, last).map((_, i) => coachingOf(coachYear.filter((c) => c.m === i + 1)).avg),
    }
  }, [d, period, line, last, highSales, ownKpi, resigned])

  const header = (
    <PageHeader
      title="Dashboard"
      description={period ? `${line === null ? 'Whole company' : lines.get(line)}, ${d.year}. Sales and KPI cover the same months, up to the last month with sales.` : undefined}
      actions={<Button size="sm" onClick={onReload} aria-label="Reload dashboard data"><RefreshCw className="h-4 w-4" aria-hidden /> Reload</Button>}
    />
  )
  if (!period || !v) {
    return <>{header}<Card><EmptyState icon={BarChart3} title={`No sales for ${d.year}`} description="The dashboard compares sales with KPIs, so it starts with the first uploaded sales month." action={<Link to="/uploads" className="text-sm font-medium text-accent-foreground underline underline-offset-2">Go to Uploads</Link>} /></Card></>
  }

  const k = kpiOf(v.kpi)
  const s = salesOf(v.sales)
  const sum = (pick: (r: KpiRow) => number | null) => sumOf(v.kpi, pick)
  const trend = (f: (rows: KpiRow[]) => number | null) => MONTHS.slice(0, last).map((_, i) => f(v.kpiYear.filter((r) => r.m === i + 1)))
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
  const managerRows: TeamRow[] = [...new Set(d.teams.filter((t) => line === null || t.l === line).map((t) => t.g))].map((g) => {
    const sales = v.sales.filter((r) => r.g === g)
    return {
      key: String(g), sales, kpi: v.kpi.filter((r) => r.g === g), points: v.points.filter((p) => p.manager === g),
      name: <>{managers.get(g)?.n ?? 'n/a'} {managers.get(g)?.active === false && <Badge>Left</Badge>} <span className="font-normal text-muted-foreground">{[...new Set(sales.map((r) => lines.get(r.l)))].join(', ')}</span></>,
    }
  }).filter((r) => r.sales.length > 0).sort((a, b) => (salesOf(a.sales).ach ?? 0) - (salesOf(b.sales).ach ?? 0))

  return (
    <>
      {header}
      <div className="sticky top-14 z-20 -mx-4 flex flex-wrap items-center gap-x-6 gap-y-2 border-b bg-background/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6" role="search" aria-label="Dashboard filters">
        <div role="group" aria-label="Line" className="flex flex-wrap items-center gap-1.5">
          {[{ id: null as number | null, n: 'All lines' }, ...d.lines].map((l) => (
            <button key={l.n} type="button" aria-pressed={line === l.id} onClick={() => { set({ line: l.id === null ? null : String(l.id) }); setSelected(null) }}
              className={cn('h-8 rounded-full border px-3 text-13 transition-colors hover:bg-muted', line === l.id ? 'border-primary bg-accent font-medium text-accent-foreground' : 'text-muted-foreground')}>{l.n}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Period" className={selectClass} value={period.key} onChange={(e) => set({ period: e.target.value === 'ytd' ? null : e.target.value })}>
            {periods.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          {(d.years ?? []).length > 1 && (
            <select aria-label="Year" className={selectClass} value={d.year} onChange={(e) => set({ year: e.target.value, period: null })}>{d.years?.map((y) => <option key={y} value={y}>{y}</option>)}</select>
          )}
        </div>
      </div>

      <Card className="grid gap-x-8 gap-y-6 p-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="space-y-4">
          <div>
            <p className="text-13 font-semibold text-muted-foreground">Sales achievement</p>
            <p className="tnum font-display text-6xl font-extrabold tracking-tight">{pct(s.ach)}</p>
          </div>
          <Meter v={s.ach} />
          <p><b>EGP {fmtM(s.s)}</b> of {fmtM(s.t)} target <Badge tone={s.ach === null ? 'neutral' : kpiTone(s.ach, 1)}>{signedM(s.gap)}</Badge></p>
          <div>
            <p className="text-13 font-semibold text-muted-foreground">Total KPI</p>
            <p className="flex flex-wrap items-baseline gap-x-3"><span className="tnum font-display text-kpi font-extrabold tracking-tight">{pct(k.total)}</span><span className="text-13 text-muted-foreground">PCF 50%, Coverage 35%, Ach CR 15%</span></p>
          </div>
          <Meter v={k.total} />
        </div>
        <div>
          <h2 className="mb-3 font-display text-base font-bold">What stands out</h2>
          <ul className="divide-y">
            {v.found.map((f) => <li key={f.text} className="grid grid-cols-[64px_1fr] items-baseline gap-3 py-2.5 first:pt-0"><b className="tnum font-display text-lg font-extrabold">{f.value}</b><span>{f.text}</span></li>)}
          </ul>
        </div>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Coverage" value={pct(k.coverage)} hint="List doctors visited at least once" spark={trend((r) => kpiOf(r).coverage)} />
        <StatCard label="PCF" value={pct(k.pcf)} hint={`${fmtInt(sum((r) => r.valid))} of ${fmtInt(sum((r) => r.target))} target visits`} spark={trend((r) => kpiOf(r).pcf)} />
        <StatCard label="Ach CR, PM" value={pct(k.ach_cr)} hint={`${fmtInt(sum((r) => r.visits))} clinic visits`} spark={trend((r) => kpiOf(r).ach_cr)} />
        <StatCard label="Call rate AM / PM" value={`${rate(div(sum((r) => r.am), sum((r) => r.days_am)))} / ${rate(div(sum((r) => r.pm), sum((r) => r.days_pm)))}`} hint="Visits per working day. Trend: PM" spark={trend((r) => div(sumOf(r, (x) => x.pm), sumOf(r, (x) => x.days_pm)))} />
        <StatCard label="Coaching skills" value={v.coaching.avg === null ? 'n/a' : v.coaching.avg.toFixed(2)} hint={`Average score of ${fmtInt(v.coaching.visits)} coaching visits`} spark={v.coachByMonth} />
        <StatCard label="Missing days" value={fmtInt(Math.round(missAm + missPm))} hint={`AM ${fmtInt(Math.round(missAm))}, PM ${fmtInt(Math.round(missPm))} (half a day per shift)`} spark={trend((r) => (r.length ? (sumOf(r, (x) => x.miss_am) + sumOf(r, (x) => x.miss_pm)) / 2 : null))} />
        <StatCard label="Leave days" value={fmtInt(sum((r) => r.leave))} hint={`Office work ${fmtInt(sum((r) => r.ow))}, activities ${fmtInt(sum((r) => r.act))}. Any part of a day counts`} spark={trend((r) => (r.length ? sumOf(r, (x) => x.leave) : null))} />
        <StatCard label="Team today" value={`${org.length - vacant.length} of ${org.length}`} hint={`areas filled, ${vacant.length} vacant`} />
      </div>

      <RepMatrix points={v.points} highSales={highSales} highKpi={v.highKpi} kpiIsAverage={ownKpi === null} onHighSales={(x) => setHighSales(x ?? 1)} onHighKpi={setOwnKpi} resigned={resigned} onResigned={setResigned}
        selected={selected} onSelect={setSelected} lines={lines} managers={managerNames}
        note={line === null && tooNew > 0 ? `${tooNew} active reps have no sales month yet, so they are not on the chart.` : undefined} />
      <QuadrantLists points={v.points} selected={selected} onSelect={(id) => { setSelected(id); document.getElementById('rep-matrix')?.scrollIntoView({ block: 'start' }) }} lines={lines} />

      <div className="grid gap-4 xl:grid-cols-2">
        <SalesByMonth rows={scope(d.sales, { from: 1, to: last }, line)} last={last} from={period.from} to={period.to} />
        <KpiByMonth rows={scope(d.kpi, { from: 1, to: 12 }, line)} last={last} />
      </div>

      <Section title="Lines"><TeamTable head="Line" rows={lineRows} /></Section>
      <Section title="District managers" hint={`Teams as of ${MONTHS[last - 1]}, lowest sales achievement first. Includes sales of their vacant territories.`}><TeamTable head="Manager" rows={managerRows} /></Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <ProductGaps rows={v.products} />
        <TerritoryGaps rows={d.territories.filter((t) => line === null || t.l === line)} reps={repNames} lines={lines} period={`${periods[0].label}, whatever the period chosen`} repMonth={MONTHS[last - 1]} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <FieldTime rows={v.kpi} lines={[...lines].filter(([id]) => line === null || id === line)} />
        <Section title="Vacant areas today" hint={`${vacant.length} of ${org.length} areas have no rep this month`}>
          <div className="flex flex-wrap gap-2">{vacant.map((o) => <Badge key={`${o.l}|${o.n}`}>{o.n}, {lines.get(o.l)}</Badge>)}</div>
        </Section>
      </div>
    </>
  )
}
