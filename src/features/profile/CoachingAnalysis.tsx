import { ArrowDownRight, ArrowRight, ArrowUpRight, ClipboardList, GraduationCap, Layers, Lightbulb, LineChart as LineIcon, ListOrdered, Search, TrendingUp, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { EmptyState, ErrorState } from '../../components/app/states'
import { Badge, Skeleton } from '../../components/ui/misc'
import { fetchRepCoachingFull, lastDayOf, yearMonths, yearStart } from '../../lib/api/profile'
import { cn } from '../../lib/utils'
import { useAsync } from '../dashboard/useAsync'
import { monthLong, monthShort } from '../reports/salesMath'
import { InfoCard, Lines, MarkBar, YtdTile } from './cards360'
import { gap2, coachSummary, findings, GAP_POINTS, groupViews, monthlyAvg, recommendations, skillViews, type SkillMove, type SkillStatus } from './coachingAnalysis'
import { SimpleTable } from './ui'

const f2 = (v: number | null) => (v === null ? '—' : v.toFixed(2))
const signed = (v: number | null) => (v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}`)
const STATUS: Record<SkillStatus, { text: string; tone: 'danger' | 'neutral' | 'success' }> = { priority: { text: 'Priority', tone: 'danger' }, on_par: { text: 'Near company', tone: 'neutral' }, strength: { text: 'Strength', tone: 'success' } }
const FILTERS = [{ id: 'all', label: 'All skills' }, { id: 'priority', label: 'Priorities' }, { id: 'on_par', label: 'Near company' }, { id: 'strength', label: 'Strengths' }] as const
const DOT = { good: 'bg-success', bad: 'bg-danger', info: 'bg-info' } as const

function Move({ move, v }: { move: SkillMove; v: number | null }) {
  const Icon = move === 'up' ? ArrowUpRight : move === 'down' ? ArrowDownRight : ArrowRight
  return <span className={cn('tnum inline-flex items-center gap-1 font-semibold', move === 'up' ? 'text-success' : move === 'down' ? 'text-danger' : 'text-muted-foreground')}><Icon className="h-3.5 w-3.5" aria-hidden />{signed(v)}</span>
}

/** Coaching skills analysis of a rep: level, direction, line chart per skill, and rule-based recommendations. January to the selected month. */
export function CoachingAnalysis({ repId, managerId, month }: { repId: number; managerId: number | null; month: string }) {
  const q = useAsync(`prof:coachfull:${repId}:${managerId ?? 0}:${month}`, () => fetchRepCoachingFull(repId, managerId, yearStart(month), month))
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all')
  const data = q.data
  const a = useMemo(() => {
    if (!data) return null
    const lastData = data.trend.map((t) => t.month).sort().pop() ?? month
    const months = yearMonths(month).filter((m) => m <= month && m <= lastData)
    const sum = coachSummary(data.visits)
    const skills = skillViews(data.visits, data.catalog, months)
    const groups = groupViews(skills)
    return { months, sum, skills, groups, monthly: monthlyAvg(data.visits, months), findings: findings(sum, skills, groups, data.company), recs: recommendations(sum, skills) }
  }, [data, month])

  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />
  if (!data || !a) return <div aria-busy="true" aria-label="Loading coaching analysis" className="space-y-4"><Skeleton className="h-28" /><Skeleton className="h-64" /></div>
  if (a.sum.visits === 0) return <EmptyState icon={GraduationCap} title="No coaching" description={`No coaching evaluations for this rep from January to ${monthLong(month)}.`} />

  const teamVals = data.catalog.flatMap((c) => (c.team === null ? [] : [c.team]))
  const team = teamVals.length > 0 ? teamVals.reduce((x, y) => x + y, 0) / teamVals.length : null
  const period = `January to ${monthLong(a.months[a.months.length - 1] ?? month)}`
  const co = new Map(data.trend.map((t) => [t.month, t.avg_score]))
  const shown = a.skills.filter((s) => filter === 'all' || s.status === filter)
  const count = (s: SkillStatus) => a.skills.filter((x) => x.status === s).length

  return (
    <div className="space-y-6">
      <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <YtdTile sec="coaching" icon={GraduationCap} label="Coaching Skills average" value={`${f2(a.sum.avg)} / 5`} lines={[period]} />
        <YtdTile sec="coaching" icon={Users} label="Against company and team" value={data.company === null || a.sum.avg === null ? '—' : signed(gap2(a.sum.avg, data.company))} tone={data.company !== null && a.sum.avg !== null ? (a.sum.avg >= data.company ? 'success' : 'danger') : 'neutral'} lines={[`Company ${f2(data.company)}`, team === null ? 'No team figure' : `Manager's team ${f2(team)}`]} />
        <YtdTile sec="coaching" icon={TrendingUp} label="Change this year" value={signed(a.sum.change)} tone={a.sum.change === null ? 'neutral' : a.sum.change > 0 ? 'success' : a.sum.change < 0 ? 'danger' : 'neutral'} lines={a.sum.change === null ? ['Needs at least two coached months'] : [`${f2(a.sum.early)} in the first months, ${f2(a.sum.recent)} in the latest`]} />
        <YtdTile sec="coaching" icon={ClipboardList} label="Coaching visits" value={String(a.sum.visits)} lines={[`Manager ${a.sum.manager.n}, training ${a.sum.training.n}`, a.sum.lastVisit ? `Last on ${a.sum.lastVisit}` : 'No dates']} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <InfoCard sec="coaching" icon={LineIcon} title="Average score per month" sub="This rep against the company" className="xl:col-span-2">
          <Lines label="Average coaching score per month" height={260} fmt={(v) => String(Math.round(v * 100) / 100)} domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} series={[{ key: 'rep', name: 'This rep', color: 'hsl(var(--sec-coaching))' }, { key: 'co', name: 'Company', color: 'hsl(var(--muted-foreground))', dash: true }]} data={a.months.map((m, i) => ({ m: monthShort(m), rep: a.monthly[i], co: co.get(m) ?? null }))} />
        </InfoCard>
        <InfoCard sec="coaching" icon={Search} title="Reading of the scores" sub={period}>
          <ul className="space-y-3">{a.findings.map((f) => <li key={f.text} className="flex gap-2.5 text-13"><span aria-hidden className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[f.tone])} /><span>{f.text}</span></li>)}</ul>
        </InfoCard>
      </div>

      <InfoCard sec="coaching" icon={Lightbulb} title="Recommendations" sub="Built by fixed rules from the scores: largest gaps to the company first, then falling skills">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {a.recs.map((r, i) => (
            <article key={r.id} className="flex flex-col gap-2 rounded-xl border bg-background/60 p-4">
              <h4 className="flex items-center gap-2 text-sm font-bold"><span aria-hidden className="tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sec/10 text-xs text-sec">{i + 1}</span>{r.title}</h4>
              <p className="text-13 text-muted-foreground">{r.why}</p>
              <p className="text-13"><b>Do:</b> {r.action}</p>
              {r.check && <p className="text-13"><b>Check:</b> {r.check}</p>}
            </article>
          ))}
        </div>
      </InfoCard>

      <InfoCard sec="coaching" icon={LineIcon} title="Every skill per month" sub="Line = this rep, dashed line = company average of the period. Lowest score first.">
        <div role="group" aria-label="Filter skills" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} className={cn('rounded-full border px-3 py-1.5 text-13 font-medium text-muted-foreground transition-colors hover:bg-muted', filter === f.id && 'border-sec/40 bg-sec/10 text-foreground')}>{f.label} <span className="tnum">{f.id === 'all' ? a.skills.length : count(f.id)}</span></button>)}
        </div>
        {shown.length === 0 ? <p className="py-6 text-center text-13 text-muted-foreground">No skill in this group.</p> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
            {shown.map((s) => (
              <div key={s.code} className="min-w-0 rounded-xl border p-3">
                <div className="flex items-start justify-between gap-2"><h4 className="text-13 font-semibold leading-tight">{s.name}</h4><Badge tone={STATUS[s.status].tone} className="shrink-0">{STATUS[s.status].text}</Badge></div>
                <div className="mb-1 mt-1.5 flex items-baseline justify-between gap-2 text-xs text-muted-foreground"><span><b className="tnum text-lg text-foreground">{f2(s.score)}</b> company {f2(s.company)}</span><Move move={s.move} v={s.change} /></div>
                <Lines label={`${s.name} per month`} height={104} legend={false} axis={false} fmt={f2} domain={[1, 5]} reference={s.company} series={[{ key: 'v', name: s.name, color: 'hsl(var(--sec-coaching))' }]} data={a.months.map((m, i) => ({ m: monthShort(m), v: s.monthly[i] }))} />
              </div>
            ))}
          </div>
        )}
      </InfoCard>

      <div className="grid gap-4 xl:grid-cols-3">
        <InfoCard sec="coaching" icon={ListOrdered} title="Skills table" sub={`Priority = ${GAP_POINTS} or more under the company, strength = ${GAP_POINTS} or more over it`} className="xl:col-span-2">
          <SimpleTable
            rows={a.skills} rowKey={(s) => s.code} maxHeight={820}
            cols={[
              { h: 'Skill', cell: (s) => s.name }, { h: 'Score', right: true, cell: (s) => <b>{f2(s.score)}</b> }, { h: 'Company', right: true, cell: (s) => f2(s.company) }, { h: 'Team', right: true, cell: (s) => f2(s.team) },
              { h: 'Gap', right: true, cell: (s) => signed(s.gap) }, { h: 'First months', right: true, cell: (s) => f2(s.early) }, { h: 'Latest months', right: true, cell: (s) => f2(s.recent) }, { h: 'Change', right: true, cell: (s) => <Move move={s.move} v={s.change} /> },
              { h: 'Status', cell: (s) => <Badge tone={STATUS[s.status].tone} className="whitespace-nowrap">{STATUS[s.status].text}</Badge> },
            ]}
          />
        </InfoCard>
        <div className="grid content-start gap-4">
          <InfoCard sec="coaching" icon={Layers} title="Skill areas" sub="Marker = company">
            <div className="space-y-3">{a.groups.map((g) => <MarkBar key={g.id} label={g.name} text={f2(g.score)} value={g.score / 5} mark={g.company === null ? null : g.company / 5} title={`${g.name}: ${f2(g.score)}, company ${f2(g.company)}`} />)}</div>
          </InfoCard>
          <InfoCard sec="coaching" icon={ClipboardList} title="Coaching visits" sub={`Up to ${lastDayOf(a.months[a.months.length - 1] ?? month)}, latest first`}>
            <SimpleTable rows={[...data.visits].reverse()} rowKey={(v) => v.visit_id} maxHeight={300} cols={[{ h: 'Date', cell: (v) => v.visit_date ?? '—' }, { h: 'Evaluator', cell: (v) => v.evaluator ?? '—' }, { h: 'Score', right: true, cell: (v) => f2(v.avg_score) }]} />
          </InfoCard>
        </div>
      </div>
    </div>
  )
}
