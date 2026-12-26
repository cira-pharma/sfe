import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/misc'
import { cn } from '../../lib/utils'
import { dowName, RULES, type PlanKpi } from '../planner/engine'
import { dayLabel, doneKpi, isNewWeekday, isoDow, MOVE_REASONS, REMOVE_REASONS, type EditContext, type EditItem } from '../planner/editPlan'
import { Modal } from './ui'

const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const points = (x: number) => Math.round(x * 1000)
const diff = (x: number) => (points(x) === 0 ? 'Same' : `${x > 0 ? '+' : ''}${(points(x) / 10).toFixed(1)}%`)
const diffTone = (x: number) => (points(x) > 0 ? 'text-success' : points(x) < 0 ? 'text-danger' : 'text-muted-foreground')
const level = (v: number, goal: number) => (v >= goal ? 'ok' : v >= goal - 0.05 ? 'near' : 'low')
const BAR = { ok: 'bg-primary', near: 'bg-warning', low: 'bg-danger' }
const TEXT = { ok: 'text-primary', near: 'text-warning', low: 'text-danger' }

/** Visits a day: the achieved call rate on the PM target. */
const perDay = (ctx: EditContext, k: PlanKpi) => (k.achCr * ctx.target).toFixed(1)

export function KpiBand({ ctx, now, system }: { ctx: EditContext; now: PlanKpi; system: PlanKpi }) {
  const change = now.kpi - system.kpi
  const done = doneKpi(ctx)
  const bars: { label: string; v: number; was: number | null; goal: number; text: string; wasText: string | null; hint: string }[] = [
    { label: 'Call Rate', v: now.achCr, was: null, goal: 1, text: perDay(ctx, now), wasText: done && perDay(ctx, done), hint: `Target ${ctx.target} a day` },
    { label: 'Coverage', v: now.covEnd, was: done?.covEnd ?? null, goal: RULES.goal, text: pct(now.covEnd), wasText: done && pct(done.covEnd), hint: 'Goal 90%' },
    { label: 'PCF', v: now.pcf, was: done?.pcf ?? null, goal: RULES.goal, text: pct(now.pcf), wasText: done && pct(done.pcf), hint: 'Goal 90%' },
  ]
  return (
    <Card className="flex flex-wrap items-center gap-x-8 gap-y-4 p-4" aria-label="Expected KPIs">
      <div className="min-w-44" aria-live="polite">
        <div className="text-sm text-muted-foreground">Expected KPI, month end</div>
        <div className={cn('tnum font-display text-4xl font-bold', TEXT[level(now.kpi, RULES.goal)])}>{pct(now.kpi)}</div>
        <div className="text-sm font-semibold">{done && <span className="text-foreground">Now {pct(done.kpi)}</span>}{done && points(change) !== 0 && <span className="text-muted-foreground"> · </span>}{(!done || points(change) !== 0) && <span className={diffTone(change)}>{points(change) === 0 ? 'Goal 90%' : `${diff(change)} from your changes`}</span>}</div>
      </div>
      <div className="grid min-w-0 flex-1 basis-64 grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3">
        {bars.map((b) => (
          <div key={b.label}>
            <div className="flex items-baseline justify-between gap-2"><span className="text-sm text-muted-foreground">{b.label}</span><span className="tnum text-lg font-semibold">{b.text}</span></div>
            <div className="relative mx-1 my-1.5 h-2 -skew-x-[32deg] bg-muted">
              <div className={cn('absolute inset-y-0 left-0 transition-[width] duration-300', BAR[level(b.v, b.goal)], b.was !== null && 'opacity-40')} style={{ width: `${Math.min(100, b.v * 100)}%` }} />
              {b.was !== null && <div className={cn('absolute inset-y-0 left-0', BAR[level(b.v, b.goal)])} style={{ width: `${Math.min(100, b.was * 100)}%` }} />}
              <div className="absolute -inset-y-1 w-0.5 bg-foreground" style={{ left: `${b.goal >= 1 ? 99 : b.goal * 100}%` }} />
            </div>
            <div className="flex justify-between gap-2 text-xs text-muted-foreground"><span className="tnum">{b.wasText ? `Now ${b.wasText}` : ''}</span><span>{b.hint}</span></div>
          </div>
        ))}
      </div>
    </Card>
  )
}

/** After Save: the system plan against the rep's plan, and an optional reason for each change. */
export function SaveResult({ ctx, items, now, system, busy, onReasons, onClose }: {
  ctx: EditContext; items: EditItem[]; now: PlanKpi; system: PlanKpi; busy: boolean; onReasons: (items: EditItem[]) => void; onClose: () => void
}) {
  const [why, setWhy] = useState<Record<string, string>>({})
  const edits = items.filter((i) => i.day !== i.orig)
  const low = ([['Coverage', now.covEnd], ['PCF', now.pcf]] as const).filter(([, v]) => v < RULES.goal).map(([k]) => k)
  const table: [string, string, string, number, string][] = [
    ['KPI', pct(system.kpi), pct(now.kpi), now.kpi - system.kpi, diff(now.kpi - system.kpi)],
    ['Call Rate', perDay(ctx, system), perDay(ctx, now), now.achCr - system.achCr, diff(now.achCr - system.achCr)],
    ['Coverage', pct(system.covEnd), pct(now.covEnd), now.covEnd - system.covEnd, diff(now.covEnd - system.covEnd)],
    ['PCF', pct(system.pcf), pct(now.pcf), now.pcf - system.pcf, diff(now.pcf - system.pcf)],
  ]
  const learn = (i: EditItem) => {
    if (!i.day) return 'The system will remember that you removed this visit.'
    if (isNewWeekday(ctx, i)) return `May also work on ${dowName(isoDow(i.day))}. Confirmed after a visit on that weekday.`
    return i.orig ? `This day was already possible. You preferred ${dayLabel(i.day)}.` : 'This weekday fits the past visits.'
  }
  return (
    <Modal title="Plan saved" onClose={onClose}>
      <p className="text-base leading-relaxed">
        If you follow this plan, your expected KPI at month end is <strong>{pct(now.kpi)}</strong>. {low.length > 0 ? `Still under 90%: ${low.join(', ')}. Give a day to more doctors from the list to raise it.` : 'Coverage and PCF are both at 90% or more.'}
      </p>
      <table className="tnum mt-4 w-full text-sm">
        <thead className="text-muted-foreground"><tr><th className="py-1.5 text-left font-medium">KPI</th><th className="px-2 text-right font-medium">System plan</th><th className="px-2 text-right font-medium">Your plan</th><th className="text-right font-medium">Change</th></tr></thead>
        <tbody>
          {table.map(([k, a, b, change, text], n) => (
            <tr key={k} className="border-t"><th scope="row" className={cn('py-2 text-left', n === 0 ? 'font-semibold' : 'font-normal')}>{k}</th><td className="px-2 text-right">{a}</td><td className="px-2 text-right font-semibold">{b}</td><td className={cn('text-right font-semibold', diffTone(change))}>{text}</td></tr>
          ))}
        </tbody>
      </table>
      <h3 className="mt-5 text-base font-semibold">What the system learns from you</h3>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">{edits.length > 0 ? 'It keeps each change, then checks it against the visits you really make.' : 'You kept the system plan as it is, and that is useful to know too.'}</p>
      <ul className="space-y-2">
        {edits.map((i) => (
          <li key={i.id} className="rounded-control bg-muted p-3">
            <div className="font-semibold" dir="auto">{ctx.profiles.get(i.doctor_id)?.doc.name}</div>
            <div className="text-sm">{i.day ? (i.orig ? `${dayLabel(i.orig)} to ${dayLabel(i.day)}` : `Added on ${dayLabel(i.day)}`) : `Removed from ${dayLabel(i.orig ?? '')}`}</div>
            <div className="text-sm text-muted-foreground">{learn(i)}</div>
            <select aria-label={`Reason for ${ctx.profiles.get(i.doctor_id)?.doc.name ?? 'this change'}`} className="mt-2 h-11 w-full rounded-control border bg-card px-3 text-sm" value={why[i.id] ?? i.why ?? ''} onChange={(e) => setWhy({ ...why, [i.id]: e.target.value })}>
              <option value="">Why? (optional)</option>
              {(i.day ? MOVE_REASONS : REMOVE_REASONS).map((r) => <option key={r}>{r}</option>)}
            </select>
          </li>
        ))}
      </ul>
      <Button variant="primary" className="mt-4 h-12 w-full text-base" disabled={busy}
        onClick={() => { if (Object.keys(why).length > 0) onReasons(items.map((i) => (i.id in why ? { ...i, why: why[i.id] || null } : i))); else onClose() }}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {Object.keys(why).length > 0 ? 'Save reasons' : 'Back to my plan'}
      </Button>
    </Modal>
  )
}
