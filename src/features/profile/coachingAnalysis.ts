/**
 * Coaching skills analysis of one rep: level against the company and the team, change over time, a status per skill and
 * rule-based recommendations. Pure, no runtime imports: also run by scripts/profile360.test.mjs.
 */

export interface CoachVisit { visit_date: string | null; month: string; evaluator: string | null; eval_group: string; avg_score: number | null; scores: Record<string, number> }
export interface SkillAvg { code: string; name: string; sort: number; company: number | null; team: number | null }

/** A skill is a priority / strength when it is this far under / over the company average. */
export const GAP_POINTS = 0.15
/** A change smaller than this between the first and the last coached months is "steady". */
export const MOVE_POINTS = 0.2
/** Months at each end that are compared. */
export const EDGE_MONTHS = 3

export type SkillStatus = 'priority' | 'on_par' | 'strength'
export type SkillMove = 'up' | 'down' | 'steady'
export interface SkillView {
  code: string; name: string; score: number; n: number
  company: number | null; team: number | null; gap: number | null
  early: number | null; recent: number | null; change: number | null; move: SkillMove
  status: SkillStatus
  /** Average per month of `months`; null = not coached that month. */
  monthly: (number | null)[]
}

const mean = (v: number[]): number | null => (v.length > 0 ? v.reduce((a, b) => a + b, 0) / v.length : null)
const r2 = (v: number | null): number | null => (v === null ? null : Math.round(v * 100) / 100)

const SHORT: Record<string, string> = {
  Q1: 'Competitor knowledge', Q2: 'Customer (HCP) knowledge', Q3: 'Pharmacy feedback', Q4: 'Pre-call planning', Q5: 'Open', Q6: 'Probe', Q7: 'Deliver and handle objections',
  Q8: 'Close', Q9: 'Follow up and continuity', Q10: 'Visual aids and samples', Q11: 'Customer interaction', Q12: 'Adapts to customers', Q13: 'Discipline', Q14: 'Time and territory', Q15: 'Product knowledge',
}
/** Short label of a questionnaire skill (the full name when it is not one of the 15). */
export const shortSkill = (code: string, name: string): string => SHORT[code] ?? name

export const coachedMonths = (visits: CoachVisit[]): string[] => [...new Set(visits.map((v) => v.month))].sort()

/** Average visit score per month, null when not coached. */
export const monthlyAvg = (visits: CoachVisit[], months: string[]): (number | null)[] =>
  months.map((m) => r2(mean(visits.filter((v) => v.month === m).flatMap((v) => (v.avg_score === null ? [] : [v.avg_score])))))

/** First and last coached months to compare: up to three each, never overlapping. null with a single coached month. */
export function edgeMonths(months: string[]): { early: string[]; recent: string[] } | null {
  const k = Math.min(EDGE_MONTHS, Math.floor(months.length / 2))
  return k === 0 ? null : { early: months.slice(0, k), recent: months.slice(-k) }
}

export function skillViews(visits: CoachVisit[], catalog: SkillAvg[], months: string[]): SkillView[] {
  const edges = edgeMonths(coachedMonths(visits))
  const avg = (code: string, ms?: string[]) => mean(visits.filter((v) => !ms || ms.includes(v.month)).flatMap((v) => (v.scores[code] === undefined ? [] : [v.scores[code]])))
  return catalog.flatMap((c) => {
    const score = avg(c.code)
    if (score === null) return []
    const early = edges ? avg(c.code, edges.early) : null
    const recent = edges ? avg(c.code, edges.recent) : null
    const change = early === null || recent === null ? null : recent - early
    const gap = c.company === null ? null : score - c.company
    const near = (v: number) => Math.round(v * 100) / 100
    return [{
      code: c.code, name: shortSkill(c.code, c.name), score, n: visits.filter((v) => v.scores[c.code] !== undefined).length,
      company: c.company, team: c.team, gap, early, recent, change,
      move: change === null ? 'steady' as const : near(change) >= MOVE_POINTS ? 'up' as const : near(change) <= -MOVE_POINTS ? 'down' as const : 'steady' as const,
      status: gap === null ? 'on_par' as const : near(gap) <= -GAP_POINTS ? 'priority' as const : near(gap) >= GAP_POINTS ? 'strength' as const : 'on_par' as const,
      monthly: months.map((m) => r2(avg(c.code, [m]))),
    }]
  }).sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
}

/* ------------------------------------ skill groups ------------------------------------ */
export const GROUPS: { id: string; name: string; codes: string[] }[] = [
  { id: 'knowledge', name: 'Knowledge', codes: ['Q1', 'Q2', 'Q15'] },
  { id: 'planning', name: 'Planning and discipline', codes: ['Q4', 'Q13', 'Q14'] },
  { id: 'selling', name: 'Selling steps', codes: ['Q5', 'Q6', 'Q7', 'Q8', 'Q9'] },
  { id: 'customer', name: 'Customer handling', codes: ['Q3', 'Q10', 'Q11', 'Q12'] },
]
export interface GroupView { id: string; name: string; score: number; company: number | null; gap: number | null }
/** Average of the skills of each group; the company figure uses the same skills. */
export function groupViews(skills: SkillView[]): GroupView[] {
  return GROUPS.flatMap((g) => {
    const s = skills.filter((x) => g.codes.includes(x.code))
    const score = mean(s.map((x) => x.score))
    if (score === null) return []
    const company = s.every((x) => x.company !== null) ? mean(s.map((x) => x.company as number)) : null
    return [{ id: g.id, name: g.name, score, company, gap: company === null ? null : score - company }]
  })
}

/* ------------------------------------ summary ------------------------------------ */
export interface CoachSummary {
  visits: number; months: number; avg: number | null; early: number | null; recent: number | null; change: number | null
  training: { n: number; avg: number | null }; manager: { n: number; avg: number | null }
  lastVisit: string | null
}
export function coachSummary(visits: CoachVisit[]): CoachSummary {
  const val = (f: (v: CoachVisit) => boolean) => mean(visits.filter(f).flatMap((v) => (v.avg_score === null ? [] : [v.avg_score])))
  const isTr = (v: CoachVisit) => v.eval_group.toUpperCase().startsWith('TRAIN')
  const ms = coachedMonths(visits)
  const e = edgeMonths(ms)
  const early = e ? val((v) => e.early.includes(v.month)) : null
  const recent = e ? val((v) => e.recent.includes(v.month)) : null
  return {
    visits: visits.length, months: ms.length, avg: val(() => true), early, recent, change: early === null || recent === null ? null : recent - early,
    training: { n: visits.filter(isTr).length, avg: val(isTr) }, manager: { n: visits.filter((v) => !isTr(v)).length, avg: val((v) => !isTr(v)) },
    lastVisit: visits.map((v) => v.visit_date).filter((d): d is string => d !== null).sort().pop() ?? null,
  }
}

const f2 = (v: number) => v.toFixed(2)
const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

export interface Finding { tone: 'good' | 'bad' | 'info'; text: string }
/** Difference of two scores as shown (both rounded to 2 decimals first), so the text always adds up. */
export const gap2 = (a: number, b: number): number => (Math.round(a * 100) - Math.round(b * 100)) / 100

/** Plain-English reading of the scores: level, direction, strongest and weakest areas. */
export function findings(sum: CoachSummary, skills: SkillView[], groups: GroupView[], company: number | null): Finding[] {
  const out: Finding[] = []
  if (sum.avg === null || skills.length === 0) return out
  if (company !== null) {
    const g = gap2(sum.avg, company)
    out.push(g === 0 ? { tone: 'info', text: `The average score is ${f2(sum.avg)}, the same as the company.` }
      : { tone: g > 0 ? 'good' : 'bad', text: `The average score is ${f2(sum.avg)}, ${f2(Math.abs(g))} ${g > 0 ? 'above' : 'below'} the company average of ${f2(company)}.` })
  }
  if (sum.change !== null && sum.early !== null && sum.recent !== null) {
    const up = Math.round(sum.change * 100) / 100
    out.push({ tone: up >= MOVE_POINTS ? 'good' : up <= -MOVE_POINTS ? 'bad' : 'info', text: `The score moved from ${f2(sum.early)} in the first coached months to ${f2(sum.recent)} in the latest ones (${signed(up)}).` })
  }
  const weak = [...skills].slice(0, 3)
  out.push({ tone: 'bad', text: `The lowest skills are ${list(weak.map((s) => `${s.name} (${f2(s.score)})`))}.` })
  const best = [...skills].sort((a, b) => b.score - a.score).slice(0, 3)
  out.push({ tone: 'good', text: `The highest skills are ${list(best.map((s) => `${s.name} (${f2(s.score)})`))}.` })
  const wg = groups.filter((g) => g.gap !== null).sort((a, b) => (a.gap as number) - (b.gap as number))[0]
  if (wg && (wg.gap as number) < -0.005) out.push({ tone: 'bad', text: `The area furthest under the company is ${wg.name}: ${f2(wg.score)} against ${f2(wg.company as number)}.` })
  const down = skills.filter((s) => s.move === 'down')
  if (down.length > 0) out.push({ tone: 'bad', text: `${list(down.map((s) => s.name))} went down during the year.` })
  return out
}

/* ------------------------------------ recommendations ------------------------------------ */
const ADVICE: Record<string, { action: string; check: string }> = {
  Q1: { action: 'Prepare a one-page comparison of our products and the two main competitors, and review it with the manager.', check: 'The rep answers a competitor question from a doctor with one clear difference.' },
  Q2: { action: 'Write the speciality, patient type and last discussion of each doctor before the visit.', check: 'The rep can say what each doctor of the day prescribes and why.' },
  Q3: { action: 'Visit the nearest pharmacy before the clinic and note stock and prescriptions of our products.', check: 'The rep uses one pharmacy fact in the call.' },
  Q4: { action: 'Set one written objective per doctor before the day starts.', check: 'The manager reads the objectives before the joint visit and compares them with the result.' },
  Q5: { action: 'Practise a 20-second opening linked to a patient type or the previous visit.', check: 'The doctor is engaged in the first half minute, without a general introduction.' },
  Q6: { action: 'Prepare three open questions per product and role-play them with the manager before the joint visit.', check: 'The rep asks at least two open questions before presenting the product.' },
  Q7: { action: 'List the five most frequent objections and practise the answer: listen, clarify, answer, confirm.', check: 'The rep confirms that the doctor accepts the answer before moving on.' },
  Q8: { action: 'End each call with a specific request: which patient, which product, how many cases.', check: 'Each joint call ends with a clear commitment from the doctor.' },
  Q9: { action: 'Record the commitment of each visit and open the next one with it.', check: 'The next visit starts from what was agreed in the previous one.' },
  Q10: { action: 'Choose one page of the visual aid per message, and give the sample at the close.', check: 'The visual aid is open while the main message is given.' },
  Q11: { action: 'Practise listening: let the doctor finish, repeat the point, then answer.', check: 'The doctor speaks for a good part of the call.' },
  Q12: { action: 'Prepare a short and a long version of the message, and choose by the time and style of the doctor.', check: 'The rep changes the message between two different doctors on the same day.' },
  Q13: { action: 'Agree on start time, appearance and reporting rules, and review them weekly.', check: 'Visits are recorded on time and no working day is missing.' },
  Q14: { action: 'Plan the week by area, with the doctors who need more visits first.', check: 'The plan of the week is followed and the travel between visits is short.' },
  Q15: { action: 'Review the product file and take a short quiz with the Field Trainer.', check: 'The rep explains the mechanism, dose and main benefit without notes.' },
}

export interface Recommendation { id: string; title: string; why: string; action: string; check: string | null }

/** Up to three skills to work on: priorities first (largest gap), then falling skills, then simply the lowest score. */
export function focusSkills(skills: SkillView[], max = 3): SkillView[] {
  const pr = skills.filter((s) => s.status === 'priority').sort((a, b) => (a.gap as number) - (b.gap as number))
  const down = skills.filter((s) => s.move === 'down' && s.status !== 'priority')
  const out = [...pr, ...down].slice(0, max)
  return out.length > 0 ? out : skills.slice(0, 1)
}

export function recommendations(sum: CoachSummary, skills: SkillView[]): Recommendation[] {
  const out: Recommendation[] = focusSkills(skills).map((s) => {
    const a = ADVICE[s.code] ?? { action: 'Agree on one exercise for this skill and repeat it in the next joint visits.', check: '' }
    const parts = [`Score ${f2(s.score)}${s.company !== null ? ` against ${f2(s.company)} for the company` : ''}.`]
    if (s.change !== null) parts.push(s.move === 'up' ? `It is improving (${signed(s.change)}), keep going.` : s.move === 'down' ? `It is going down (${signed(s.change)}).` : `It has hardly moved during the year (${signed(s.change)}).`)
    return { id: s.code, title: s.name, why: parts.join(' '), action: a.action, check: a.check || null }
  })
  const stuck = skills.filter((s) => s.status === 'priority' && s.move !== 'up' && s.n >= 8)
  if (stuck.length > 0) out.push({
    id: 'method', title: 'Change the coaching method', why: `${list(stuck.map((s) => s.name))} stayed under the company average after ${Math.min(...stuck.map((s) => s.n))} evaluations or more.`,
    action: 'Add role play with the Field Trainer, and focus each joint visit on one skill instead of all fifteen.', check: 'The skill rises by 0.2 or more in the next three coached months.',
  })
  const { training: t, manager: m } = sum
  if (t.avg !== null && m.avg !== null && Math.abs(t.avg - m.avg) >= 0.5) out.push({
    id: 'align', title: 'Align the evaluators', why: `Training scores ${f2(t.avg)} (${t.n} visit${t.n === 1 ? '' : 's'}) and the manager scores ${f2(m.avg)} (${m.n}).`,
    action: 'Do one joint visit with the manager and the Field Trainer, score it separately, then compare.', check: 'The two scores are within 0.5.',
  })
  if (t.n === 0 && sum.visits > 0) out.push({
    id: 'trainer', title: 'Add a Field Trainer visit', why: 'All the evaluations come from the manager, so there is no second opinion.', action: 'Plan one Field Trainer visit in the coming month.', check: null,
  })
  return out
}
