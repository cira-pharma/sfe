import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Check, GripVertical, Lock, X } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { cn } from '../../lib/utils'
import { checkMove, dayLabel, dayView, dowList, gainOf, isoDow, type EditContext, type EditItem, type MoveLevel } from '../planner/editPlan'
import { dowName } from '../planner/engine'
import { Modal } from './ui'

const TRAY = 'tray'
const WEEK = [6, 7, 1, 2, 3] // Saturday to Wednesday: the evenings with PM visits
const SHOWN = 4
const TONE: Record<MoveLevel, string> = {
  ok: 'border-success bg-success-soft text-success', ask: 'border-warning bg-warning-soft text-warning', no: 'border-border bg-muted text-muted-foreground',
}

/** The month as rows of Saturday..Wednesday; null = outside the month. */
function weeksOf(month: string): (string | null)[][] {
  const first = Date.parse(`${month}T00:00:00Z`)
  const start = first - ((isoDow(month) + 1) % 7) * 86400000
  const out: (string | null)[][] = []
  for (let w = 0; w < 6; w++) {
    const row = WEEK.map((_, i) => new Date(start + (w * 7 + i) * 86400000).toISOString().slice(0, 10)).map((d) => (d.slice(0, 7) === month.slice(0, 7) ? d : null))
    if (row.some(Boolean)) out.push(row)
  }
  return out
}
function useNarrow() {
  const q = '(max-width: 899px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const h = () => setNarrow(m.matches)
    m.addEventListener('change', h)
    return () => m.removeEventListener('change', h)
  }, [])
  return narrow
}

interface Props { ctx: EditContext; month: string; items: EditItem[]; locked: boolean; onMove: (id: string, day: string | null) => void }

export default function PlanCalendar({ ctx, month, items, locked, onMove }: Props) {
  const narrow = useNarrow()
  const weeks = useMemo(() => weeksOf(month), [month])
  const [view, setView] = useState<'month' | 'week'>('month')
  const [week, setWeek] = useState(() => Math.max(0, weeks.findIndex((w) => w.some((d) => d !== null && d === ctx.left[0]))))
  const [open, setOpen] = useState<Set<number>>(new Set())
  const [day, setDay] = useState(ctx.left[0] ?? ctx.open[0] ?? month)
  const [tab, setTab] = useState<'day' | 'tray'>('day')
  const [sheet, setSheet] = useState<string | null>(null)
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const stop = useRef<(() => void) | null>(null)
  const dragged = useRef(false)
  const move = useRef(onMove)
  move.current = onMove
  useEffect(() => () => stop.current?.(), [])

  /** Mouse, pen and touch drag. A press without a movement stays a click and opens the day picker. */
  const startDrag = useCallback((e: ReactPointerEvent<HTMLElement>, id: string) => {
    if (e.button > 0) return
    stop.current?.()
    if (e.pointerType === 'mouse') e.preventDefault() // no text selection while dragging
    const pointer = e.pointerId, x0 = e.clientX, y0 = e.clientY
    let x = x0, y = y0, on = false, raf = 0
    let last: string | null = null
    dragged.current = false
    const target = () => document.elementFromPoint(x, y)?.closest('[data-day]')?.getAttribute('data-day') ?? null
    const hover = () => { const t = target(); if (t !== last) { last = t; setOver(t) } }
    const place = () => { if (ghost.current) ghost.current.style.transform = `translate(${Math.max(4, Math.min(x + 10, window.innerWidth - 260))}px, ${y + 14}px)` }
    const tick = () => { // scroll the page when the doctor is held near its top or bottom
      const dy = y < 60 ? -12 : y > window.innerHeight - 60 ? 12 : 0
      if (dy) { window.scrollBy({ top: dy, behavior: 'instant' }); hover() }
      raf = requestAnimationFrame(tick)
    }
    const onMovePtr = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return
      x = ev.clientX; y = ev.clientY
      if (!on) {
        if (Math.hypot(x - x0, y - y0) < 6) return
        on = true; dragged.current = true; setDrag(id); raf = requestAnimationFrame(tick)
      }
      place(); hover()
    }
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pointer) return
      finish()
      if (!on) return
      const t = ev.type === 'pointerup' ? target() : null
      setDrag(null); setOver(null)
      if (t) move.current(id, t === TRAY ? null : t)
      setTimeout(() => { dragged.current = false }, 0) // the click that follows a drop is not a click
    }
    const cancel = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { finish(); setDrag(null); setOver(null) } }
    const finish = () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMovePtr); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); window.removeEventListener('keydown', cancel)
      if (stop.current === finish) stop.current = null
    }
    stop.current = finish
    window.addEventListener('pointermove', onMovePtr); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end); window.addEventListener('keydown', cancel)
  }, [])
  // the first position is set once the ghost is on the page
  const press = (id: string, touch: boolean) => ({
    onPointerDown: locked ? undefined : (e: ReactPointerEvent<HTMLElement>) => { if (touch || e.pointerType === 'mouse') startDrag(e, id) },
    onClick: () => { if (!dragged.current && !locked) setSheet(id) },
  })

  const nameOf = (i: EditItem) => ctx.profiles.get(i.doctor_id)?.doc.name ?? `Doctor #${i.doctor_id}`
  const isRepeat = (i: EditItem) => items.some((x) => x.id !== i.id && x.doctor_id === i.doctor_id && x.day !== null && (i.day === null || x.day < i.day))
  const held = drag ? items.find((i) => i.id === drag) ?? null : null
  const heldChecks = useMemo(() => {
    const h = drag ? items.find((i) => i.id === drag) : null
    return h ? new Map(weeks.flat().filter((d): d is string => d !== null).map((d) => [d, checkMove(ctx, items, h, d)])) : null
  }, [ctx, items, drag, weeks])
  const tray = items.filter((i) => !i.day).sort((a, b) => Number(b.orig !== null) - Number(a.orig !== null) || Number(b.guess !== null) - Number(a.guess !== null))
  const closedText = (d: string) => {
    if (ctx.open.includes(d)) return null
    const why = ctx.closed.get(d) ?? 'Holiday'
    return why === 'other' ? 'Day off' : why
  }
  /** A day that is over: its real visits are on the system, so nothing on it can change. */
  const isDone = (d: string) => ctx.from !== null && d < ctx.from
  const doneOn = (d: string) => items.filter((i) => i.done && i.day === d).length + (ctx.doneOther.get(d) ?? 0)
  const info = (d: string) => {
    const closed = closedText(d)
    const v = dayView(ctx, items, d)
    const extra = ctx.doneOther.get(d) ?? 0
    if (isDone(d) && doneOn(d) > 0) return [v.bricks.join(' + '), extra > 0 ? `${extra} not on your list` : ''].filter(Boolean).join(' · ')
    if (closed) return closed.charAt(0).toUpperCase() + closed.slice(1)
    if (isDone(d)) return 'No visits on the system'
    return v.items.length === 0 ? (locked ? 'No visits' : 'Open day. Drop doctors here.') : `${v.bricks.join(' + ')}${v.start ? `, from ${v.start}` : ''}`
  }

  const dot = (i: EditItem) => <span aria-hidden className={cn('h-2 w-2 shrink-0 rounded-full border-2 border-primary', !isRepeat(i) && 'bg-primary')} />
  const chip = (i: EditItem) => i.done ? (
    <div key={i.id} title={`${nameOf(i)}: done`} className="flex min-h-7 w-full min-w-0 items-center gap-1.5 rounded-md bg-success-soft px-2 text-13 text-success">
      <Check className="h-3.5 w-3.5 shrink-0" aria-label="Done" /><span dir="auto" className="truncate">{nameOf(i)}</span>
    </div>
  ) : (
    <button key={i.id} type="button" title={nameOf(i)} {...press(i.id, false)}
      className={cn('flex min-h-7 w-full min-w-0 items-center gap-1.5 rounded-md border px-2 text-left text-13 hover:border-primary', !locked && 'cursor-grab', i.day !== i.orig ? 'border-primary bg-accent' : 'bg-background', drag === i.id && 'opacity-40')}>
      {dot(i)}<span dir="auto" className="truncate">{nameOf(i)}</span>
    </button>
  )
  const card = (i: EditItem) => {
    const d = ctx.profiles.get(i.doctor_id)?.doc
    if (i.done) return (
      <div key={i.id} className="flex items-center gap-3 rounded-control bg-success-soft px-3 py-2">
        <Check className="h-5 w-5 shrink-0 text-success" aria-label="Done" />
        <div className="min-w-0"><div dir="auto" className="break-words font-semibold">{nameOf(i)}</div><div className="text-13 text-muted-foreground" dir="auto">{d?.brick}</div></div>
      </div>
    )
    const reason = i.day ? null : i.orig ? `You removed this visit from ${dayLabel(i.orig)}.` : i.reason
    return (
      <div key={i.id} className={cn('flex items-stretch rounded-control border bg-card', i.day && i.day !== i.orig && 'border-primary bg-accent', drag === i.id && 'opacity-40')}>
        {!locked && <button type="button" aria-label={`Move ${nameOf(i)}`} {...press(i.id, true)} className="grid w-9 shrink-0 cursor-grab touch-none place-items-center text-muted-foreground"><GripVertical className="h-5 w-5" aria-hidden /></button>}
        <button type="button" {...press(i.id, false)} className={cn('min-w-0 flex-1 py-2 pr-2 text-left', locked && 'pl-3')}>
          <span className="flex items-center gap-2">{i.day && dot(i)}<span dir="auto" className="min-w-0 break-words font-semibold">{nameOf(i)}</span></span>
          <span className="block text-13 text-muted-foreground" dir="auto">{[d?.account && d.account !== d.name ? d.account : null, d?.brick].filter(Boolean).join(' · ')}</span>
          {reason && <span className="mt-0.5 block text-13 text-warning">{reason}</span>}
          {!i.day && <span className="mt-0.5 block text-13 font-semibold text-success">+{(gainOf(ctx, items, i) * 100).toFixed(1)}% KPI{i.guess ? `. Best guess: ${dayLabel(i.guess)}` : ''}</span>}
        </button>
        {i.day && !locked && <button type="button" aria-label={`Remove ${nameOf(i)}`} onClick={() => onMove(i.id, null)} className="grid w-9 shrink-0 place-items-center text-muted-foreground hover:text-danger"><X className="h-4 w-4" aria-hidden /></button>}
      </div>
    )
  }
  const overTray = over === TRAY && held?.day
  const trayPanel = (
    <section data-day={TRAY} aria-label="Visits without a day" className={cn('rounded-card border bg-card p-3', overTray && 'border-danger bg-danger-soft', !narrow && 'sticky top-20 max-h-[calc(100vh-6rem)] w-72 shrink-0 overflow-y-auto xl:w-80')}>
      <h2 className="text-base font-semibold">Needs your help <span className="font-medium text-muted-foreground">{tray.length}</span></h2>
      <p className="mb-3 mt-0.5 text-sm text-muted-foreground">
        {locked ? 'These visits have no day in the approved plan.' : tray.length === 0 ? 'Every visit has a day. Drop a doctor here to take a visit off the plan.' : narrow ? 'The system is not sure where these visits go. Drag the dots to a day above, or tap the name.' : 'The system is not sure where these visits go. Drag each one to a day.'}
      </p>
      <div className="space-y-2">{tray.map(card)}</div>
    </section>
  )
  const hover = held && over && over !== TRAY && over !== held.day ? heldChecks?.get(over) ?? null : null
  const seg = (on: boolean) => cn('min-h-10 flex-1 whitespace-nowrap rounded-control px-4 text-sm font-semibold', on ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')

  const cell = (d: string | null, w: number, k: number) => {
    if (!d) return <div key={k} />
    const v = dayView(ctx, items, d)
    const all = view === 'week' || open.has(w)
    const c = heldChecks?.get(d)
    return (
      <div key={d} data-day={d} className={cn('flex min-w-0 flex-col gap-1 rounded-card border p-2 transition-colors', view === 'week' ? 'min-h-96' : 'min-h-36', c ? TONE[c.level] : closedText(d) || isDone(d) ? 'bg-muted' : 'bg-card', held && over === d && 'ring-2 ring-current')}>
        <div className="flex items-baseline justify-between px-0.5"><span className="font-display text-lg font-bold text-foreground">{Number(d.slice(8))}</span>{isDone(d) ? doneOn(d) > 0 && <span className="tnum inline-flex items-center gap-1 text-xs font-semibold text-success"><Lock className="h-3 w-3" aria-hidden />{doneOn(d)} done</span> : !closedText(d) && <span className="tnum text-xs font-medium text-muted-foreground">{v.items.length} of {ctx.rep.dayCap}</span>}</div>
        <div className="px-0.5 pb-0.5 text-xs text-muted-foreground" dir="auto">{info(d)}</div>
        <div className={cn('text-foreground', view === 'week' ? 'space-y-1.5' : 'space-y-1')}>{(all ? v.items : v.items.slice(0, SHOWN)).map(chip)}</div>
        {view === 'month' && v.items.length > SHOWN && (
          <button type="button" className="min-h-7 rounded-md px-1.5 text-left text-13 font-semibold text-primary hover:underline" onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(w)) n.delete(w); else n.add(w); return n })}>{all ? 'Show less' : `+${v.items.length - SHOWN} more`}</button>
        )}
      </div>
    )
  }
  const picked = sheet ? items.find((i) => i.id === sheet) ?? null : null
  const profile = picked ? ctx.profiles.get(picked.doctor_id) : undefined

  return (
    <>
      {narrow ? (
        <div className="space-y-3">
          <div className="sticky top-16 z-10 -mx-4 grid grid-cols-5 gap-1 bg-background px-4 py-2">
            {weeks.flat().map((d, k) => {
              if (!d) return <span key={k} />
              const c = heldChecks?.get(d)
              const sel = !held && tab === 'day' && day === d
              const passed = isDone(d)
              const n = passed ? doneOn(d) : items.filter((i) => i.day === d).length
              return (
                <button key={d} type="button" data-day={d} aria-pressed={sel} aria-label={`${dayLabel(d)}, ${passed ? `${n} done` : closedText(d) ?? `${n} visits`}`} onClick={() => { setDay(d); setTab('day') }}
                  className={cn('flex min-h-11 flex-col items-center justify-center rounded-control border text-xs leading-tight', c ? TONE[c.level] : sel ? 'border-primary bg-primary text-primary-foreground' : passed && n > 0 ? 'bg-success-soft text-success' : closedText(d) || passed ? 'bg-muted text-muted-foreground' : 'bg-card', held && over === d && 'ring-2 ring-current')}>
                  <span className="whitespace-nowrap font-semibold">{dowName(isoDow(d))} {Number(d.slice(8))}</span><span className="tnum inline-flex items-center gap-0.5">{passed && n > 0 && <Check className="h-3 w-3" aria-hidden />}{passed ? n || '–' : closedText(d) ? 'Off' : n}</span>
                </button>
              )
            })}
          </div>
          <div role="group" aria-label="List" className="flex gap-1 rounded-control border bg-card p-1">
            <button type="button" aria-pressed={tab === 'day'} className={seg(tab === 'day')} onClick={() => setTab('day')}>{dayLabel(day)}</button>
            <button type="button" aria-pressed={tab === 'tray'} className={seg(tab === 'tray')} onClick={() => setTab('tray')}>Needs help ({tray.length})</button>
          </div>
          {tab === 'tray' ? trayPanel : <div><p className="mb-2 text-sm text-muted-foreground">{info(day)}</p><div className="space-y-2">{dayView(ctx, items, day).items.map(card)}</div></div>}
        </div>
      ) : (
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
              {ctx.from && <span className="inline-flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-success" aria-hidden />Done, locked</span>}
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-primary" aria-hidden />First visit</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full border-2 border-primary" aria-hidden />Repeat visit</span>
              <span className="inline-flex items-center gap-1.5"><span className="h-3 w-4 rounded border border-primary bg-accent" aria-hidden />You changed it</span>
              <div className="ml-auto flex items-center gap-2 text-foreground">
                {view === 'week' && (
                  <>
                    <Button disabled={week === 0} onClick={() => setWeek(week - 1)}>Previous</Button>
                    <span className="min-w-20 text-center font-semibold">Week {week + 1}</span>
                    <Button disabled={week >= weeks.length - 1} onClick={() => setWeek(week + 1)}>Next</Button>
                  </>
                )}
                <div role="group" aria-label="View" className="flex gap-1 rounded-control border bg-card p-1">
                  <button type="button" aria-pressed={view === 'month'} className={seg(view === 'month')} onClick={() => setView('month')}>Month</button>
                  <button type="button" aria-pressed={view === 'week'} className={seg(view === 'week')} onClick={() => setView('week')}>Week</button>
                </div>
              </div>
            </div>
            <div className="grid grid-cols-5 gap-2 text-sm font-semibold text-muted-foreground">{['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday'].map((d) => <div key={d} className="px-2">{d}</div>)}</div>
            {weeks.map((row, w) => (view === 'week' && w !== week ? null : <div key={w} className="grid grid-cols-5 gap-2">{row.map((d, k) => cell(d, w, k))}</div>))}
            <p className="text-sm text-muted-foreground">Thursday evenings and Fridays are off, so they are not shown.</p>
          </div>
          {trayPanel}
        </div>
      )}

      <div ref={ghost} aria-hidden className={cn('pointer-events-none fixed left-0 top-0 z-[60] max-w-60', !held && 'hidden')}>
        <div dir="auto" className="rounded-control bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-pop">{held && nameOf(held)}</div>
        {held && over && (hover || overTray) && (
          <div className={cn('mt-1 rounded-control border px-3 py-1.5 text-13 font-medium', overTray ? 'border-danger bg-danger-soft text-danger' : TONE[hover!.level])}>{overTray ? 'Take off the plan' : `${dayLabel(over)}: ${hover!.text}`}</div>
        )}
      </div>

      {picked && (
        <Modal title={nameOf(picked)} onClose={() => setSheet(null)}>
          <p className="text-sm text-muted-foreground" dir="auto">{[profile?.doc.account, profile?.doc.brick].filter(Boolean).join(' · ')}</p>
          <p className="mt-1 text-sm">{picked.day ? `Now on ${dayLabel(picked.day)}.` : 'No day yet.'} {profile && profile.loose.size > 0 ? `Seen before on ${dowList(profile.loose)}.` : 'No visit history yet.'}</p>
          <h3 className="mb-2 mt-4 text-sm font-semibold">Move to</h3>
          <div className="grid grid-cols-5 gap-1.5">
            {weeks.flat().map((d, k) => {
              if (!d) return <span key={k} />
              const now = picked.day === d
              const c = checkMove(ctx, items, picked, d)
              return (
                <button key={d} type="button" disabled={now || c.level === 'no'} title={c.text} aria-label={`${dayLabel(d)}: ${now ? 'current day' : c.text}`} onClick={() => { onMove(picked.id, d); setSheet(null) }}
                  className={cn('min-h-12 rounded-control border text-xs leading-tight', now ? 'border-primary bg-primary text-primary-foreground' : TONE[c.level])}>
                  <span className="block font-semibold">{dowName(isoDow(d))} {Number(d.slice(8))}</span><span className="tnum">{now ? 'Now' : isDone(d) ? 'Done' : closedText(d) ? 'Off' : `${items.filter((i) => i.day === d).length} of ${ctx.rep.dayCap}`}</span>
                </button>
              )
            })}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">Green days fit the doctor. You can still pick a yellow day if you know better. Grey days are not possible.</p>
          {picked.day && <Button className="mt-4 h-11 w-full border-danger text-danger" onClick={() => { onMove(picked.id, null); setSheet(null) }}>Remove this visit from the plan</Button>}
        </Modal>
      )}
    </>
  )
}
