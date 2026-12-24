import type { ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, type LabelProps } from 'recharts'
import { ChartTip, axisProps } from '../../components/app/charts'
import { Badge, Card } from '../../components/ui/misc'
import { kpiTone, toneText } from '../../lib/kpi'
import { cn } from '../../lib/utils'
import { fmtInt, fmtPct, fmtRate } from './kpiMath'
import { MONTHS, QUADRANTS, countQuadrants, div, fmtM, kpiOf, lastKpiMonth, salesOf, signedM, sumOf, type KpiRow, type ProductGap, type RepPoint, type SalesRow, type TerritoryGap } from './companyMath'

export function Section({ title, hint, children, className }: { title: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={cn('min-w-0 p-5', className)}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-base font-bold">{title}</h2>
        {hint && <p className="text-13 text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </Card>
  )
}

export const PctBadge = ({ v }: { v: number | null }) => <Badge tone={v === null ? 'neutral' : kpiTone(v, 1)} className="tnum">{v === null ? 'n/a' : fmtPct(v)}</Badge>

export interface MonthValue { m: string; v: number | null; on: boolean }

/** One column per month with its value written on it, so no axis has to be read. Months outside the period are faded. */
function MonthColumns({ data, label, fmt, tip, color, height }: { data: MonthValue[]; label: string; fmt: (v: number) => string; tip: (v: number) => string; color: string; height: number }) {
  const max = Math.max(0, ...data.map((d) => d.v ?? 0))
  const text = (p: LabelProps) => {
    const d = data[Number(p.index)]
    if (!d || d.v === null) return null
    return <text x={Number(p.x) + Number(p.width) / 2} y={Number(p.y) - 6} textAnchor="middle" className={cn('tnum', Number(p.width) < 22 ? 'text-[10px]' : 'text-xs', d.on ? 'fill-foreground font-semibold' : 'fill-muted-foreground')}>{fmt(d.v)}</text>
  }
  return (
    <div role="img" aria-label={`${label} by month: ${data.filter((d) => d.v !== null).map((d) => `${d.m} ${fmt(d.v ?? 0)}`).join(', ')}`} style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 20, right: 0, left: 0, bottom: 0 }} barCategoryGap="18%">
          <XAxis dataKey="m" {...axisProps} interval={0} height={24} />
          <YAxis hide domain={[0, max > 0 ? max : 1]} />
          <Tooltip content={<ChartTip fmt={tip} />} cursor={{ fill: 'hsl(var(--muted))' }} />
          <Bar dataKey="v" name={label} fill={color} maxBarSize={36} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((d) => <Cell key={d.m} fillOpacity={d.on ? 1 : 0.3} />)}
            <LabelList dataKey="v" content={text} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

/** "Nov is 2.9 points above Oct": the last two months of the period, nothing when the last one is not finished. */
function lastChange(data: MonthValue[]): string | null {
  const on = data.filter((d) => d.on && d.v !== null)
  const [a, b] = on.slice(-2)
  if (!a || !b || a.v === null || b.v === null) return null
  const pts = Math.round((b.v - a.v) * 1000) / 10
  return pts === 0 ? `${b.m} is the same as ${a.m}.` : `${b.m} is ${Math.abs(pts).toFixed(1)} points ${pts > 0 ? 'above' : 'below'} ${a.m}.`
}

export type KpiKey = 'total' | 'coverage' | 'pcf' | 'ach_cr'
const KPI_CHARTS: { key: KpiKey; name: string; meaning: string; color: string }[] = [
  { key: 'total', name: 'Total KPI', meaning: 'PCF 50% + Coverage 35% + Ach CR 15%', color: 'var(--chart-1)' },
  { key: 'pcf', name: 'PCF', meaning: 'Visits done out of the visits each doctor should get. Half of Total KPI', color: 'var(--chart-3)' },
  { key: 'coverage', name: 'Coverage', meaning: 'List doctors visited at least once in the month', color: 'var(--chart-2)' },
  { key: 'ach_cr', name: 'Ach CR (PM)', meaning: 'Clinic visits done out of the call rate target', color: 'var(--chart-5)' },
]

/** A large chart per KPI: the figure of the period, what it means, then every month. */
export function KpiCharts({ rows, months, period, facts }: { rows: KpiRow[]; months: number; period: { from: number; to: number; label: string; kpiOnly: boolean }; facts: Record<KpiKey, string> }) {
  const byMonth = MONTHS.slice(0, months).map((m, i) => ({ m, on: i + 1 >= period.from && i + 1 <= period.to, k: kpiOf(rows.filter((r) => r.m === i + 1)) }))
  const now = kpiOf(rows.filter((r) => r.m >= period.from && r.m <= period.to))
  const lastKpi = lastKpiMonth(rows)
  const next = lastKpi > months ? kpiOf(rows.filter((r) => r.m === lastKpi)).total : null
  return (
    <section aria-labelledby="kpi-charts" className="space-y-4">
      <div>
        <h2 id="kpi-charts" className="font-display text-lg font-bold">Field KPIs by month</h2>
        <p className="text-sm text-muted-foreground">The large figures cover the whole period: {period.label}.{next !== null && ` ${MONTHS[lastKpi - 1]} so far: Total KPI ${fmtPct(next)}, the month is not finished.`}</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {KPI_CHARTS.map((c) => {
          const data = byMonth.map((x) => ({ m: x.m, on: x.on, v: x.k[c.key] }))
          const change = period.kpiOnly ? null : lastChange(data)
          return (
            <Card key={c.key} className="min-w-0 p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="font-display text-base font-bold">{c.name}</h3>
                  <p className="text-13 text-muted-foreground">{c.meaning}</p>
                </div>
                <PctBig v={now[c.key]} />
              </div>
              <div className="mt-3"><MonthColumns data={data} label={c.name} fmt={(v) => fmtPct(v, 0)} tip={(v) => fmtPct(v)} color={c.color} height={220} /></div>
              <p className="mt-2 text-13 text-muted-foreground">{[facts[c.key], change].filter(Boolean).join(' ')}</p>
            </Card>
          )
        })}
      </div>
    </section>
  )
}

const PctBig = ({ v }: { v: number | null }) => <span className={`tnum shrink-0 font-display text-4xl font-extrabold tracking-tight ${toneText[v === null ? 'neutral' : kpiTone(v, 1)]}`}>{v === null ? 'n/a' : fmtPct(v)}</span>

export function StatCard({ label, value, hint, months, fmt }: { label: string; value: string; hint: ReactNode; months?: MonthValue[]; fmt?: (v: number) => string }) {
  return (
    <Card className="flex min-w-0 flex-col p-5">
      <h3 className="font-display text-base font-bold">{label}</h3>
      <div className="tnum font-display text-kpi font-extrabold tracking-tight">{value}</div>
      <p className="text-13 text-muted-foreground">{hint}</p>
      {months && fmt && <div className="mt-auto pt-3"><MonthColumns data={months} label={label} fmt={fmt} tip={fmt} color="var(--chart-1)" height={140} /></div>}
    </Card>
  )
}

const Key = ({ color, name, line }: { color: string; name: string; line?: boolean }) => (
  <span className="inline-flex items-center gap-1.5"><span aria-hidden className={line ? 'h-0.5 w-4' : 'h-2.5 w-2.5 rounded-sm'} style={{ background: color }} />{name}</span>
)

/** Columns = sales, short bar = target, label = achievement. Months outside the period are faded. */
export function SalesByMonth({ rows, last, from, to }: { rows: SalesRow[]; last: number; from: number; to: number }) {
  const data = MONTHS.slice(0, last).map((m, i) => {
    const s = salesOf(rows.filter((r) => r.m === i + 1))
    return { m, s: s.s / 1e6, t: s.t / 1e6, ach: s.ach, on: i + 1 >= from && i + 1 <= to }
  })
  const mark = (p: { cx?: number; cy?: number; index?: number }) => (p.cx === undefined || p.cy === undefined ? <g key={p.index} /> : (
    <g key={p.index}>
      <line x1={p.cx - 16} x2={p.cx + 16} y1={p.cy} y2={p.cy} stroke="hsl(var(--card))" strokeWidth={5} />
      <line x1={p.cx - 16} x2={p.cx + 16} y1={p.cy} y2={p.cy} stroke="hsl(var(--muted-foreground))" strokeWidth={3} />
    </g>
  ))
  const max = Math.max(1, ...data.flatMap((d) => [d.s, d.t]))
  // the label sits above whichever is higher, the column or the target mark
  const label = (p: LabelProps) => {
    const d = data[Number(p.index)]
    const x = Number(p.x) + Number(p.width) / 2
    const base = Number(p.y) + Number(p.height)
    const y = d && d.s > 0 ? base - (Number(p.height) * Math.max(d.s, d.t)) / d.s - 8 : base - 8
    return <text x={x} y={y} textAnchor="middle" className="fill-muted-foreground text-[11px]">{d?.ach == null ? '' : fmtPct(d.ach, 0)}</text>
  }
  return (
    <Section title="Sales against target by month" hint="EGP million, achievement above each month">
      <div className="mb-2 flex gap-4 text-xs text-muted-foreground"><Key color="var(--chart-1)" name="Sales" /><Key color="hsl(var(--muted-foreground))" name="Target" line /></div>
      <div role="img" aria-label="Sales and target by month" className="h-64">
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 20, right: 4, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="m" {...axisProps} />
            <YAxis {...axisProps} domain={[0, Math.ceil(max / 5) * 5]} />
            <Tooltip content={<ChartTip fmt={(v) => `${v.toFixed(1)}M`} />} cursor={{ fill: 'hsl(var(--muted))' }} />
            <Bar dataKey="s" name="Sales" fill="var(--chart-1)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.m} fillOpacity={d.on ? 1 : 0.35} />)}
              <LabelList dataKey="ach" content={label} />
            </Bar>
            <Line dataKey="t" name="Target" stroke="hsl(var(--muted-foreground))" strokeWidth={0} dot={mark} activeDot={false} legendType="none" isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Section>
  )
}

/* ------------------------------------ tables ------------------------------------ */
const th = 'whitespace-nowrap border-b px-2 py-2 text-right text-xs font-semibold text-muted-foreground'
const td = 'tnum whitespace-nowrap px-2 py-2 text-right'
const first = 'sticky left-0 bg-card text-left max-sm:max-w-36 max-sm:whitespace-normal'

export interface TeamRow { key: string; name: ReactNode; sales: SalesRow[]; kpi: KpiRow[]; points: RepPoint[] }
/** Sales, KPI and the four matrix groups per team (lines or managers). `kpiOnly` = no sales in the period: KPI columns only. */
export function TeamTable({ head, rows, kpiOnly = false }: { head: string; rows: TeamRow[]; kpiOnly?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-13">
        <thead><tr>
          <th className={cn(th, first)}>{head}</th>
          {[...(kpiOnly ? [] : ['Sales', 'Target', 'Gap', 'Sales ach']), 'Total KPI', 'PCF', 'Coverage', 'Ach CR'].map((h) => <th key={h} className={th}>{h}</th>)}
          {!kpiOnly && QUADRANTS.map((q) => <th key={q.key} className={th} title={`Reps with ${q.title.toLowerCase()}`}>{q.key.split('').map((c) => (c === 'h' ? 'High' : 'Low')).join('/')}</th>)}
        </tr></thead>
        <tbody>
          {rows.map((r) => {
            const s = salesOf(r.sales)
            const k = kpiOf(r.kpi)
            const c = countQuadrants(r.points)
            return (
              <tr key={r.key} className="border-b last:border-0">
                <td className={cn(td, first, 'font-semibold')}>{r.name}</td>
                {!kpiOnly && [fmtM(s.s), fmtM(s.t), signedM(s.gap)].map((x, i) => <td key={i} className={td}>{r.sales.length ? x : 'n/a'}</td>)}
                {!kpiOnly && <td className={td}><PctBadge v={s.ach} /></td>}<td className={td}><PctBadge v={k.total} /></td>
                {[k.pcf, k.coverage, k.ach_cr].map((v, i) => <td key={i} className={td}>{v === null ? 'n/a' : fmtPct(v)}</td>)}
                {!kpiOnly && QUADRANTS.map((q) => <td key={q.key} className={td}>{c[q.key]}</td>)}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function ProductGaps({ rows }: { rows: ProductGap[] }) {
  const max = Math.max(1, ...rows.map((p) => Math.abs(p.gap)))
  return (
    <Section title="Products: gap to target" hint="EGP million">
      <ul className="space-y-2">
        {rows.map((p) => (
          <li key={p.id} title={`${fmtM(p.s)} of ${fmtM(p.t)}${p.ach === null ? '' : `, ${fmtPct(p.ach, 0)}`}`} className="grid grid-cols-[minmax(0,170px)_1fr_56px] items-center gap-3 text-13 max-sm:grid-cols-[110px_1fr_52px]">
            <span className="break-words">{p.name}</span>
            <span className="relative h-4">
              <span aria-hidden className="absolute -bottom-1 -top-1 left-1/2 w-px bg-muted-foreground" />
              <span aria-hidden className="absolute inset-y-0 rounded-sm" style={{ [p.gap < 0 ? 'right' : 'left']: '50%', width: `${(Math.abs(p.gap) / max) * 50}%`, background: p.gap < 0 ? 'var(--div-neg)' : 'var(--div-pos)' }} />
            </span>
            <span className="tnum text-right font-semibold">{signedM(p.gap).slice(0, -1)}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

export function TerritoryGaps({ rows, reps, lines, period, repMonth }: { rows: TerritoryGap[]; reps: Map<number, string>; lines: Map<number, string>; period: string; repMonth: string }) {
  return (
    <Section title="Territories furthest below target" hint={period}>
      <div className="overflow-x-auto">
        <table className="w-full text-13">
          <thead><tr><th className={cn(th, first)}>Territory</th><th className={cn(th, 'text-left')}>Rep in {repMonth}</th><th className={th}>Gap</th><th className={th}>Sales ach</th></tr></thead>
          <tbody>
            {rows.slice(0, 12).map((t) => (
              <tr key={`${t.line}|${t.name}`} className="border-b last:border-0">
                <td className={cn(td, first)}>{t.name} <span className="text-muted-foreground">{lines.get(t.line)}</span></td>
                <td className={cn(td, 'text-left')}>{t.rep === null ? <span className="text-muted-foreground">Vacant</span> : reps.get(t.rep) ?? 'n/a'}</td>
                <td className={td}>−{fmtInt(Math.round((t.t - t.s) / 1000))}K</td><td className={td}><PctBadge v={t.ach} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

export function FieldTime({ rows, lines }: { rows: KpiRow[]; lines: [number, string][] }) {
  const pct = (v: number | null) => (v === null ? 'n/a' : fmtPct(v))
  const rate = (v: number | null) => (v === null ? 'n/a' : fmtRate(v))
  return (
    <Section title="Field time" hint="Missing = share of working shifts">
      <div className="overflow-x-auto">
        <table className="w-full text-13">
          <thead><tr><th className={cn(th, first)}>Line</th>{['AM missing', 'PM missing', 'AM visits/day', 'PM visits/day'].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody>
            {lines.map(([id, name]) => {
              const r = rows.filter((x) => x.l === id)
              const am = sumOf(r, (x) => x.days_am)
              const pm = sumOf(r, (x) => x.days_pm)
              return (
                <tr key={id} className="border-b last:border-0">
                  <td className={cn(td, first, 'font-semibold')}>{name}</td>
                  <td className={td}>{pct(div(sumOf(r, (x) => x.miss_am), am))}</td><td className={td}>{pct(div(sumOf(r, (x) => x.miss_pm), pm))}</td>
                  <td className={td}>{rate(div(sumOf(r, (x) => x.am), am))}</td><td className={td}>{rate(div(sumOf(r, (x) => x.pm), pm))}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Section>
  )
}
