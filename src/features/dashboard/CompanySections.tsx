import type { ReactNode } from 'react'
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type LabelProps } from 'recharts'
import { ChartTip, axisProps } from '../../components/app/charts'
import { Badge, Card } from '../../components/ui/misc'
import { kpiTone } from '../../lib/kpi'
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

/** Tiny trend line of a card; months without a value leave a gap. */
export function Spark({ values, label }: { values: (number | null)[]; label: string }) {
  if (values.filter((v) => v !== null).length < 3) return null
  return (
    <div role="img" aria-label={`${label} by month`} className="mt-auto h-10 pt-2">
      <ResponsiveContainer>
        <LineChart data={values.map((v) => ({ v }))} margin={{ top: 3, right: 2, left: 2, bottom: 3 }}>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          <Line dataKey="v" stroke="hsl(var(--sec, var(--sec-default)))" strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

export function StatCard({ label, value, hint, spark }: { label: string; value: string; hint: ReactNode; spark?: (number | null)[] }) {
  return (
    <Card className="card-lift flex min-w-0 flex-col p-4">
      <h3 className="text-13 font-semibold text-muted-foreground">{label}</h3>
      <div className="tnum font-display text-kpi font-extrabold tracking-tight">{value}</div>
      <p className="text-xs text-muted-foreground">{hint}</p>
      {spark && <Spark values={spark} label={label} />}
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

const KPI_LINES = [{ key: 'total', name: 'Total KPI', color: 'var(--chart-1)' }, { key: 'coverage', name: 'Coverage', color: 'var(--chart-2)' }, { key: 'pcf', name: 'PCF', color: 'var(--chart-3)' }] as const

export function KpiByMonth({ rows, last }: { rows: KpiRow[]; last: number }) {
  const data = MONTHS.slice(0, last).map((m, i) => ({ m, ...kpiOf(rows.filter((r) => r.m === i + 1)) }))
  const vals = data.flatMap((d) => [d.total, d.coverage, d.pcf]).filter((v): v is number => v !== null)
  const min = vals.length ? Math.max(0, Math.floor((Math.min(...vals) - 0.02) * 10) / 10) : 0
  const ticks = Array.from({ length: Math.round((1 - min) * 10) + 1 }, (_, i) => Math.round((min + i / 10) * 10) / 10)
  const lastKpi = lastKpiMonth(rows)
  const next = lastKpi > last ? lastKpi : 0
  const now = next > 0 ? kpiOf(rows.filter((r) => r.m === next)) : null
  const pct = (v: number | null) => (v === null ? 'n/a' : fmtPct(v))
  return (
    <Section title="KPI by month">
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-muted-foreground">{KPI_LINES.map((l) => <Key key={l.key} color={l.color} name={l.name} line />)}</div>
      <div role="img" aria-label="Total KPI, Coverage and PCF by month" className="h-64">
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 10, left: -8, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="m" {...axisProps} />
            <YAxis {...axisProps} domain={[min, 1]} ticks={ticks} tickFormatter={(v: number) => `${Math.round(v * 100)}%`} />
            <Tooltip content={<ChartTip fmt={(v) => fmtPct(v)} />} cursor={{ stroke: 'hsl(var(--border))' }} />
            {KPI_LINES.map((l) => <Line key={l.key} dataKey={l.key} name={l.name} stroke={l.color} strokeWidth={l.key === 'total' ? 3 : 2} dot={{ r: 3, strokeWidth: 0, fill: l.color }} activeDot={{ r: 5 }} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-13 text-muted-foreground">Axis starts at {Math.round(min * 100)}%.{now && ` ${MONTHS[next - 1]} so far (no sales file yet): Total KPI ${pct(now.total)}, Coverage ${pct(now.coverage)}, PCF ${pct(now.pcf)}.`}</p>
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
