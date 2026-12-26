/**
 * The rep's own calendar (Rep Portal): the system plan as movable visits, the rules for a move, and the KPIs after each change.
 * Pure, no I/O. The rules and the KPI formula are the engine's own (engine.ts).
 */
import {
  RULES, comboKey, doctorProfiles, dowName, hhmm, planKpi, repProfile,
  type DoctorProfile, type PlanKpi, type PlannerInput, type PlanResult, type PlanRow, type PlanSummary, type RepProfile, type Unsure,
} from './engine.ts'

export interface EditItem {
  id: string
  doctor_id: number
  day: string | null     // where it is now (null = in the side list)
  orig: string | null    // where the system put it
  reason: string | null  // why the system did not place it
  guess: string | null   // the system's best guess for a visit it is not sure about
  why: string | null     // the rep's reason for his change
  done?: boolean         // a real visit already on the system: it can't be moved or removed
}
export interface EditContext {
  inp: PlannerInput
  profiles: Map<number, DoctorProfile>
  rep: RepProfile
  target: number
  open: string[]
  left: string[]           // open days that can still be planned
  from: string | null      // first day to plan; the visits before it are done
  doneOther: Map<string, number> // done visits per day to doctors who are not on the list
  closed: Map<string, string>
  midDay: string | null
  totalCap: number
}
export type MoveLevel = 'ok' | 'ask' | 'no'
export interface MoveCheck { level: MoveLevel; text: string }

export const MOVE_REASONS = ['Doctor works that day', 'Better for my route', 'My own schedule', 'Other']
export const REMOVE_REASONS = ['Doctor is away', 'Clinic moved or closed', 'Low potential', 'Other']

const DAY_MS = 86400000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const isoDow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7
const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY_MS
export const dayLabel = (iso: string) => `${dowName(isoDow(iso))} ${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`
/** Weekdays in the order of the working week (Saturday first). */
export const dowList = (d: Iterable<number>) => [...d].sort((a, b) => ((a + 1) % 7) - ((b + 1) % 7)).map(dowName).join(', ')

const REASON: Record<Unsure, string> = {
  no_history: 'No visit history yet. Which day does this doctor work?',
  once: 'Seen only once on this weekday.',
  told: 'You chose this weekday before, but no visit has confirmed it yet.',
}

export function editContext(inp: PlannerInput): EditContext {
  const target = inp.daily_target ?? 10
  const open = inp.days.filter((d) => !d.closed).map((d) => d.day)
  const listed = new Set(inp.doctors.map((d) => d.doctor_id))
  const doneOther = new Map<string, number>()
  for (const [d, day] of inp.done) if (!listed.has(d)) doneOther.set(day, (doneOther.get(day) ?? 0) + 1)
  return {
    inp, target, open, from: inp.fromDay, left: open.filter((d) => !inp.fromDay || d >= inp.fromDay), doneOther, profiles: doctorProfiles(inp), rep: repProfile(inp, target),
    closed: new Map(inp.days.filter((d) => d.closed).map((d) => [d.day, d.reason ?? 'closed'])),
    midDay: open[Math.ceil(open.length / 2) - 1] ?? null, totalCap: Math.floor(RULES.capPct * target * open.length),
  }
}

/** The visits already done this month, per doctor, oldest first. */
function doneItems(inp: PlannerInput): Map<number, EditItem[]> {
  const out = new Map<number, EditItem[]>()
  const done = [...inp.done].sort((a, b) => a[1].localeCompare(b[1]))
  for (const [doctor_id, day] of done) {
    const l = out.get(doctor_id) ?? []
    l.push({ id: `${doctor_id}-${l.length + 1}`, doctor_id, day, orig: day, reason: null, guess: null, why: null, done: true })
    out.set(doctor_id, l)
  }
  return out
}

/** The system plan as movable visits. What the system is not sure about goes to the side list, with its best guess. */
export function itemsFromResult(inp: PlannerInput, res: PlanResult, closedDoctors: number[] = []): EditItem[] {
  const gone = new Set(closedDoctors)
  const reasonOf = new Map(res.summary.unplaced.map((u) => [`${u.doctor_id}-${u.visit_no}`, u.reason]))
  const rowOf = new Map(res.rows.map((r) => [`${r.doctor_id}-${r.visit_no}`, r]))
  const done = doneItems(inp)
  const out: EditItem[] = inp.doctors.flatMap((d) => done.get(d.doctor_id) ?? [])
  for (const d of inp.doctors) for (let k = (done.get(d.doctor_id)?.length ?? 0) + 1; k <= d.freq; k++) {
    const id = `${d.doctor_id}-${k}`
    const row = rowOf.get(id)
    const reason = gone.has(d.doctor_id) ? 'You said this clinic moved or closed.' : row?.unsure ? REASON[row.unsure] : row ? null : reasonOf.get(id) ?? 'No day fits this visit.'
    const day = row && reason === null ? row.day : null
    out.push({ id, doctor_id: d.doctor_id, day, orig: day, reason, guess: row && day === null && !gone.has(d.doctor_id) ? row.day : null, why: null })
  }
  return out
}

/** A plan saved by the SFE Team, as movable visits. Rows of doctors who left the list are dropped. */
export function itemsFromRows(inp: PlannerInput, rows: { doctor_id: number; day: string }[]): EditItem[] {
  const days = new Map<number, string[]>()
  for (const r of rows) days.set(r.doctor_id, [...(days.get(r.doctor_id) ?? []), r.day].sort())
  return inp.doctors.flatMap((d) => Array.from({ length: d.freq }, (_, i): EditItem => {
    const day = days.get(d.doctor_id)?.[i] ?? null
    return { id: `${d.doctor_id}-${i + 1}`, doctor_id: d.doctor_id, day, orig: day, reason: day ? null : 'Not in the saved plan.', guess: null, why: null }
  }))
}

/**
 * A saved calendar against today's list, open days and real visits: new doctors are added to the side list, doctors who left
 * are dropped, the done visits take their place, and a visit whose day has passed or closed goes back to the side list.
 */
export function syncItems(ctx: EditContext, saved: EditItem[]): EditItem[] {
  const done = doneItems(ctx.inp)
  const left = new Set(ctx.left)
  const past = (day: string | null) => day !== null && ctx.from !== null && day < ctx.from
  return ctx.inp.doctors.flatMap((d) => {
    const did = done.get(d.doctor_id) ?? []
    const last = did[did.length - 1]?.day ?? null
    const plan = saved.filter((i) => i.doctor_id === d.doctor_id && !i.done).map((i): EditItem => {
      if (past(i.day)) return { ...i, day: null, orig: null, why: null, reason: `Planned for ${dayLabel(i.day!)}, but no visit is on the system.` }
      if (i.day && !left.has(i.day)) return { ...i, day: null, reason: `${dayLabel(i.day)} is now closed.` }
      if (i.day && last && apart(last, i.day) < RULES.minGapDays) return { ...i, day: null, orig: null, why: null, reason: `Less than ${RULES.minGapDays} days after the visit on ${dayLabel(last)}.` }
      return past(i.orig) ? { ...i, orig: null, why: null, reason: i.reason ?? 'Not in the saved plan.' } : i
    })
    // the done visits take the earliest places: what still has a day comes first in the places left
    if (did.length > 0) plan.sort((a, b) => (a.day ?? '9').localeCompare(b.day ?? '9'))
    const rest = Array.from({ length: Math.max(0, d.freq - did.length) }, (_, n): EditItem => ({
      ...(plan[n] ?? { doctor_id: d.doctor_id, day: null, orig: null, reason: 'New on your list.', guess: null, why: null }), id: `${d.doctor_id}-${did.length + n + 1}`,
    }))
    return [...did, ...rest]
  })
}

const bricksOn = (ctx: EditContext, items: EditItem[], day: string, skip?: string) =>
  [...new Set(items.filter((i) => i.day === day && i.id !== skip).map((i) => ctx.profiles.get(i.doctor_id)?.doc.brick_id).filter((b): b is number => b !== null && b !== undefined))]

/** Can this visit go to this day? no = a rule forbids it, ask = allowed, but the history says otherwise. */
export function checkMove(ctx: EditContext, items: EditItem[], item: EditItem, day: string): MoveCheck {
  const no = (text: string): MoveCheck => ({ level: 'no', text })
  const ask = (text: string): MoveCheck => ({ level: 'ask', text })
  const p = ctx.profiles.get(item.doctor_id)
  if (!p) return no('This doctor is not on your list')
  if (item.done) return no('This visit is already done')
  if (ctx.from && day < ctx.from) return no('This day is done')
  const closed = ctx.closed.get(day)
  if (closed !== undefined || !ctx.open.includes(day)) return no(`Closed: ${closed ?? 'not a working evening'}`)
  if (item.day !== day && items.filter((i) => i.day === day).length >= ctx.rep.dayCap) return no(`This day is full (${ctx.rep.dayCap} visits)`)
  for (const i of items) if (i.id !== item.id && i.doctor_id === item.doctor_id && i.day) {
    const n = apart(i.day, day)
    if (n === 0) return no('This doctor is already on this day')
    if (n < RULES.minGapDays) return no(`Only ${n} day${n === 1 ? '' : 's'} from the other visit`)
  }
  if (item.day === null && ctx.inp.done.length + items.filter((i) => i.day && !i.done).length >= ctx.totalCap) return no(`The month is full (${ctx.totalCap} visits)`)
  if (p.loose.size > 0 && !p.loose.has(isoDow(day))) return ask(`Never seen on ${dowName(isoDow(day))} before`)
  const others = bricksOn(ctx, items, day, item.id)
  const b = p.doc.brick_id
  if (b !== null && others.length > 0 && !others.includes(b) && (ctx.rep.combos.get(comboKey([...others, b])) ?? 0) < RULES.comboMin) {
    return ask(`You are in ${others.map((x) => brickName(ctx, x)).join(' and ')} that day`)
  }
  return { level: 'ok', text: 'Good fit' }
}
const brickName = (ctx: EditContext, b: number) => ctx.inp.bricks[String(b)] ?? ctx.inp.doctors.find((d) => d.brick_id === b)?.brick ?? `Brick ${b}`

export const timeOf = (ctx: EditContext, i: EditItem, day: string) => {
  const p = ctx.profiles.get(i.doctor_id)
  return p?.timeOn.get(isoDow(day)) ?? p?.time ?? null
}
/** The visit moved to a weekday the system had never seen the doctor on (or knew nothing about): worth learning. */
export const isNewWeekday = (ctx: EditContext, i: EditItem) => i.day !== null && i.day !== i.orig && !ctx.profiles.get(i.doctor_id)?.dows.has(isoDow(i.day))

export interface DayView { items: EditItem[]; bricks: string[]; start: string | null; last: string | null }
export function dayView(ctx: EditContext, items: EditItem[], day: string): DayView {
  const list = items.filter((i) => i.day === day).sort((a, b) => (timeOf(ctx, a, day) ?? 9999) - (timeOf(ctx, b, day) ?? 9999) || a.doctor_id - b.doctor_id)
  const times = list.map((i) => timeOf(ctx, i, day)).filter((t): t is number => t !== null)
  const usual = ctx.rep.startOn.get(isoDow(day))
  const start = list.length === 0 ? null : times.length > 0 ? Math.min(...times) : usual ?? null
  return { items: list, bricks: bricksOn(ctx, items, day).map((b) => brickName(ctx, b)), start: start === null ? null : hhmm(Math.floor(start / 15) * 15), last: times.length > 0 ? hhmm(Math.max(...times)) : null }
}

/** The placed visits as plan rows (visit numbers follow the dates). The done visits are not plan rows. */
export function rowsOf(ctx: EditContext, items: EditItem[]): PlanRow[] {
  const seen = new Map<number, number>()
  for (const i of items) if (i.done) seen.set(i.doctor_id, (seen.get(i.doctor_id) ?? 0) + 1)
  const plan = items.filter((i) => !i.done)
  return ctx.left.flatMap((day) => {
    const v = dayView(ctx, plan, day)
    return v.items.map((i, k): PlanRow => {
      const p = ctx.profiles.get(i.doctor_id)
      const no = (seen.get(i.doctor_id) ?? 0) + 1
      seen.set(i.doctor_id, no)
      const note = i.day === i.orig ? null : `${i.orig ? `Moved by the rep from ${dayLabel(i.orig)}` : 'Placed by the rep'}${i.why ? `: ${i.why}` : ''}`
      return { day, seq: k + 1, doctor_id: i.doctor_id, planned_time: v.start, fixed: p?.source === 'own' && p.visits >= 2, visit_no: no, note }
    })
  })
}
export const kpiOf = (ctx: EditContext, items: EditItem[]): PlanKpi => planKpi(ctx.inp, rowsOf(ctx, items), ctx.midDay, ctx.target, ctx.open.length)
export const systemKpi = (ctx: EditContext, items: EditItem[]): PlanKpi => kpiOf(ctx, items.map((i) => ({ ...i, day: i.orig })))

/** The KPIs of the done visits alone, on the days that have passed; null when nothing is done yet. */
export function doneKpi(ctx: EditContext): PlanKpi | null {
  return ctx.inp.done.length === 0 ? null : planKpi(ctx.inp, [], ctx.midDay, ctx.target, ctx.open.length - ctx.left.length)
}

/** Total KPI points one more visit to this doctor would add. */
export function gainOf(ctx: EditContext, items: EditItem[], i: EditItem): number {
  const freq = ctx.inp.doctors.reduce((a, d) => a + d.freq, 0)
  const first = !items.some((x) => x.doctor_id === i.doctor_id && x.day)
  return 0.5 / freq + (first ? 0.35 / ctx.inp.doctors.length : 0) + 0.15 / (ctx.target * ctx.open.length)
}

/** The summary the SFE Team's Monthly Plan page reads. */
export function summaryOf(ctx: EditContext, items: EditItem[]): PlanSummary {
  const kpi = kpiOf(ctx, items)
  const src = [...ctx.profiles.values()].map((p) => p.source)
  return {
    version: 2, target: ctx.target, openDays: ctx.open.length, closedDays: [...ctx.closed].map(([day, reason]) => ({ day, reason })),
    wave1Days: Math.ceil(ctx.open.length / 2), midDay: ctx.midDay, dayCap: ctx.rep.dayCap, totalCap: ctx.totalCap,
    neededPerDay: ctx.open.length ? (RULES.goal * kpi.freqSum) / ctx.open.length : 0, kpi,
    targetsMet: kpi.covMid >= RULES.goal && kpi.covEnd >= RULES.goal && kpi.pcf >= RULES.goal,
    days: ctx.open.map((day) => {
      const v = dayView(ctx, items, day)
      return { day, isodow: isoDow(day), wave: ctx.midDay !== null && day <= ctx.midDay ? 1 : 2, start: v.start, last: v.last, bricks: v.bricks, count: v.items.length }
    }),
    unplaced: items.filter((i) => !i.day).map((i) => {
      const d = ctx.profiles.get(i.doctor_id)!.doc
      return { doctor_id: i.doctor_id, name: d.name, brick: d.brick, visit_no: Number(i.id.split('-')[1]), reason: i.orig ? `Removed by the rep${i.why ? `: ${i.why}` : ''}` : i.reason ?? '' }
    }),
    noHistory: src.filter((s) => s === 'none').length, otherHistory: src.filter((s) => s === 'other').length, warnings: ['This plan was made by the rep in the portal.'],
  }
}
