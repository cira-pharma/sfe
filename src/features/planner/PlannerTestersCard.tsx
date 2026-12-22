import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button'
import { Card } from '../../components/ui/misc'
import { useAsync } from '../dashboard/useAsync'
import { addPlannerTester, fetchPlannerTesters, removePlannerTester, type PlanRep } from '../../lib/api/planner'

const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(1)}%`)
const share = (a: number | null, b: number | null) => (a === null || !b ? '–' : `${Math.round((a / b) * 100)}%`)

/** The reps who can use the planner in the Rep Portal, and how their plans compare with the system's plan and with their real visits. */
export default function PlannerTestersCard({ reps }: { reps: PlanRep[] }) {
  const q = useAsync('planner:testers', fetchPlannerTesters)
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const rows = q.data ?? []
  const testers = new Set(rows.map((r) => r.rep_id))
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try { await fn(); setPick(''); q.reload() } catch (e) { toast.error(e instanceof Error ? e.message : 'Failed') } finally { setBusy(false) }
  }
  return (
    <Card className="p-4">
      <h2 className="text-base font-semibold">Rep Portal planner: test reps ({testers.size})</h2>
      <p className="mt-1 text-xs text-muted-foreground">These reps see "My plan" in the Rep Portal and make their own plan. Their saved plan opens here as a draft for you to approve.</p>
      {q.error ? <p className="mt-3 text-sm text-danger">The test reps could not be loaded: {q.error}</p> : (
        <>
          <div className="mt-3 flex flex-wrap gap-2">
            <select aria-label="Rep to add" className="h-9 min-w-56 rounded-control border bg-card px-2 text-sm" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a rep</option>
              {reps.filter((r) => !testers.has(r.rep_id)).map((r) => <option key={r.rep_id} value={r.rep_id}>{r.name} · {r.code} · {r.line_name}</option>)}
            </select>
            <Button disabled={busy || pick === ''} onClick={() => void run(() => addPlannerTester(Number(pick)))}><Plus className="h-4 w-4" aria-hidden /> Add</Button>
          </div>
          {rows.length > 0 && (
            <div className="mt-3 overflow-x-auto">
              <table className="tnum w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>{['Rep', 'Month', 'Status', 'Kept as the system planned', 'Moved', 'Placed', 'Removed', 'System KPI', 'Rep plan KPI', 'Visited on the planned day', 'Actual KPI', ''].map((h) => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.rep_id}-${r.month}`} className="border-t">
                      <td className="px-2 py-1.5 font-medium">{r.name} <span className="text-xs text-muted-foreground">{r.code}</span></td>
                      <td className="px-2">{r.month?.slice(0, 7) ?? 'No plan yet'}</td>
                      <td className="px-2">{r.status ?? '–'}</td>
                      <td className="px-2">{share(r.kept, r.system_visits)}</td>
                      <td className="px-2">{r.moved ?? '–'}</td><td className="px-2">{r.placed ?? '–'}</td><td className="px-2">{r.removed ?? '–'}</td>
                      <td className="px-2">{pct(r.system_kpi)}</td><td className="px-2">{pct(r.plan_kpi)}</td>
                      <td className="px-2">{share(r.done_on_day, r.due)}{r.due ? ` of ${r.due}` : ''}</td>
                      <td className="px-2">{pct(r.actual_kpi)}</td>
                      <td className="text-right"><button type="button" aria-label={`Remove ${r.name} from the test`} disabled={busy} className="rounded-control p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-40" onClick={() => { if (window.confirm(`Hide the planner from ${r.name}? The saved plans stay.`)) void run(() => removePlannerTester(r.rep_id)) }}><Trash2 className="h-4 w-4" aria-hidden /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Card>
  )
}
