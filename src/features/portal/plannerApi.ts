import { supabase } from '../../lib/supabase'
import { parsePlannerInputs } from '../../lib/api/planner'
import type { PlanKpi, PlannerInput, PlanRow, PlanSummary } from '../planner/engine'
import type { EditItem } from '../planner/editPlan'

export interface SavedRepPlan { status: 'draft' | 'approved'; saved_at: string; items: EditItem[] | null; rows: { doctor_id: number; day: string }[] }
export interface PlannerOpen { inputs: PlannerInput; daysOff: string[]; closedDoctors: number[]; plan: SavedRepPlan | null }
interface RawOpen { from: string | null; inputs: Record<string, unknown>; days_off: string[]; hints: [number, number, boolean][]; closed_doctors: number[]; plan: SavedRepPlan | null }

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data as T
}

/** `inputs.fromDay`: the day after the last uploaded visits when the month has started; the visits before it are in `inputs.done`. */
export async function openPlanner(month: string): Promise<PlannerOpen> {
  const j = await rpc<RawOpen>('portal_planner_open', { p_month: month })
  return { inputs: { ...parsePlannerInputs(j.inputs, month, j.from), hints: j.hints }, daysOff: j.days_off, closedDoctors: j.closed_doctors, plan: j.plan }
}

export const setDayOff = (day: string, off: boolean) => rpc<void>('portal_planner_day_off', { p_day: day, p_off: off })

/** Returns the expected KPIs as the server counted them. */
export const saveRepPlan = (month: string, items: (EditItem & { new_weekday: boolean })[], system: PlanKpi, summary: PlanSummary, rows: PlanRow[]) =>
  rpc<PlanKpi>('portal_planner_save', { p_month: month, p_items: items, p_system_kpi: system, p_summary: summary, p_rows: rows })
