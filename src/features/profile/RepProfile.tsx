import { useMemo, useState } from 'react'
import { useDateRange } from '../../context/DateRangeContext'
import { fetchKpiRangeRows } from '../../lib/api/range'
import { MONTHLY_ONLY_TIP, aggregateRange } from '../reports/kpiRangeMath'
import { periodLabel } from '../../lib/dateRange'
import { Download } from 'lucide-react'
import { Badge, Card, Skeleton } from '../../components/ui/misc'
import { ErrorState } from '../../components/app/states'
import { Button } from '../../components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/overlay'
import { KpiCard } from '../../components/app/KpiCard'
import { BarsChart } from '../../components/app/charts'
import { ProfileLink } from '../../components/app/ProfileLink'
import { StatusPill } from '../../components/ui/misc'
import type { OrgView } from '../../lib/api/org'
import { downloadCsv } from '../../lib/csv'
import { kpiTone } from '../../lib/kpi'
import { fetchOrgMonth, fetchRepList, fetchRepSpecMix, fetchSalesCube, yearMonths } from '../../lib/api/profile'
import { fmtInt, fmtPct, fmtRate } from '../dashboard/kpiMath'
import { useAsync } from '../dashboard/useAsync'
import { monthLong, monthShort, fmtNum } from '../reports/salesMath'
import { CoachingAnalysis } from './CoachingAnalysis'
import { RepOverview } from './RepOverview'
import { salesByMonth, salesByProduct } from './salesFold'
import { vacantPositionName } from '../../pages/personnel/positions'
import { Fact, ProfileHeader, Section, SimpleTable, VacantPill } from './ui'
import { cn } from '../../lib/utils'

/* ------------------------------------------------ KPIs of a custom day range ------------------------------------------------ */
/** KPIs of the active day range (kpi_range, this rep only). Coverage, PCF and Total KPI are monthly only. */
function RangeKpis({ repId }: { repId: number }) {
  const r = useDateRange()
  const q = useAsync(`kpi:range:${r.from}:${r.to}`, () => fetchKpiRangeRows(r.from, r.to, r.month))
  const mine = useMemo(() => (q.data ? q.data.filter((x) => x.rep_id === repId) : null), [q.data, repId])
  const one = mine && mine.length > 0 ? aggregateRange(mine) : null
  return (
    <Section state={{ ...q, data: mine }} title={`KPIs · ${periodLabel(r.from, r.to)}`} description={`Computed from the days in the range (kpi_range); targets are those of ${r.month.slice(0, 7)}. Coverage, PCF and Total KPI are monthly only (Freq is a monthly target).`} isEmpty={(d) => d.length === 0} emptyTitle="No KPI data in this range" emptyText="The rep has no working days or visits in the selected dates.">
      {() => (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Total visits (C/PC)" value={fmtInt(one?.total_visits ?? null)} empty={one === null} />
          <KpiCard label="Days PM" value={fmtInt(one?.days_pm ?? null)} empty={one === null} />
          <KpiCard label="Missing days PM" value={fmtInt(one?.missing_pm ?? null)} empty={one === null} />
          <KpiCard label="Call Rate PM" value={fmtRate(one?.call_rate_pm ?? null)} empty={one === null} />
          <KpiCard label="Expected visits" value={fmtInt(one?.expected_visits ?? null)} empty={one === null} />
          <KpiCard label="Ach CR" value={fmtPct(one?.ach_cr ?? null)} empty={one?.ach_cr == null} tone={one?.ach_cr != null ? kpiTone(one.ach_cr, 1) : 'neutral'} />
          <KpiCard label="Coverage" value="-" tooltip={MONTHLY_ONLY_TIP} empty />
          <KpiCard label="PCF / Total KPI" value="-" tooltip={MONTHLY_ONLY_TIP} empty />
        </div>
      )}
    </Section>
  )
}

/* ------------------------------------------------ List + coverage ------------------------------------------------ */
const STATUS_TONE = { fully: 'success', partially: 'warning', not_visited: 'danger' } as const
const STATUS_TEXT = { fully: 'Fully', partially: 'Partially', not_visited: 'Not visited' } as const

function ListTab({ repId, month }: { repId: number; month: string }) {
  const list = useAsync(`prof:list:${repId}:${month}`, () => fetchRepList(repId, month))
  const mix = useAsync(`prof:mix:${repId}:${month}`, () => fetchRepSpecMix(repId, month))
  const [cls, setCls] = useState('')
  const [spec, setSpec] = useState('')
  const [status, setStatus] = useState('')
  const rows = (list.data ?? []).filter((d) => (!cls || d.class === cls) && (!spec || d.speciality === spec) && (!status || d.status === status))
  const classes = [...new Set((list.data ?? []).map((d) => d.class).filter((x): x is string => !!x))].sort()
  const specs = [...new Set((list.data ?? []).map((d) => d.speciality).filter((x): x is string => !!x))].sort()
  const count = (s: string) => rows.filter((d) => d.status === s).length
  const sel = 'h-9 rounded-control border bg-card px-2 text-sm'
  return (
    <div className="space-y-4">
      <Section
        state={list} title="List and coverage" description={`The rep's list for ${month.slice(0, 7)} and how each doctor was visited.`}
        isEmpty={(d) => d.length === 0} emptyTitle="No list for this month" emptyText="The rep has no list doctors in the selected month."
        actions={<Button size="sm" disabled={rows.length === 0} onClick={() => downloadCsv(`rep-${repId}-list-${month.slice(0, 7)}.csv`, rows.map((d) => ({ Doctor: d.doctor_name, Account: d.account_name, Speciality: d.speciality, Class: d.class, Freq: d.freq, Visits: d.visits, Status: STATUS_TEXT[d.status] })))}><Download className="h-4 w-4" aria-hidden /> CSV</Button>}
      >
        {() => (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Class" className={sel} value={cls} onChange={(e) => setCls(e.target.value)}><option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}</select>
              <select aria-label="Speciality" className={sel} value={spec} onChange={(e) => setSpec(e.target.value)}><option value="">All specialities</option>{specs.map((c) => <option key={c}>{c}</option>)}</select>
              <select aria-label="Status" className={sel} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{Object.entries(STATUS_TEXT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <span className="tnum ml-auto text-xs text-muted-foreground">{rows.length} doctors · {count('fully')} fully · {count('partially')} partially · {count('not_visited')} not visited</span>
            </div>
            <SimpleTable
              rows={rows} rowKey={(d) => d.doctor_id}
              cols={[
                { h: 'Doctor', cell: (d) => d.doctor_name }, { h: 'Account', cell: (d) => d.account_name ?? '—' }, { h: 'Speciality', cell: (d) => d.speciality ?? '—' },
                { h: 'Class', cell: (d) => d.class ?? '—' }, { h: 'Freq', right: true, cell: (d) => d.freq ?? '—' }, { h: 'Visits', right: true, cell: (d) => d.visits },
                { h: 'Status', cell: (d) => <Badge tone={STATUS_TONE[d.status]}>{STATUS_TEXT[d.status]}</Badge> },
              ]}
            />
          </div>
        )}
      </Section>
      <Section
        state={mix} title="Speciality mix of the list" description="Share of the list per speciality against the line strategy (the Speciality Mix view)."
        isEmpty={(d) => d.length === 0} emptyText="No speciality mix for this rep and month."
      >
        {(rows) => (
          <SimpleTable
            rows={rows} rowKey={(r) => String(r.speciality)}
            cols={[
              { h: 'Speciality', cell: (r) => String(r.speciality ?? '—') }, { h: 'Doctors', right: true, cell: (r) => fmtInt(Number(r.doctors)) },
              { h: 'List share', right: true, cell: (r) => (r.share_pct == null ? '—' : `${Number(r.share_pct).toFixed(1)}%`) },
              { h: 'Strategy', right: true, cell: (r) => (r.strategy_pct == null ? '—' : `${Number(r.strategy_pct).toFixed(1)}%`) },
              { h: 'Diff (pts)', right: true, cell: (r) => <span className={cn(r.is_off === true && 'font-semibold text-danger')}>{r.diff_points == null ? '—' : `${Number(r.diff_points) > 0 ? '+' : ''}${Number(r.diff_points).toFixed(1)}`}</span> },
            ]}
          />
        )}
      </Section>
    </div>
  )
}

/* ------------------------------------------------ Sales ------------------------------------------------ */
export function SalesPanel({ by, id, month, note }: { by: 'rep_id' | 'box_id'; id: number; month: string; note: string }) {
  const q = useAsync(`prof:sales:${by}:${id}:${month.slice(0, 4)}`, () => fetchSalesCube(by, id, month))
  const months = useMemo(() => yearMonths(month), [month])
  return (
    <Section period="monthly" state={q} title="Sales" description={note} isEmpty={(d) => d.length === 0} emptyTitle="No sales" emptyText="No sales rows for this year.">
      {(rows) => {
        const monthly = salesByMonth(rows, months).filter((m) => m.hasData)
        const products = salesByProduct(rows, monthly.map((m) => m.month)).slice(0, 10)
        const ytdS = monthly.reduce((a, m) => a + m.sales, 0)
        const ytdT = monthly.reduce((a, m) => a + m.target, 0)
        return (
          <div className="space-y-5">
            <BarsChart xKey="m" suffix="" series={[{ key: 'sales', name: 'Sales' }, { key: 'target', name: 'Target' }]} data={monthly.map((m) => ({ m: monthShort(m.month), sales: Math.round(m.sales), target: Math.round(m.target) }))} />
            <SimpleTable
              rows={monthly} rowKey={(m) => m.month} maxHeight={320}
              cols={[
                { h: 'Month', cell: (m) => <>{monthLong(m.month)} {m.vacant && <VacantPill />}</> },
                { h: 'Sales', right: true, cell: (m) => fmtNum(m.sales) }, { h: 'Target', right: true, cell: (m) => fmtNum(m.target) },
                { h: 'Achievement', right: true, cell: (m) => fmtPct(m.ach) }, { h: 'Gap', right: true, cell: (m) => fmtNum(m.gap) },
              ]}
            />
            <p className="tnum text-xs text-muted-foreground">Year to date: sales {fmtNum(ytdS)} · target {fmtNum(ytdT)} · achievement {fmtPct(ytdT > 0 ? ytdS / ytdT : null)}</p>
            <div>
              <h4 className="mb-2 text-xs font-semibold text-muted-foreground">Top products (months above)</h4>
              <SimpleTable rows={products} rowKey={(p) => p.product} maxHeight={300} cols={[{ h: 'Product', cell: (p) => p.product }, { h: 'Sales', right: true, cell: (p) => fmtNum(p.sales) }, { h: 'Target', right: true, cell: (p) => fmtNum(p.target) }, { h: 'Achievement', right: true, cell: (p) => fmtPct(p.ach) }, { h: 'Gap', right: true, cell: (p) => fmtNum(p.gap) }]} />
            </div>
          </div>
        )
      }}
    </Section>
  )
}

/* ------------------------------------------------ page ------------------------------------------------ */
export function RepProfile({ id, month, org }: { id: number; month: string; org: OrgView }) {
  const rep = org.repById.get(id)
  const range = useDateRange()
  const [tab, setTab] = useState('overview')
  const om = useAsync(`prof:orgm:rep:${id}:${month}`, () => fetchOrgMonth('rep_id', id, month))
  const managerId = om.data?.find((r) => r.manager_id !== null)?.manager_id ?? null
  const teamQ = useAsync(`prof:orgm:team:${managerId ?? 0}:${month}`, () => (managerId === null ? Promise.resolve([]) : fetchOrgMonth('manager_id', managerId, month)))
  const teamIds = useMemo(() => [...new Set((teamQ.data ?? []).flatMap((r) => (r.rep_id === null ? [] : [r.rep_id])))], [teamQ.data])
  if (!rep) return <Card className="p-6 text-sm">No rep with id {id}.</Card>
  const rows = om.data ?? []
  const box = rows[0] ? org.boxById.get(rows[0].box_id) : undefined
  const lastSpan = org.lastSpanOfRep.get(id)
  const lastBox = lastSpan ? org.boxById.get(lastSpan.box_id) : undefined
  const lineBox = box ?? lastBox
  const mgr = rows.find((r) => r.manager_id !== null)
  const manager = mgr?.manager_id != null ? org.managerById.get(mgr.manager_id) : undefined
  const nsm = rows.find((r) => r.nsm_id !== null)
  const nsmName = nsm?.nsm_id != null ? org.nsmById.get(nsm.nsm_id)?.name : undefined
  const territories = rows.map((r) => org.territoryById.get(r.territory_id)?.name).filter(Boolean).join(', ')
  return (
    <>
      <ProfileHeader name={rep.name} code={rep.code} role="Medical Rep" line={lineBox ? org.lineById.get(lineBox.line_id)?.name : null} status={<StatusPill status={rep.status} />}>
        <Fact label={`Box (${month.slice(0, 7)})`}>{box ? <ProfileLink type="box" id={box.id}>{box.name}</ProfileLink> : om.loading ? '…' : <VacantPill what="No box this month" />}</Fact>
        {rep.status === 'Resigned' && lastBox && <Fact label="Last box"><ProfileLink type="box" id={lastBox.id}>{lastBox.name}</ProfileLink></Fact>}
        <Fact label="Territories">{territories || '—'}</Fact>
        <Fact label="Manager">{manager ? <ProfileLink type="manager" id={manager.id}>{manager.name}</ProfileLink> : om.loading ? '…' : <VacantPill what={(mgr?.manager_id != null && vacantPositionName(mgr.manager_id, org)) || 'Manager vacant'} />}</Fact>
        <Fact label="NSM">{nsmName ?? '—'}</Fact>
        <Fact label="Hire date">{rep.hire_date ?? '—'}</Fact>
        {rep.resign_date && <Fact label="Last day">{rep.resign_date}</Fact>}
      </ProfileHeader>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="coaching">Coaching Skills analysis</TabsTrigger><TabsTrigger value="list">List + Coverage</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="space-y-6">
          {!range.isFullMonth && <RangeKpis repId={id} />}
          {om.data ? <RepOverview repId={id} managerId={managerId} month={month} teamIds={teamIds} onCoaching={() => setTab('coaching')} /> : om.error ? <ErrorState message={om.error} onRetry={om.reload} /> : <Skeleton className="h-64" />}
        </TabsContent>
        <TabsContent value="coaching">{om.data ? <CoachingAnalysis repId={id} managerId={managerId} month={month} /> : om.error ? <ErrorState message={om.error} onRetry={om.reload} /> : <Skeleton className="h-64" />}</TabsContent>
        <TabsContent value="list"><ListTab repId={id} month={month} /></TabsContent>
      </Tabs>
    </>
  )
}
