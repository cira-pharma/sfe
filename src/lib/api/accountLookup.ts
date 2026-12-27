import { supabase } from '../supabase'
import { fetchAll } from './core'
import { lookup } from './lists'
import type { ListAccount } from '../../features/accountLookup/lookupMath'

const CHUNK = 150 // ids per request (PostgREST URL limit)
const PARALLEL = 4

/** Run `fn` on chunks of `ids`, a few at a time. */
async function inChunks<I, T>(ids: I[], fn: (chunk: I[]) => Promise<T[]>): Promise<T[]> {
  const chunks: I[][] = []
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK))
  const out: T[] = []
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    for (const rows of await Promise.all(chunks.slice(i, i + PARALLEL).map(fn))) out.push(...rows)
  }
  return out
}

interface Doc { id: number; account_id: string; account_type_id: number; account_name: string | null }
interface Listed { doctor_id: number; line_id: number; territory_id: number }
interface OrgRow { territory_id: number; rep_id: number | null; manager_id: number | null }

/** Is there a Target List for this month at all? */
export async function hasTargetList(month: string): Promise<boolean> {
  const { data, error } = await supabase.from('list_snapshot').select('doctor_id').eq('month', month).limit(1)
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

/** The month's Target List accounts with these IDs (every line and type), with the rep and manager of their territory that month. */
export async function fetchListAccounts(month: string, accountIds: string[]): Promise<ListAccount[]> {
  const ids = [...new Set(accountIds)]
  if (ids.length === 0) return []
  const [docs, org, lines, types, territories] = await Promise.all([
    inChunks(ids, (c) => fetchAll<Doc>('doctors', 'id,account_id,account_type_id,account_name', ['id'], (q) => q.in('account_id', c))),
    fetchAll<OrgRow>('v_org_month', 'territory_id,rep_id,manager_id', ['territory_id'], (q) => q.eq('month', month)),
    fetchAll<{ id: number; name: string }>('lines', 'id,name', ['id']),
    fetchAll<{ id: number; name: string }>('account_types', 'id,name', ['id']),
    fetchAll<{ id: number; name: string }>('territories', 'id,name', ['id']),
  ])
  const [listed, reps, managers] = await Promise.all([
    inChunks(docs.map((d) => d.id), (c) => fetchAll<Listed>('list_snapshot', 'doctor_id,line_id,territory_id', ['doctor_id'], (q) => q.eq('month', month).in('doctor_id', c))),
    lookup<{ id: number; name: string }>('reps', 'id,name', org.flatMap((o) => (o.rep_id === null ? [] : [o.rep_id]))),
    lookup<{ id: number; name: string }>('v_manager_names', 'id,name', org.flatMap((o) => (o.manager_id === null ? [] : [o.manager_id]))),
  ])
  const docOf = new Map(docs.map((d) => [d.id, d]))
  const orgOf = new Map(org.map((o) => [o.territory_id, o]))
  const nameOf = (rows: { id: number; name: string }[]) => new Map(rows.map((r) => [r.id, r.name]))
  const [lineName, typeName, terrName] = [nameOf(lines), nameOf(types), nameOf(territories)]
  // an account has one row per doctor: keep one per line and territory
  const out = new Map<string, ListAccount>()
  for (const l of listed) {
    const d = docOf.get(l.doctor_id)
    if (!d) continue
    const key = `${l.line_id}|${d.account_type_id}|${d.account_id}|${l.territory_id}`
    if (out.has(key)) continue
    const o = orgOf.get(l.territory_id)
    out.set(key, {
      line: lineName.get(l.line_id) ?? '', accountId: d.account_id, type: typeName.get(d.account_type_id) ?? '', name: d.account_name ?? '',
      territory: terrName.get(l.territory_id) ?? '',
      rep: o?.rep_id == null ? null : reps.get(o.rep_id)?.name ?? null,
      manager: o?.manager_id == null ? null : managers.get(o.manager_id)?.name ?? null,
    })
  }
  return [...out.values()]
}
