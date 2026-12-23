import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTip, axisProps } from '../../components/app/charts'
import { ErrorState } from '../../components/app/states'
import { Card, Skeleton } from '../../components/ui/misc'
import { Dialog, DialogClose, DialogContent } from '../../components/ui/overlay'
import { Button } from '../../components/ui/button'
import { toneText, type Tone } from '../../lib/kpi'
import { cn } from '../../lib/utils'
import type { AsyncState } from '../dashboard/useAsync'

export type Sec = 'visits' | 'sales' | 'coaching' | 'default'

export function IconChip({ icon: Icon, className }: { icon: LucideIcon; className?: string }) {
  return (
    <span aria-hidden className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sec/10 text-sec ring-1 ring-inset ring-sec/20', className)}>
      <Icon className="h-5 w-5" />
    </span>
  )
}

const DetailsButton = ({ label, onClick, text = 'Details' }: { label: string; onClick: () => void; text?: string }) => (
  <button type="button" onClick={onClick} aria-label={`${label}: ${text.toLowerCase()}`} className="shrink-0 rounded-control px-2.5 py-1.5 text-13 font-semibold text-sec transition-colors hover:bg-sec/10">{text}</button>
)

/** Card of the 360° overview: icon, title, optional details button, then the content. The colour follows its section. */
export function InfoCard({ sec = 'default', icon, title, sub, onDetails, detailsText, className, children }: {
  sec?: Sec; icon: LucideIcon; title: string; sub?: string; onDetails?: () => void; detailsText?: string; className?: string; children: ReactNode
}) {
  return (
    <Card className={cn('card-lift relative flex min-w-0 flex-col gap-4 overflow-hidden p-5', `sec-${sec}`, className)}>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-sec/[.07] to-transparent" />
      <div className="relative flex items-start gap-3">
        <IconChip icon={icon} />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[15px] font-bold leading-5">{title}</h3>
          {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
        </div>
        {onDetails && <DetailsButton label={title} onClick={onDetails} text={detailsText} />}
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col gap-4">{children}</div>
    </Card>
  )
}

// text-kpi stays out of cn(): tailwind-merge takes it for a colour and drops it next to a tone class.
/** Big-number tile of the year-to-date row. */
export function YtdTile({ sec = 'default', icon, label, value, tone = 'neutral', lines, onDetails, detailsText, loading, error }: {
  sec?: Sec; icon: LucideIcon; label: string; value: string; tone?: Tone; lines: ReactNode[]; onDetails?: () => void; detailsText?: string; loading?: boolean; error?: string | null
}) {
  return (
    <Card className={cn('card-lift relative flex min-w-0 flex-col overflow-hidden p-4', `sec-${sec}`)}>
      <div aria-hidden className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full bg-sec/[.07]" />
      <div className="relative flex items-center justify-between gap-2">
        <IconChip icon={icon} className="h-9 w-9" />
        {onDetails && !loading && !error && <DetailsButton label={label} onClick={onDetails} text={detailsText} />}
      </div>
      <h3 className="relative mt-3 text-13 font-semibold text-muted-foreground">{label}</h3>
      {error ? <p className="mt-1 text-13 text-danger">{error}</p> : loading ? <Skeleton className="mt-2 h-9 w-24" /> : (
        <>
          <div className={`tnum font-display text-kpi font-extrabold tracking-tight ${toneText[tone]}`}>{value}</div>
          <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">{lines.map((l, i) => <div key={i}>{l}</div>)}</div>
        </>
      )}
    </Card>
  )
}

/** Loading / error / empty states inside a card. */
export function Body<T>({ state, empty, children }: { state: AsyncState<T>; empty?: (d: T) => string | null; children: (d: T) => ReactNode }) {
  if (state.error) return <ErrorState message={state.error} onRetry={state.reload} className="py-4" />
  if (state.loading || state.data === null) return <div aria-busy="true" className="space-y-2"><Skeleton className="h-8 w-28" /><Skeleton className="h-20" /></div>
  const e = empty?.(state.data) ?? null
  return e !== null ? <p className="py-6 text-center text-13 text-muted-foreground">{e}</p> : <>{children(state.data)}</>
}

export function Big({ value, unit, tone = 'neutral' }: { value: string; unit: string; tone?: Tone }) {
  return <div className="flex flex-wrap items-baseline gap-x-2"><span className={`tnum font-display text-kpi font-extrabold tracking-tight ${toneText[tone]}`}>{value}</span><span className="text-13 text-muted-foreground">{unit}</span></div>
}

export function Rows({ items }: { items: { k: ReactNode; v: ReactNode; tone?: Tone }[] }) {
  return (
    <dl className="space-y-2 text-13">
      {items.map((r, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4"><dt className="min-w-0 text-muted-foreground">{r.k}</dt><dd className={cn('tnum shrink-0 text-right font-semibold', toneText[r.tone ?? 'neutral'])}>{r.v}</dd></div>
      ))}
    </dl>
  )
}

/** Bar with an optional target / company marker. `value` and `mark` are shares of the track (0-1). */
export function MarkBar({ label, text, value, mark, title }: { label: string; text: string; value: number; mark?: number | null; title: string }) {
  const w = (v: number) => `${Math.max(0, Math.min(1, v)) * 100}%`
  return (
    <div title={title}>
      <div className="mb-1.5 flex justify-between gap-3 text-13"><span className="min-w-0 truncate">{label}</span><span className="tnum shrink-0 font-semibold">{text}</span></div>
      <div className="relative h-2 rounded-full bg-muted">
        <div className="h-full rounded-full bg-sec" style={{ width: w(value) }} />
        {mark != null && <span aria-hidden className="absolute -top-[3px] h-3.5 w-0.5 rounded bg-foreground" style={{ left: w(mark) }} />}
      </div>
    </div>
  )
}

export interface LineSpec { key: string; name: string; color: string; dash?: boolean }
/** Line chart shared by the 360° cards. Nulls leave a gap; a dashed line is a target or the company. */
export function Lines({ data, series, label, height = 240, fmt, domain, ticks, reference, legend = true, axis = true }: {
  data: Record<string, string | number | null>[]; series: LineSpec[]; label: string; height?: number; fmt: (v: number) => string
  domain?: [number, number]; ticks?: number[]; reference?: number | null; legend?: boolean; axis?: boolean
}) {
  return (
    <div>
      {legend && series.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {series.map((s) => <span key={s.key} className="inline-flex items-center gap-1.5"><svg aria-hidden width="20" height="6"><line x1="0" x2="20" y1="3" y2="3" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dash ? '5 3' : undefined} /></svg>{s.name}</span>)}
        </div>
      )}
      <div role="img" aria-label={label} style={{ height }}>
        <ResponsiveContainer>
          <LineChart data={data} margin={{ top: 8, right: 10, left: axis ? -8 : 6, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="m" {...axisProps} fontSize={11} interval="preserveStartEnd" />
            <YAxis {...axisProps} fontSize={11} tickFormatter={fmt} domain={domain} ticks={ticks} hide={!axis} />
            <Tooltip content={<ChartTip fmt={fmt} />} cursor={{ stroke: 'hsl(var(--border))' }} />
            {reference != null && <ReferenceLine y={reference} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />}
            {series.map((s) => <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={s.dash ? 2 : 2.5} strokeDasharray={s.dash ? '5 4' : undefined} dot={s.dash ? false : { r: 3, strokeWidth: 0, fill: s.color }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

/** Ring gauge (0-100%), the value in the middle. */
export function Ring({ value, text, caption }: { value: number | null; text: string; caption: string }) {
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <div className="relative h-36 w-36 shrink-0" role="img" aria-label={`${caption} ${text}`}>
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="64" cy="64" r={r} fill="none" strokeWidth="11" className="stroke-muted" />
        {value !== null && value > 0 && <circle cx="64" cy="64" r={r} fill="none" strokeWidth="11" strokeLinecap="round" stroke="hsl(var(--primary))" strokeDasharray={`${Math.min(1, value) * c} ${c}`} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="tnum font-display text-[26px] font-extrabold leading-8 tracking-tight">{text}</span><span className="text-xs text-muted-foreground">{caption}</span></div>
    </div>
  )
}

export interface SheetData { title: string; text?: string; rows: { a: string; b: string }[] }
/** Side panel with the details of a card. */
export function DetailSheet({ data, onClose }: { data: SheetData | null; onClose: () => void }) {
  return (
    <Dialog open={data !== null} onOpenChange={(o) => !o && onClose()}>
      {data && (
        <DialogContent title={data.title} side="right" className="w-[440px]">
          <div className="h-full overflow-y-auto p-6">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-lg font-bold">{data.title}</h2>
              <DialogClose asChild><Button size="sm">Close</Button></DialogClose>
            </div>
            {data.text && <p className="mt-1 text-13 text-muted-foreground">{data.text}</p>}
            {data.rows.length === 0 ? <p className="py-8 text-center text-13 text-muted-foreground">Nothing to show for this period.</p> : (
              <dl className="mt-4 divide-y text-13">{data.rows.map((r, i) => <div key={i} className="flex justify-between gap-4 py-2.5"><dt className="min-w-0">{r.a}</dt><dd className="tnum shrink-0 text-right font-semibold">{r.b}</dd></div>)}</dl>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
