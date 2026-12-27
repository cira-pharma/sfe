import { supabase } from '../supabase'
import type { OtherVisit, PlanDoctor, PlannerInput, PlanRow, PlanSummary, Visit } from '../../features/planner/engine'
import { fetchAll, rpc } from './core'

type Raw = Record<string, unknown>
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v))
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** planner_inputs (117_planner_v2.sql): list, open days, the rep's own history, other reps' history, visits done (re-plan). */
export async function fetchPlannerInputs(rep: number, month: string, fromDay: string | null = null): Promise<PlannerInput> {
  const from = fromDay && fromDay > month ? fromDay : null
  return parsePlannerInputs(await rpc<Raw | null>('planner_inputs', { p_rep: rep, p_month: month, p_from: from }), month, from)
}

/** The planner_inputs JSON as the engine's input (also used by the Rep Portal). */
export function parsePlannerInputs(raw: Raw | null, month: string, from: string | null): PlannerInput {
  const j = raw ?? {}
  const rr = j.rep as Raw | null | undefined
  return {
    rep: rr ? { id: Number(rr.id), name: String(rr.name ?? ''), code: String(rr.code ?? '') } : null,
    month: String(j.month ?? month).slice(0, 10), list_month: str(j.list_month), box_id: num(j.box_id), daily_target: num(j.daily_target),
    days: (arr(j.days) as Raw[]).map((d) => ({ day: String(d.day).slice(0, 10), isodow: Number(d.isodow), closed: d.closed === true, reason: str(d.reason) })),
    doctors: (arr(j.doctors) as Raw[]).map((d) => ({
      doctor_id: Number(d.doctor_id), name: String(d.name ?? ''), account: str(d.account), account_type: str(d.account_type), freq: Number(d.freq ?? 0),
      brick_id: num(d.brick_id), brick: str(d.brick), lat: num(d.lat), lng: num(d.lng),
    })),
    own: (arr(j.own) as unknown[][]).map((r): Visit => [Number(r[0]), String(r[1]).slice(0, 10), num(r[2]), num(r[3])]),
    other: (arr(j.other) as unknown[][]).map((r): OtherVisit => [Number(r[0]), String(r[1]).slice(0, 10), num(r[2])]),
    done: (arr(j.done) as unknown[][]).map((r): [number, string] => [Number(r[0]), String(r[1]).slice(0, 10)]),
    bricks: (j.bricks && typeof j.bricks === 'object' ? j.bricks : {}) as Record<string, string>,
    fromDay: from,
  }
}

export interface PlanRequest { id: number; day: string; kind: 'activity' | 'training' | 'other'; shift: 'AM' | 'PM' | 'FULL'; note: string | null }

export async function fetchPlanRequests(rep: number, month: string): Promise<PlanRequest[]> {
  const rows = await fetchAll<Raw>('plan_requests', 'id,day,kind,shift,note', ['day', 'id'], (q) => q.eq('rep_id', rep).eq('month', month))
  return rows.map((r) => ({ id: Number(r.id), day: String(r.day).slice(0, 10), kind: r.kind as PlanRequest['kind'], shift: r.shift as PlanRequest['shift'], note: str(r.note) }))
}

export async function addPlanRequest(rep: number, month: string, r: Omit<PlanRequest, 'id'>): Promise<void> {
  const { error } = await supabase.from('plan_requests').insert({ rep_id: rep, month, day: r.day, kind: r.kind, shift: r.shift, note: r.note })
  if (error) throw new Error(error.code === '23505' ? 'This request already exists for that day.' : error.message)
}

export async function deletePlanRequest(id: number): Promise<void> {
  const { error } = await supabase.from('plan_requests').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

export interface SavedPlan { id: number; status: 'draft' | 'approved'; summary: PlanSummary | null; generated_at: string; rows: PlanRow[] }

/** monthly_plans + monthly_plan_days of a rep and month (null when none is saved). A plan saved by the old planner (v1) loads without a summary. */
export async function fetchSavedPlan(rep: number, month: string): Promise<SavedPlan | null> {
  const heads = await fetchAll<Raw>('monthly_plans', 'id,status,summary,generated_at', ['id'], (q) => q.eq('rep_id', rep).eq('month', month))
  if (heads.length === 0) return null
  const h = heads[0]
  const id = Number(h.id)
  const days = await fetchAll<Raw>('monthly_plan_days', 'day,seq,doctor_id,planned_time,fixed,visit_no,note', ['day', 'seq'], (q) => q.eq('plan_id', id))
  const sum = h.summary as Raw | null
  const summary = sum && sum.version === 2 ? (sum as unknown as PlanSummary) : null
  const rows = days.map((d): PlanRow => ({
    day: String(d.day).slice(0, 10), seq: Number(d.seq), doctor_id: Number(d.doctor_id), planned_time: d.planned_time ? String(d.planned_time).slice(0, 5) : null,
    fixed: d.fixed === true, visit_no: Number(d.visit_no ?? 1), note: str(d.note),
  }))
  return { id, status: h.status === 'approved' ? 'approved' : 'draft', summary, generated_at: String(h.generated_at ?? ''), rows: withDone(summary, rows) }
}

/** A rep's plan for a month in progress: the days before `fromDay` show the visits he really made. */
function withDone(summary: PlanSummary | null, rows: PlanRow[]): PlanRow[] {
  const from = summary?.fromDay
  if (!from) return rows
  const perDay = new Map<string, number>()
  const perDoctor = new Map<number, number>()
  const next = <K,>(m: Map<K, number>, k: K) => { const n = (m.get(k) ?? 0) + 1; m.set(k, n); return n }
  const done = (summary.done ?? []).map(([doctor_id, day]): PlanRow => ({
    day, seq: next(perDay, day), doctor_id, planned_time: null, fixed: true, visit_no: next(perDoctor, doctor_id), note: 'Done',
  }))
  return [...done, ...rows.filter((r) => r.day >= from)]
}

/** Name, account, brick and frequency of a saved plan's doctors, from the rep's latest list of the month or before (no visit history is read). */
export async function fetchPlanDoctors(rep: number, month: string, doctorIds: number[]): Promise<PlanDoctor[]> {
  const ids = [...new Set(doctorIds)]
  const out = new Map<number, PlanDoctor>()
  for (let i = 0; i < ids.length; i += 150) {
    const rows = await fetchAll<Raw>('list_snapshot', 'doctor_id,month,freq,doctors(doctor_name,account_name),bricks(name)', ['month', 'doctor_id'],
      (q) => q.eq('rep_id', rep).lte('month', month).in('doctor_id', ids.slice(i, i + 150)))
    // Oldest month first, so the latest list wins.
    for (const r of rows) {
      const d = r.doctors as Raw | null
      const id = Number(r.doctor_id)
      out.set(id, { doctor_id: id, name: str(d?.doctor_name) ?? `Doctor #${id}`, account: str(d?.account_name), freq: Number(r.freq ?? 0), brick: str((r.bricks as Raw | null)?.name) })
    }
  }
  return [...out.values()]
}

/** save_plan: returns the plan id, or null when the month's plan is already approved. */
export async function savePlan(rep: number, month: string, summary: PlanSummary, rows: PlanRow[]): Promise<number | null> {
  const id = await rpc<number | null>('save_plan', { p_rep: rep, p_month: month, p_params: { version: 2 }, p_summary: summary, p_rows: rows })
  return id === null || id === undefined ? null : Number(id)
}

export async function approvePlan(plan: number): Promise<void> {
  await rpc('approve_plan', { p_plan: plan })
}

export interface PlanRep { rep_id: number; name: string; code: string; line_id: number | null; line_name: string; manager_id: number | null; manager_name: string }

/** The reps that have a territory in the month, with their line and direct manager. */
export async function fetchPlanReps(month: string): Promise<PlanRep[]> {
  const [org, reps, lines, managers] = await Promise.all([
    fetchAll<Raw>('v_org_month', 'territory_id,rep_id,line_id,manager_id', ['territory_id'], (q) => q.eq('month', month)),
    fetchAll<Raw>('reps', 'id,code,name', ['id']),
    fetchAll<Raw>('lines', 'id,name', ['id']),
    fetchAll<Raw>('v_manager_names', 'id,name', ['id']),
  ])
  const repMap = new Map(reps.map((r) => [Number(r.id), r]))
  const lineMap = new Map(lines.map((l) => [Number(l.id), String(l.name)]))
  const mgrMap = new Map(managers.map((m) => [Number(m.id), String(m.name)]))
  const out = new Map<number, PlanRep>()
  for (const o of org) {
    const id = num(o.rep_id)
    if (id === null || out.has(id)) continue
    const r = repMap.get(id)
    if (!r) continue
    const lineId = num(o.line_id)
    const mgr = num(o.manager_id)
    out.set(id, { rep_id: id, name: String(r.name), code: String(r.code), line_id: lineId, line_name: lineId === null ? '' : lineMap.get(lineId) ?? '', manager_id: mgr, manager_name: mgr === null ? '' : mgrMap.get(mgr) ?? '' })
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/* ---------------- Rep Portal planner: the reps' saved plans (121_planner_all_reps.sql) ---------------- */
export interface RepPlan { rep_id: number; name: string; code: string; status: string | null; system_visits: number | null; kept: number | null; moved: number | null; placed: number | null; removed: number | null; system_kpi: number | null; plan_kpi: number | null; due: number | null; done_on_day: number | null; actual_kpi: number | null }

export async function fetchRepPlans(month: string): Promise<RepPlan[]> {
  const rows = (await rpc<Raw[] | null>('portal_planner_report', { p_month: month })) ?? []
  return rows.map((r) => ({
    rep_id: Number(r.rep_id), name: String(r.name), code: String(r.code), status: str(r.status), system_visits: num(r.system_visits), kept: num(r.kept), moved: num(r.moved),
    placed: num(r.placed), removed: num(r.removed), system_kpi: num(r.system_kpi), plan_kpi: num(r.plan_kpi), due: num(r.due), done_on_day: num(r.done_on_day), actual_kpi: num(r.actual_kpi),
  }))
}
