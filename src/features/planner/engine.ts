/**
 * Monthly AI Planner v2 – the planning engine (pure, no I/O).
 * Rules agreed with Mahmoud on 2026-12-21:
 *  1. List = the rep's C / PC list of the month, frequency from the list. No off-list, no pharmacy.
 *  2. Open days = PM working days minus approved leave, office work, activities and plan requests.
 *  3. A doctor's allowed weekdays come from the rep's own visits (6 months); if none, from any other rep.
 *     Weekday allowed = 2+ visits on it (doctor with 4+ visits); with fewer visits every weekday he was seen on.
 *  4. Never place a doctor on a weekday he is not seen on.
 *  5. A doctor with no history goes on a day his brick is planned, with a note.
 *  6. Wave 1 = first half of the open days: first visits only (Coverage).
 *  7. Wave 2 = second half: next visits, at least 7 days after the previous one.
 *  8. Day load = needed visits / days, never above the day cap: 120% of the rep's own PM target,
 *     at most 12 (13 when the rep did 13+ on 2+ days in the last 3 months). Total <= 120% x target x open days.
 *  9. One brick a day. A 2nd / 3rd brick only in a combination the rep worked 2+ times; the nearest first.
 * 10. The day's doctors are taken inside the rep's usual stay in the area (start time + usual span).
 * 11. Doctors with the fewest chances are placed first.
 * 12. Re-plan: visits already done this month are subtracted (fromDay).
 */

export type Visit = [doctorId: number, day: string, minutes: number | null, brickId: number | null]
export type OtherVisit = [doctorId: number, day: string, minutes: number | null]

export interface PlannerDay { day: string; isodow: number; closed: boolean; reason: string | null }
export interface PlannerDoctor { doctor_id: number; name: string; account: string | null; account_type: string | null; freq: number; brick_id: number | null; brick: string | null; lat: number | null; lng: number | null }
/** What the plan table and the Excel show of a doctor. */
export type PlanDoctor = Pick<PlannerDoctor, 'doctor_id' | 'name' | 'account' | 'freq' | 'brick'>
export interface PlannerInput {
  rep: { id: number; name: string; code: string } | null
  month: string
  list_month: string | null
  box_id: number | null
  daily_target: number | null
  days: PlannerDay[]
  doctors: PlannerDoctor[]
  own: Visit[]
  other: OtherVisit[]
  done: [number, string][]
  bricks: Record<string, string>
  fromDay: string | null
  /** weekdays the rep added by hand in earlier plans (Rep Portal); confirmed = he then visited the doctor on that weekday */
  hints?: [doctorId: number, isodow: number, confirmed: boolean][]
}

/** unsure: why the day is only a guess (the Rep Portal asks the rep instead of placing it) */
export type Unsure = 'no_history' | 'once' | 'told'
export interface PlanRow { day: string; seq: number; doctor_id: number; planned_time: string | null; fixed: boolean; visit_no: number; note: string | null; unsure?: Unsure }
export interface PlanDaySummary { day: string; isodow: number; wave: 1 | 2; start: string | null; last: string | null; bricks: string[]; count: number }
export interface Unplaced { doctor_id: number; name: string; brick: string | null; visit_no: number; reason: string }
export interface PlanKpi { listDoctors: number; freqSum: number; done: number; planned: number; covMid: number; covEnd: number; pcf: number; achCr: number; kpi: number }
export interface PlanSummary {
  version: 2
  target: number
  openDays: number
  closedDays: { day: string; reason: string }[]
  wave1Days: number
  midDay: string | null
  dayCap: number
  totalCap: number
  neededPerDay: number
  kpi: PlanKpi
  targetsMet: boolean
  fromDay?: string | null    // a month in progress: first planned day
  done?: [number, string][]  // and the visits already made before it
  days: PlanDaySummary[]
  unplaced: Unplaced[]
  noHistory: number
  otherHistory: number
  warnings: string[]
}
export interface PlanResult { rows: PlanRow[]; summary: PlanSummary; validation: Validation }
export interface Validation { ok: boolean; failures: string[] }

export const RULES = { strictFrom: 4, minGapDays: 7, idealGapDays: 14, capPct: 1.2, maxDay: 12, maxDayStretch: 13, stretchDays: 2, comboMin: 2, historyMonths: 6, defaultSpan: 180, goal: 0.9 }

/* ------------------------------ helpers ------------------------------ */
const isoDow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7
const dayNum = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86400000)
const median = (a: number[]) => { if (a.length === 0) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2) }
const pct = (a: number[], p: number) => { if (a.length === 0) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))] }
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r)
  const y = (b.lat - a.lat) * r
  return Math.sqrt(x * x + y * y) * 6371
}
export const comboKey = (ids: number[]) => [...ids].sort((a, b) => a - b).join('+')

/* ------------------------------ profiles ------------------------------ */
export interface DoctorProfile {
  doc: PlannerDoctor
  source: 'own' | 'other' | 'none'
  visits: number
  dows: Set<number>           // allowed weekdays (empty = no history: any weekday, only on his brick's day)
  loose: Set<number>          // every weekday he was seen on (used only to rescue a doctor who can't be placed otherwise)
  timeOn: Map<number, number> // usual minutes per allowed weekday
  time: number | null         // usual minutes overall
}

export function doctorProfiles(inp: PlannerInput): Map<number, DoctorProfile> {
  const own = new Map<number, [string, number | null][]>()
  for (const [d, day, t] of inp.own) { const l = own.get(d) ?? []; l.push([day, t]); own.set(d, l) }
  // the visits already done this month show his weekdays too (no time on them)
  for (const [d, day] of inp.done) { const l = own.get(d) ?? []; l.push([day, null]); own.set(d, l) }
  const other = new Map<number, [string, number | null][]>()
  for (const [d, day, t] of inp.other) { const l = other.get(d) ?? []; l.push([day, t]); other.set(d, l) }
  const hints = new Map<number, [number, boolean][]>()
  for (const [d, w, ok] of inp.hints ?? []) hints.set(d, [...(hints.get(d) ?? []), [w, ok]])
  const out = new Map<number, DoctorProfile>()
  for (const doc of inp.doctors) {
    const o = own.get(doc.doctor_id)
    const src: DoctorProfile['source'] = o && o.length > 0 ? 'own' : (other.get(doc.doctor_id)?.length ?? 0) > 0 ? 'other' : 'none'
    const vis = src === 'own' ? o! : src === 'other' ? other.get(doc.doctor_id)! : []
    const byDow = new Map<number, { dates: Set<string>; times: number[] }>()
    for (const [day, t] of vis) {
      const w = isoDow(day)
      const e = byDow.get(w) ?? { dates: new Set(), times: [] }
      e.dates.add(day)
      if (t !== null && t > 0) e.times.push(t)
      byDow.set(w, e)
    }
    const total = new Set(vis.map((v) => v[0])).size
    // 4+ visits: the weekdays seen on 2+ dates; fewer visits (short history): every weekday seen
    let dows = total >= RULES.strictFrom ? [...byDow.entries()].filter(([, e]) => e.dates.size >= 2).map(([w]) => w) : [...byDow.keys()]
    if (dows.length === 0) dows = [...byDow.keys()]
    const allTimes = vis.map((v) => v[1]).filter((t): t is number => t !== null && t > 0)
    const overall = median(allTimes)
    const timeOn = new Map<number, number>()
    for (const w of dows) { const m = median(byDow.get(w)?.times ?? []); if (m !== null) timeOn.set(w, m); else if (overall !== null) timeOn.set(w, overall) }
    for (const w of byDow.keys()) if (!timeOn.has(w)) { const m = median(byDow.get(w)?.times ?? []); if (m !== null) timeOn.set(w, m) }
    // a weekday the rep taught us counts once a real visit confirmed it; until then it is only a possible one
    const told = hints.get(doc.doctor_id) ?? []
    for (const [w] of told) if (!timeOn.has(w) && overall !== null) timeOn.set(w, overall)
    out.set(doc.doctor_id, { doc, source: src, visits: total, dows: new Set([...dows, ...told.filter(([, ok]) => ok).map(([w]) => w)]), loose: new Set([...byDow.keys(), ...told.map(([w]) => w)]), timeOn, time: overall })
  }
  return out
}

export interface RepProfile {
  dayCap: number
  stretch: boolean
  combos: Map<string, number>             // brick set -> rep-days worked together (2+ bricks)
  brickDow: Map<string, number>           // `${brick}:${dow}` -> rep-days
  span: number                            // usual stay in the area, minutes (first to last visit)
  startOn: Map<number, number>            // usual start time per weekday
}

export function repProfile(inp: PlannerInput, target: number): RepProfile {
  const days = new Map<string, { n: number; bricks: Set<number>; times: number[] }>()
  for (const [, day, t, b] of inp.own) {
    const e = days.get(day) ?? { n: 0, bricks: new Set(), times: [] }
    e.n++
    if (b !== null) e.bricks.add(b)
    if (t !== null && t > 0) e.times.push(t)
    days.set(day, e)
  }
  const m0 = dayNum(inp.month)
  const recent = [...days.entries()].filter(([d]) => dayNum(d) >= m0 - 92)
  const stretch = recent.filter(([, e]) => e.n >= RULES.maxDayStretch).length >= RULES.stretchDays
  const hard = stretch ? RULES.maxDayStretch : RULES.maxDay
  const byTarget = Math.round(target * RULES.capPct)
  const dayCap = byTarget >= RULES.maxDay ? hard : Math.min(hard, byTarget)
  const combos = new Map<string, number>()
  const brickDow = new Map<string, number>()
  const spans: number[] = []
  const starts = new Map<number, number[]>()
  for (const [day, e] of days) {
    const w = isoDow(day)
    for (const b of e.bricks) brickDow.set(`${b}:${w}`, (brickDow.get(`${b}:${w}`) ?? 0) + 1)
    if (e.bricks.size >= 2) { const k = comboKey([...e.bricks]); combos.set(k, (combos.get(k) ?? 0) + 1) }
    // pairs inside 3-brick days count for the pair as well
    if (e.bricks.size >= 3) { const l = [...e.bricks]; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const k = comboKey([l[i], l[j]]); combos.set(k, (combos.get(k) ?? 0) + 1) } }
    if (e.times.length >= 5) {
      const s = Math.min(...e.times), f = Math.max(...e.times)
      if (f - s >= 30 && f - s <= 420) spans.push(f - s)
      const l = starts.get(w) ?? []; l.push(s); starts.set(w, l)
    }
  }
  const startOn = new Map<number, number>()
  for (const [w, l] of starts) { const m = median(l); if (m !== null) startOn.set(w, m) }
  return { dayCap, stretch, combos, brickDow, span: pct(spans, 0.75) ?? RULES.defaultSpan, startOn }
}

/* ------------------------------ engine ------------------------------ */
interface Item { doctor_id: number; visit_no: number; wave: 1 | 2; earliest: number; prevDay: number | null }
interface DayPlan { day: string; n: number; dow: number; wave: 1 | 2; bricks: number[]; items: { item: Item; time: number | null }[] }

export function generatePlan(inp: PlannerInput): PlanResult {
  const target = inp.daily_target ?? 10
  const profiles = doctorProfiles(inp)
  const rep = repProfile(inp, target)
  const warnings: string[] = []
  if (inp.daily_target === null) warnings.push('No PM call-rate target for this box: 10 was used.')

  // brick centroids (list doctors with GPS)
  const cent = new Map<number, { lat: number; lng: number; n: number }>()
  for (const d of inp.doctors) {
    if (d.brick_id === null || d.lat === null || d.lng === null) continue
    const c = cent.get(d.brick_id) ?? { lat: 0, lng: 0, n: 0 }
    c.lat += d.lat; c.lng += d.lng; c.n++
    cent.set(d.brick_id, c)
  }
  for (const c of cent.values()) { c.lat /= c.n; c.lng /= c.n }
  const brickKm = (a: number, b: number) => { const x = cent.get(a), y = cent.get(b); return x && y ? km(x, y) : 99 }
  const brickName = (b: number | null) => (b === null ? null : inp.bricks[String(b)] ?? inp.doctors.find((d) => d.brick_id === b)?.brick ?? `Brick ${b}`)

  // open days and the two waves (split on the whole month's open days, so a re-plan keeps the same mid day)
  const allOpen = inp.days.filter((d) => !d.closed)
  const wave1Days = Math.ceil(allOpen.length / 2)
  const midDay = allOpen[wave1Days - 1]?.day ?? null
  const from = inp.fromDay
  const open = allOpen.filter((d) => !from || d.day >= from)
  const plans: DayPlan[] = open.map((d) => ({ day: d.day, n: dayNum(d.day), dow: d.isodow, wave: midDay !== null && d.day <= midDay ? 1 : 2, bricks: [], items: [] }))
  const totalCap = Math.floor(RULES.capPct * target * allOpen.length) - inp.done.length

  // what is still needed
  const doneBy = new Map<number, number[]>()
  for (const [d, day] of inp.done) { const l = doneBy.get(d) ?? []; l.push(dayNum(day)); doneBy.set(d, l) }
  const items: Item[] = []
  for (const doc of inp.doctors) {
    const done = (doneBy.get(doc.doctor_id) ?? []).sort((a, b) => a - b)
    const last = done.length > 0 ? done[done.length - 1] : null
    for (let k = done.length + 1; k <= doc.freq; k++) {
      // a later visit waits until the one before it is placed (earliest = +Infinity until then)
      const earliest = k === done.length + 1 ? (last === null ? -Infinity : last + RULES.minGapDays) : Infinity
      items.push({ doctor_id: doc.doctor_id, visit_no: k, wave: k === 1 ? 1 : 2, earliest, prevDay: k === done.length + 1 ? last : null })
    }
  }

  const brickOf = (it: Item) => profiles.get(it.doctor_id)!.doc.brick_id
  /** dow + gap rule only (bricks are checked by the template) */
  const fits = (it: Item, p: DayPlan) => {
    const pr = profiles.get(it.doctor_id)!
    const allowed = pr.dows.size > 0 ? pr.dows : pr.loose
    if (allowed.size > 0 && !allowed.has(p.dow)) return false
    return p.n >= it.earliest
  }
  const comboOk = (bricks: number[]) => bricks.length <= 1 || (rep.combos.get(comboKey(bricks)) ?? 0) >= RULES.comboMin
  const habit = (b: number, dow: number) => Math.log1p(rep.brickDow.get(`${b}:${dow}`) ?? 0)
  const placed = new Map<Item, DayPlan>()
  let placedTotal = 0

  /**
   * Assign items to days for a fixed brick template: a b-matching (augmenting paths), items in priority order,
   * day capacity raised step by step from an even load up to the day cap, so the days stay balanced.
   */
  const assign = (days: DayPlan[], tpl: number[][], pool: Item[], limit: number) => {
    // the rep's stay in the area: per day, the window of his usual length holding the most doctors
    const win = days.map((p, k) => {
      const ts = pool.filter((it) => { const b = brickOf(it); return b !== null && tpl[k].includes(b) && fits(it, p) })
        .map((it) => profiles.get(it.doctor_id)!.timeOn.get(p.dow)).filter((t): t is number => t !== undefined).sort((a, b) => a - b)
      let best: [number, number] | null = null, bestN = -1
      for (let i = 0; i < ts.length; i++) {
        let j = i
        while (j + 1 < ts.length && ts[j + 1] <= ts[i] + rep.span) j++
        if (j - i + 1 > bestN) { bestN = j - i + 1; best = [ts[i], ts[i] + rep.span] }
      }
      return best
    })
    const inWin = (it: Item, k: number) => {
      const t = profiles.get(it.doctor_id)!.timeOn.get(days[k].dow)
      const w = win[k]
      return t === undefined || w === null || (t >= w[0] && t <= w[1])
    }
    const elig = pool.map((it) => {
      const b = brickOf(it)
      const out: number[] = []
      days.forEach((p, k) => { if (b !== null && tpl[k].includes(b) && fits(it, p) && inWin(it, k)) out.push(k) })
      return out
    })
    const at = new Array<number>(pool.length).fill(-1)
    const inDay: number[][] = days.map(() => [])
    let cap = 0
    const tryPlace = (i: number, seen: Set<number>): boolean => {
      for (const k of elig[i]) {
        if (seen.has(k)) continue
        seen.add(k)
        if (inDay[k].length < cap) { at[i] = k; inDay[k].push(i); return true }
        for (const j of inDay[k]) {
          // move j somewhere else, then take its seat
          const save = inDay[k]
          if (tryMove(j, seen)) { save.splice(save.indexOf(j), 1); save.push(i); at[i] = k; return true }
        }
      }
      return false
    }
    const tryMove = (j: number, seen: Set<number>): boolean => {
      for (const k of elig[j]) {
        if (seen.has(k)) continue
        seen.add(k)
        if (inDay[k].length < cap) { at[j] = k; inDay[k].push(j); return true }
        for (const x of inDay[k]) if (tryMove(x, seen)) { inDay[k].splice(inDay[k].indexOf(x), 1); inDay[k].push(j); at[j] = k; return true }
      }
      return false
    }
    let n = 0
    const want = pool.filter((_, i) => elig[i].length > 0).length
    const even = Math.ceil(Math.min(want, limit) / Math.max(1, days.length))
    for (cap = Math.min(even, rep.dayCap); cap <= rep.dayCap; cap++) {
      for (let i = 0; i < pool.length && n < limit; i++) if (at[i] < 0 && elig[i].length > 0 && tryPlace(i, new Set())) n++
      if (n >= Math.min(want, limit)) break
    }
    return { at, n }
  }
  const score = (days: DayPlan[], tpl: number[][], pool: Item[], limit: number, weightOf: (it: Item) => number) => {
    const { at } = assign(days, tpl, pool, limit)
    let s = 0
    pool.forEach((it, i) => { if (at[i] >= 0) s += 1000 * weightOf(it) })
    // an extra brick costs, more when it is far (the nearest one wins)
    tpl.forEach((bs, k) => { for (let i = 1; i < bs.length; i++) s -= 40 + 2 * Math.min(30, brickKm(bs[0], bs[i])); for (const b of bs) s += 3 * habit(b, days[k].dow) })
    return s
  }

  /** Build the brick template of a wave (one brick a day, hill climbing over single-day changes), then place. */
  const planWave = (days: DayPlan[], pool: Item[], seed: (p: DayPlan) => number | null, weightOf: (it: Item) => number) => {
    if (days.length === 0 || pool.length === 0) return
    const limit = Math.max(0, totalCap - placedTotal)
    const bricksOn = days.map((p) => {
      const m = new Map<number, number>()
      for (const it of pool) { const b = brickOf(it); if (b !== null && fits(it, p)) m.set(b, (m.get(b) ?? 0) + 1) }
      return m
    })
    // seed: the given brick (wave 2 mirrors wave 1) or the brick with the most doctors that day, rotated by need
    const tpl: number[][] = days.map((p, k) => {
      const s = seed(p)
      if (s !== null && (bricksOn[k].get(s) ?? 0) > 0) return [s]
      const best = [...bricksOn[k].entries()].sort((a, b) => b[1] - a[1] || habit(b[0], p.dow) - habit(a[0], p.dow))[0]
      return best ? [best[0]] : []
    })
    let cur = score(days, tpl, pool, limit, weightOf)
    for (let round = 0; round < 6; round++) {
      let improved = false
      for (let k = 0; k < days.length; k++) {
        const options: number[][] = []
        for (const b of bricksOn[k].keys()) {
          options.push([b])
          const main = tpl[k][0]
          if (main !== undefined && b !== main && comboOk([main, b])) options.push([main, b])
          if (tpl[k].length === 2 && !tpl[k].includes(b) && comboOk([...tpl[k], b])) options.push([...tpl[k], b])
        }
        for (const o of options) {
          if (o.join() === tpl[k].join()) continue
          const old = tpl[k]
          tpl[k] = o
          const s = score(days, tpl, pool, limit, weightOf)
          if (s > cur) { cur = s; improved = true } else tpl[k] = old
        }
      }
      if (!improved) break
    }
    const { at } = assign(days, tpl, pool, limit)
    pool.forEach((it, i) => {
      if (at[i] < 0) return
      const p = days[at[i]]
      p.items.push({ item: it, time: profiles.get(it.doctor_id)!.timeOn.get(p.dow) ?? null })
      placed.set(it, p)
      placedTotal++
    })
    days.forEach((p, k) => { p.bricks = tpl[k].filter((b) => p.items.some((x) => brickOf(x.item) === b)) })
    // the next visit can't come before 7 days after this one
    for (const [it, p] of placed) for (const nx of items) if (nx.doctor_id === it.doctor_id && nx.visit_no === it.visit_no + 1 && !placed.has(nx)) { nx.earliest = p.n + RULES.minGapDays; nx.prevDay = p.n }
  }

  // rescue: a doctor still out goes on a day of his brick, on a weekday he was seen on at least once
  const looseNote = new Set<Item>()
  const rescue = (days: DayPlan[], pool: Item[]) => {
    for (const it of pool) {
      if (placed.has(it) || placedTotal >= totalCap) continue
      const pr = profiles.get(it.doctor_id)!
      const b = brickOf(it)
      const near = (q: DayPlan) => {
        const t = pr.timeOn.get(q.dow)
        const ts = q.items.map((x) => x.time).filter((x): x is number => x !== null)
        if (t === undefined || ts.length === 0) return true
        return Math.max(t, ...ts) - Math.min(t, ...ts) <= rep.span + 60
      }
      const p = days.filter((q) => q.items.length < rep.dayCap && q.n >= it.earliest && pr.loose.has(q.dow) && b !== null && q.bricks.includes(b) && !q.items.some((x) => x.item.doctor_id === it.doctor_id) && near(q))
        .sort((x, y) => x.items.length - y.items.length)[0]
      if (!p) continue
      p.items.push({ item: it, time: pr.timeOn.get(p.dow) ?? null })
      placed.set(it, p)
      placedTotal++
      looseNote.add(it)
      for (const nx of items) if (nx.doctor_id === it.doctor_id && nx.visit_no === it.visit_no + 1 && !placed.has(nx)) { nx.earliest = p.n + RULES.minGapDays; nx.prevDay = p.n }
    }
  }

  const days1 = plans.filter((p) => p.wave === 1)
  const days2 = plans.filter((p) => p.wave === 2)
  // wave 1: first visits; doctors with the fewest possible days first
  const chancesOf = (it: Item, days: DayPlan[]) => days.filter((p) => fits(it, p)).length
  const w1 = items.filter((it) => it.wave === 1).sort((a, b) => chancesOf(a, days1) - chancesOf(b, days1))
  planWave(days1, w1, () => null, () => 1)
  rescue(days1, w1)
  // wave 2: first visits that did not fit (coverage), then second visits; the template mirrors wave 1 (same weekday)
  const late1 = w1.filter((it) => !placed.has(it))
  const mirror = (p: DayPlan) => {
    const twin = days1.filter((q) => q.dow === p.dow && q.bricks.length > 0).sort((a, b) => Math.abs(p.n - 14 - a.n) - Math.abs(p.n - 14 - b.n))[0]
    return twin ? twin.bricks[0] : null
  }
  const w2 = [...late1, ...items.filter((it) => it.visit_no === 2 || (it.wave === 2 && it.visit_no === (doneBy.get(it.doctor_id)?.length ?? 0) + 1))]
    .filter((it, i, a) => a.indexOf(it) === i)
    .sort((a, b) => a.visit_no - b.visit_no || chancesOf(a, days2) - chancesOf(b, days2))
  planWave(days2, w2, mirror, (it) => (it.visit_no === 1 ? 2 : 1))
  rescue(days2, w2)
  // 3rd visits (rare frequency 3): any day with room where the brick is planned
  for (const it of items) if (!placed.has(it) && it.visit_no >= 3 && placedTotal < totalCap) {
    const p = plans.find((q) => q.items.length < rep.dayCap && fits(it, q) && q.bricks.includes(brickOf(it) as number))
    if (p) { p.items.push({ item: it, time: profiles.get(it.doctor_id)!.timeOn.get(p.dow) ?? null }); placed.set(it, p); placedTotal++ }
  }

  // rows: order inside the day by usual time, start time = the first doctor's usual time
  const rows: PlanRow[] = []
  const daySummaries: PlanDaySummary[] = []
  for (const p of plans) {
    const list = [...p.items].sort((a, b) => (a.time ?? 9999) - (b.time ?? 9999))
    const times = list.map((x) => x.time).filter((t): t is number => t !== null)
    const usual = rep.startOn.get(p.dow)
    const start = times.length > 0 ? Math.floor(Math.min(...times) / 15) * 15 : usual !== undefined ? Math.floor(usual / 15) * 15 : null
    list.forEach((x, i) => {
      const pr = profiles.get(x.item.doctor_id)!
      const notes: string[] = []
      if (pr.source === 'none') notes.push('No visit history: the time is not exact, confirm with the doctor')
      else if (pr.source === 'other') notes.push('Weekday / time from another rep\'s visits')
      else if (pr.visits === 1) notes.push('Only one past visit: the time may not be exact')
      if (looseNote.has(x.item)) notes.push(`Seen only once on ${dowName(p.dow)}: confirm he is there`)
      const told = (inp.hints ?? []).some(([d, w, ok]) => d === x.item.doctor_id && w === p.dow && !ok)
      const unsure: Unsure | undefined = told && (pr.source === 'none' || looseNote.has(x.item)) ? 'told' : pr.source === 'none' ? 'no_history' : looseNote.has(x.item) ? 'once' : undefined
      rows.push({ ...(unsure ? { unsure } : {}), day: p.day, seq: i + 1, doctor_id: x.item.doctor_id, planned_time: start === null ? null : hhmm(start), fixed: pr.source === 'own' && pr.visits >= 2, visit_no: x.item.visit_no, note: notes.join('; ') || null })
    })
    daySummaries.push({ day: p.day, isodow: p.dow, wave: p.wave, start: start === null ? null : hhmm(start), last: times.length > 0 ? hhmm(Math.max(...times)) : null, bricks: p.bricks.map((b) => brickName(b) ?? ''), count: list.length })
  }

  // unplaced, with the reason
  const unplaced: Unplaced[] = []
  for (const it of items) if (!placed.has(it)) {
    const pr = profiles.get(it.doctor_id)!
    const wd = [...(pr.dows.size > 0 ? pr.dows : pr.loose)].map(dowName).join(', ')
    const prev = items.find((x) => x.doctor_id === it.doctor_id && x.visit_no === it.visit_no - 1)
    let reason: string
    if (prev && !placed.has(prev)) reason = 'The visit before it could not be placed'
    else if (pr.source === 'none') reason = plans.some((p) => pr.doc.brick_id !== null && p.bricks.includes(pr.doc.brick_id)) ? 'No visit history: the days of his brick are full' : 'No visit history and his brick is not planned on any day'
    else if (placedTotal >= totalCap) reason = 'The 120% workload limit is reached'
    else if (pr.dows.size > 0 && !plans.some((p) => pr.loose.has(p.dow))) reason = `Seen only on ${wd}: no open day on these weekdays`
    else if (!plans.some((p) => fits(it, p))) reason = `No open day on ${wd} 7+ days after the previous visit`
    else if (plans.filter((p) => fits(it, p)).every((p) => p.items.length >= rep.dayCap)) reason = `All his possible days are full (${rep.dayCap} a day)`
    else reason = `Seen only on ${wd}: those days are given to other bricks, and the rep never works his brick with them`
    unplaced.push({ doctor_id: it.doctor_id, name: pr.doc.name, brick: pr.doc.brick, visit_no: it.visit_no, reason })
  }

  const kpi = planKpi(inp, rows, midDay, target, allOpen.length)
  const goal = RULES.goal
  const listFreq = inp.doctors.reduce((a, d) => a + d.freq, 0)
  const neededPerDay = allOpen.length > 0 ? (goal * listFreq) / allOpen.length : 0
  if (neededPerDay > rep.dayCap) warnings.push(`PCF 90% needs ${neededPerDay.toFixed(1)} visits a day, above the day limit of ${rep.dayCap}.`)
  const summary: PlanSummary = {
    version: 2, target, openDays: allOpen.length, closedDays: inp.days.filter((d) => d.closed).map((d) => ({ day: d.day, reason: d.reason ?? 'closed' })),
    wave1Days, midDay, dayCap: rep.dayCap, totalCap: totalCap + inp.done.length, neededPerDay, kpi, targetsMet: goalsMet(kpi), days: daySummaries, unplaced,
    noHistory: [...profiles.values()].filter((p) => p.source === 'none').length, otherHistory: [...profiles.values()].filter((p) => p.source === 'other').length, warnings,
  }
  return { rows, summary, validation: validatePlan(inp, rows, rep, profiles, summary) }
}

const DOW_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const dowName = (w: number) => DOW_NAMES[w] ?? String(w)

/** The goals of a plan: Coverage and PCF at 90% or more. */
export const goalsMet = (k: PlanKpi) => k.covEnd >= RULES.goal && k.pcf >= RULES.goal

/** Expected KPIs of the plan, with the official formula (Ach CR not capped). */
export function planKpi(inp: PlannerInput, rows: PlanRow[], midDay: string | null, target: number, openDays: number): PlanKpi {
  const n = new Map<number, number>()
  const firstBy = new Set<number>()
  for (const [d, day] of inp.done) { n.set(d, (n.get(d) ?? 0) + 1); if (midDay && day <= midDay) firstBy.add(d) }
  for (const r of rows) { n.set(r.doctor_id, (n.get(r.doctor_id) ?? 0) + 1); if (midDay && r.day <= midDay) firstBy.add(r.doctor_id) }
  const list = inp.doctors
  const freqSum = list.reduce((a, d) => a + d.freq, 0)
  const covEnd = list.length ? list.filter((d) => (n.get(d.doctor_id) ?? 0) > 0).length / list.length : 0
  const covMid = list.length ? list.filter((d) => firstBy.has(d.doctor_id)).length / list.length : 0
  const pcf = freqSum ? list.reduce((a, d) => a + Math.min(n.get(d.doctor_id) ?? 0, d.freq), 0) / freqSum : 0
  const total = rows.length + inp.done.length
  const achCr = target > 0 && openDays > 0 ? total / (target * openDays) : 0
  return { listDoctors: list.length, freqSum, done: inp.done.length, planned: rows.length, covMid, covEnd, pcf, achCr, kpi: 0.5 * pcf + 0.35 * covEnd + 0.15 * achCr }
}

/** Independent checks of the hard rules. */
export function validatePlan(inp: PlannerInput, rows: PlanRow[], rep: RepProfile, profiles: Map<number, DoctorProfile>, s: PlanSummary): Validation {
  const failures: string[] = []
  const open = new Set(inp.days.filter((d) => !d.closed).map((d) => d.day))
  const byDay = new Map<string, PlanRow[]>()
  for (const r of rows) { const l = byDay.get(r.day) ?? []; l.push(r); byDay.set(r.day, l) }
  for (const [day, l] of byDay) {
    if (!open.has(day)) failures.push(`${day} is not an open PM day`)
    if (l.length > rep.dayCap) failures.push(`${day} has ${l.length} visits (limit ${rep.dayCap})`)
    const bricks = [...new Set(l.map((r) => profiles.get(r.doctor_id)?.doc.brick_id).filter((b): b is number => b !== null && b !== undefined))]
    if (bricks.length > 3) failures.push(`${day} has ${bricks.length} bricks`)
    if (bricks.length >= 2 && (rep.combos.get(comboKey(bricks)) ?? 0) < RULES.comboMin) failures.push(`${day} mixes bricks the rep never worked together`)
    if (new Set(l.map((r) => r.doctor_id)).size !== l.length) failures.push(`${day} has the same doctor twice`)
    for (const r of l) {
      const p = profiles.get(r.doctor_id)
      if (p && p.loose.size > 0 && !p.loose.has(isoDow(day))) failures.push(`${p.doc.name} on ${day}: he was never seen on this weekday`)
    }
  }
  if (rows.length + inp.done.length > s.totalCap) failures.push(`${rows.length + inp.done.length} visits are above the 120% limit (${s.totalCap})`)
  const per = new Map<number, number[]>()
  for (const [d, day] of inp.done) { const l = per.get(d) ?? []; l.push(dayNum(day)); per.set(d, l) }
  for (const r of rows) { const l = per.get(r.doctor_id) ?? []; l.push(dayNum(r.day)); per.set(r.doctor_id, l) }
  for (const [d, l] of per) {
    const p = profiles.get(d)
    if (!p) { failures.push(`Doctor #${d} is not on the list`); continue }
    if (l.length > p.doc.freq) failures.push(`${p.doc.name}: ${l.length} visits, frequency ${p.doc.freq}`)
    l.sort((a, b) => a - b)
    for (let i = 1; i < l.length; i++) if (l[i] - l[i - 1] < RULES.minGapDays) failures.push(`${p.doc.name}: visits ${l[i] - l[i - 1]} days apart`)
  }
  return { ok: failures.length === 0, failures }
}
