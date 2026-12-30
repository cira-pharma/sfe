import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarOff, Loader2, Lock, RotateCcw, Save, Sparkles, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/misc'
import { cn } from '../../lib/utils'
import { generatePlan } from '../planner/engine'
import { checkMove, dayLabel, editContext, isNewWeekday, itemsFromResult, itemsFromRows, kpiOf, rowsOf, summaryOf, syncItems, systemKpi, type EditItem } from '../planner/editPlan'
import PlanCalendar from './PlanCalendar'
import { KpiBand, SaveResult } from './PlanKpis'
import PullVisits from './PullVisits'
import { openPlanner, saveRepPlan, setDayOff, type PlannerOpen } from './plannerApi'

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const monthStart = (add: number) => {
  const [y, m] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(new Date()).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + add, 1)).toISOString().slice(0, 10)
}
/** This month while it still has a PM day to plan, then the next one. */
const firstMonth = (months: string[]) => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
  for (let t = Date.parse(`${today}T00:00:00Z`); new Date(t).toISOString().slice(0, 7) === months[0].slice(0, 7); t += 86400000) if (![4, 5].includes(new Date(t).getUTCDay())) return months[0]
  return months[1]
}
const monthName = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

/** Rep Portal > My plan: generate the month, change it on a calendar, save it. */
export default function PlannerTab() {
  const months = useMemo(() => [monthStart(0), monthStart(1)], [])
  const [month, setMonth] = useState(() => firstMonth(months))
  const [data, setData] = useState<PlannerOpen | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [items, setItems] = useState<EditItem[] | null>(null)
  const [past, setPast] = useState<EditItem[][]>([])
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(false)
  const ctx = useMemo(() => (data ? editContext(data.inputs) : null), [data])

  const load = useCallback(async (m: string) => {
    setData(null); setItems(null); setPast([]); setDirty(false); setError(null)
    try {
      const d = await openPlanner(m)
      setData(d)
      if (d.plan) setItems(syncItems(editContext(d.inputs), d.plan.items ?? itemsFromRows(d.inputs, d.plan.rows)))
    } catch (e) { setError(errText(e)) }
  }, [])
  useEffect(() => { void load(month) }, [load, month])
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const locked = data?.plan?.status === 'approved'
  const leave = () => !dirty || window.confirm('Your changes are not saved. Leave them?')
  const apply = (next: EditItem[]) => { if (items) setPast((p) => [...p.slice(-49), items]); setItems(next); setDirty(true) }
  const undo = () => { if (past.length) { setItems(past[past.length - 1]); setPast(past.slice(0, -1)); setDirty(true) } }

  const generate = () => {
    if (!data || (items && !window.confirm('Make a new plan? Your changes on this one will be lost.'))) return
    setBusy(true)
    // let the button show that it is working: the planner needs a few seconds on a phone
    setTimeout(() => {
      try { setItems(itemsFromResult(data.inputs, generatePlan(data.inputs), data.closedDoctors)); setPast([]); setDirty(true) } catch (e) { toast.error(errText(e)) } finally { setBusy(false) }
    }, 50)
  }
  const move = (id: string, day: string | null) => {
    const it = items?.find((i) => i.id === id)
    if (!ctx || !items || !it || it.day === day) return
    const name = ctx.profiles.get(it.doctor_id)?.doc.name ?? 'Doctor'
    if (day !== null) {
      const c = checkMove(ctx, items, it, day)
      if (c.level === 'no') { toast.error(`${name} was not moved. ${c.text}.`); return }
      toast(`${name} is now on ${dayLabel(day)}.`, { description: c.level === 'ask' ? `${c.text}. The system will note it.` : undefined })
    } else toast(`${name} is off the plan.`, { description: 'You can bring this visit back from the list.' })
    apply(items.map((i) => (i.id === id ? { ...i, day, why: null } : i)))
  }
  const save = async (list: EditItem[]): Promise<boolean> => {
    if (!ctx) return false
    setBusy(true)
    try {
      await saveRepPlan(month, list.map((i) => ({ ...i, new_weekday: isNewWeekday(ctx, i) })), systemKpi(ctx, list), summaryOf(ctx, list), rowsOf(ctx, list))
      setDirty(false)
      return true
    } catch (e) {
      // visits were uploaded while the plan was open: lock them, keep his other changes, and let him save again
      if (errText(e).startsWith('New visits are on the system')) {
        const d = await openPlanner(month).catch(() => null)
        if (d) {
          setData(d); setPast([]); setItems(syncItems(editContext(d.inputs), list))
          toast.error('The plan was not saved yet. New visits came in and are now locked. Check the days left, then save again.')
          return false
        }
      }
      toast.error(`The plan was not saved. ${errText(e)}`)
      return false
    } finally { setBusy(false) }
  }
  const toggleDay = async (day: string, off: boolean) => {
    setBusy(true)
    try {
      await setDayOff(day, off)
      const d = await openPlanner(month)
      setData(d)
      if (items) { apply(syncItems(editContext(d.inputs), items)) }
    } catch (e) { toast.error(errText(e)) } finally { setBusy(false) }
  }

  /** After a pull: the new visits are locked in the plan and the changes he did not save yet stay. */
  const pulled = async () => {
    const d = await openPlanner(month)
    setData(d); setPast([])
    setItems((cur) => (cur ? syncItems(editContext(d.inputs), cur) : cur))
    if (items) setDirty(true)
  }

  const head = (
    <>
    <div className="flex flex-wrap items-center gap-2">
      <h1 className="mr-auto text-2xl font-bold tracking-tight">{monthName(month)} plan</h1>
      <select aria-label="Month" className="h-11 rounded-control border bg-card px-3 text-sm" value={month} disabled={busy} onChange={(e) => { if (leave()) setMonth(e.target.value) }}>
        {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
      </select>
      {items && !locked && (
        <>
          <Button className="h-11" disabled={busy || past.length === 0} onClick={undo}><Undo2 className="h-4 w-4" aria-hidden /> Undo</Button>
          <Button className="h-11" disabled={busy} onClick={generate}><RotateCcw className="h-4 w-4" aria-hidden /> New plan</Button>
          <Button className="h-11 px-6" variant="primary" disabled={busy} onClick={() => { void save(items).then((ok) => { if (ok) setResult(true) }) }}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />} Save plan
          </Button>
        </>
      )}
      {locked && <span className="inline-flex h-11 items-center gap-1.5 rounded-control bg-success-soft px-3 text-sm font-medium text-success"><Lock className="h-4 w-4" aria-hidden /> Approved</span>}
    </div>
    <PullVisits busy={busy} onBusy={setBusy} onDone={pulled} />
    </>
  )
  if (error) return <>{head}<Card className="space-y-3 p-6"><p role="alert">The plan could not be opened. {error}</p><Button onClick={() => void load(month)}>Try again</Button></Card></>
  if (!data || !ctx) return <>{head}<Loader2 className="mx-auto h-6 w-6 animate-spin" aria-label="Loading your plan" /></>
  if (data.inputs.doctors.length === 0) return <>{head}<Card className="p-6">You have no clinics list for this month yet. Contact SFE Team.</Card></>

  // the last day whose real visits are on the system
  const lastDone = ctx.from ? new Date(Date.parse(`${ctx.from}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) : null
  const daysOff = <DaysOff month={month} open={ctx.left} mine={data.daysOff.filter((d) => !ctx.from || d >= ctx.from)} busy={busy} locked={locked} onToggle={(d, off) => void toggleDay(d, off)} />
  if (!items) {
    return (
      <>
        {head}
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col items-start gap-5 p-6">
            <p className="max-w-prose text-base leading-relaxed">{lastDone ? `Your ${data.inputs.done.length} visits up to ${dayLabel(lastDone)} are done and stay as they are. The system plans the ${ctx.left.length} days left with the visits you are most likely to make, then you change them until they fit you.` : 'The system builds your month from your own visits. Then you move, remove or add doctors until it fits you.'}</p>
            <Button variant="primary" className="h-12 px-8 text-base" disabled={busy || ctx.left.length === 0} onClick={generate}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Sparkles className="h-5 w-5" aria-hidden />} {lastDone ? `Plan the rest of ${monthName(month).split(' ')[0]}` : 'Generate my plan'}
            </Button>
          </Card>
          <Card className="p-6">
            <h2 className="mb-2 text-base font-semibold">Your month</h2>
            <dl>
              {[['Doctors on your list', data.inputs.doctors.length], ...(lastDone ? [['Visits done', data.inputs.done.length], ['PM days left', ctx.left.length]] : [['Open PM days', ctx.open.length]]), ['Daily target', `${ctx.target} visits`]].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-t py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-semibold">{v}</dd></div>
              ))}
            </dl>
            <div className="border-t pt-3">{daysOff}</div>
          </Card>
        </div>
      </>
    )
  }
  const system = systemKpi(ctx, items)
  const now = kpiOf(ctx, items)
  return (
    <>
      {head}
      {lastDone && !locked && <p className="flex items-center gap-2 text-sm"><Lock className="h-4 w-4 shrink-0 text-success" aria-hidden /><span>Visits up to <strong>{dayLabel(lastDone)}</strong> are done and locked. You can change the <strong>{ctx.left.length} days</strong> after it.</span></p>}
      <KpiBand ctx={ctx} now={now} system={system} />
      <PlanCalendar key={month} ctx={ctx} month={month} items={items} locked={locked} onMove={move} />
      {!locked && <Card className="p-4">{daysOff}</Card>}
      {result && (
        <SaveResult ctx={ctx} items={items} now={now} system={system} busy={busy}
          onReasons={(next) => { setItems(next); void save(next).then((ok) => { if (ok) setResult(false) }) }} onClose={() => setResult(false)} />
      )}
    </>
  )
}

function DaysOff({ month, open, mine, busy, locked, onToggle }: { month: string; open: string[]; mine: string[]; busy: boolean; locked: boolean; onToggle: (day: string, off: boolean) => void }) {
  const [day, setDay] = useState('')
  return (
    <div>
      <label htmlFor="day-off" className="flex items-center gap-1.5 font-semibold"><CalendarOff className="h-4 w-4" aria-hidden /> Any day you can't work?</label>
      <p className="mt-0.5 text-sm text-muted-foreground">Holidays and approved leaves are already closed.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select id="day-off" className="h-11 min-w-40 rounded-control border bg-card px-3 text-sm" value={open.includes(day) ? day : ''} disabled={busy || locked} onChange={(e) => setDay(e.target.value)}>
          <option value="">Choose a day</option>
          {open.filter((d) => d >= month).map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
        </select>
        <Button className="h-11" disabled={busy || locked || !open.includes(day)} onClick={() => onToggle(day, true)}>Close this day</Button>
        {mine.map((d) => (
          <button key={d} type="button" disabled={busy || locked} onClick={() => onToggle(d, false)} className={cn('h-11 rounded-control bg-muted px-3 text-sm font-medium', !locked && 'hover:bg-accent')}>{dayLabel(d)} closed · Open again</button>
        ))}
      </div>
    </div>
  )
}
