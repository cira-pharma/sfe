import { Card } from '../../components/ui/misc'
import { useAsync } from '../dashboard/useAsync'
import { fetchRepPlans, type PlanRep } from '../../lib/api/planner'

const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(1)}%`)
const share = (a: number | null, b: number | null) => (a === null || !b ? '–' : `${Math.round((a / b) * 100)}%`)
const HEAD = ['Rep', 'Status', 'Kept as the system planned', 'Moved', 'Placed', 'Removed', 'System KPI', 'Rep plan KPI', 'Visited on the planned day', 'Actual KPI']

/** The plans the reps saved in the Rep Portal for the month, against the system's plan and their real visits. */
export default function RepPlansCard({ reps, month, onOpen }: { reps: PlanRep[]; month: string; onOpen: (rep: number) => void }) {
  const q = useAsync(`planner:rep-plans:${month}`, () => fetchRepPlans(month))
  const shown = new Set(reps.map((r) => r.rep_id))
  const rows = (q.data ?? []).filter((r) => shown.has(r.rep_id))
  return (
    <Card className="p-4">
      <h2 className="text-base font-semibold">Plans saved by the reps{q.data ? ` (${rows.length} of ${reps.length})` : ''}</h2>
      <p className="mt-1 text-xs text-muted-foreground">Every active rep makes his own plan in "My plan" in the Rep Portal. It is saved as a draft: open it to approve it.</p>
      {q.error ? <p className="mt-3 text-sm text-danger">The plans could not be loaded: {q.error}</p>
        : q.data && rows.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No rep has saved a plan for this month yet.</p>
        : rows.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="tnum w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>{HEAD.map((h) => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.rep_id} className="border-t">
                    <td className="px-2 py-1.5"><button type="button" className="font-medium text-primary hover:underline" onClick={() => onOpen(r.rep_id)}>{r.name}</button> <span className="text-xs text-muted-foreground">{r.code}</span></td>
                    <td className="px-2">{r.status === 'approved' ? 'Approved' : 'Draft'}</td>
                    <td className="px-2">{share(r.kept, r.system_visits)}</td>
                    <td className="px-2">{r.moved ?? '–'}</td><td className="px-2">{r.placed ?? '–'}</td><td className="px-2">{r.removed ?? '–'}</td>
                    <td className="px-2">{pct(r.system_kpi)}</td><td className="px-2">{pct(r.plan_kpi)}</td>
                    <td className="px-2">{share(r.done_on_day, r.due)}{r.due ? ` of ${r.due}` : ''}</td>
                    <td className="px-2">{pct(r.actual_kpi)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </Card>
  )
}
