import { rpc } from '../../../lib/api/core'
import { supabase } from '../../../lib/supabase'
import { RELINK_LINES } from '../relink'
import { monthsBetween } from './rawVisitsParse'

/** Visit ids per Edge Function call (it stops itself at its time budget and answers with `next`). */
const PER_CALL = 150
const SAVE_CHUNK = 300

interface Detail { id: number; account_id: string | null; doctor_id: string | null; visit_time: string | null; error?: string }
interface DetailReply { details: Detail[]; next: number | null }
interface LoadResult { received: number; visit_rows_linked: number; ids_not_in_doctors_table: number; months: string[] }

export interface IdsProgress { done: number; total: number; phase: string }
export interface IdsOutcome { pending: number; read: number; failed: number; withoutIds: number; notInDoctors: number; rowsLinked: number; firstError: string | null }

async function callDetail(ids: number[], start: number): Promise<DetailReply> {
  const { data, error } = await supabase.functions.invoke('crm-pull', { body: { ids, start } })
  if (error) {
    let msg = error.message
    const ctx = (error as { context?: Response }).context
    if (ctx && typeof ctx.json === 'function') {
      try { const j = await ctx.json() as { error?: string }; if (j?.error) msg = j.error } catch { /* generic message */ }
    }
    throw new Error(msg)
  }
  return data as DetailReply
}

/**
 * Reads Account ID / Doctor ID of each visit from its CRM detail page and stores them (crm_visit_ids).
 * Saved as it goes, so a cancel or a failure keeps what was already read; running it again continues with the rest.
 * The caller links the visits afterwards (link_visits).
 */
export async function readCrmIds(from: string, to: string, onlyUnlinked: boolean, onProgress: (p: IdsProgress) => void, signal?: AbortSignal): Promise<IdsOutcome> {
  const out: IdsOutcome = { pending: 0, read: 0, failed: 0, withoutIds: 0, notInDoctors: 0, rowsLinked: 0, firstError: null }
  onProgress({ done: 0, total: 0, phase: 'Finding visits that need IDs' })
  const ids = (await rpc<number[] | null>('pending_crm_ids', { p_from: from, p_to: to, p_only_unlinked: onlyUnlinked })) ?? []
  out.pending = ids.length
  for (let base = 0; base < ids.length; base += PER_CALL) {
    const batch = ids.slice(base, base + PER_CALL)
    let start = 0
    while (start < batch.length) {
      if (signal?.aborted) throw new Error('Cancelled')
      onProgress({ done: base + start, total: ids.length, phase: 'Reading IDs from the CRM' })
      const reply = await callDetail(batch, start)
      const good: { visit_id: number; account_id: string; doctor_id: string; visit_time: string | null }[] = []
      for (const d of reply.details) {
        if (d.error) { out.failed++; out.firstError ??= d.error } else if (d.account_id && d.doctor_id) good.push({ visit_id: d.id, account_id: d.account_id, doctor_id: d.doctor_id, visit_time: d.visit_time }); else out.withoutIds++
      }
      for (let i = 0; i < good.length; i += SAVE_CHUNK) {
        const r = await rpc<LoadResult>('load_crm_visit_ids', { p_rows: good.slice(i, i + SAVE_CHUNK) })
        out.read += r.received; out.rowsLinked += r.visit_rows_linked; out.notInDoctors += r.ids_not_in_doctors_table
      }
      if (reply.next === null) break
      if (reply.next <= start) throw new Error('The CRM function made no progress; try a shorter range.')
      start = reply.next
    }
  }
  return out
}

/** The "Fetch IDs" button: reads the missing IDs of a period, then links and refreshes its months (also after a cancel or a failure). */
export async function fetchCrmIds(from: string, to: string, onlyUnlinked: boolean, onProgress: (p: IdsProgress) => void, signal?: AbortSignal): Promise<IdsOutcome> {
  const months = monthsBetween(from, to)
  const link = async () => { for (const m of months) for (const line of RELINK_LINES) await rpc('link_visits', { p_month: m, p_line: line, p_apply: true }) }
  onProgress({ done: 0, total: 0, phase: 'Linking the certain visits' })
  await link() // marks which visits need an ID
  try {
    return await readCrmIds(from, to, onlyUnlinked, onProgress, signal)
  } finally {
    onProgress({ done: 0, total: 0, phase: 'Applying IDs and refreshing' })
    await link()
    for (const m of months) {
      await rpc('process_visits_month', { p_month: m })
      await rpc('refresh_month', { p_month: m })
      await rpc('refresh_joint_days', { p_month: m })
      await rpc('refresh_manager_cover', { p_month: m })
    }
  }
}
