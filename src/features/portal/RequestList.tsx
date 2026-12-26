import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge } from '../../components/ui/misc'
import { cn } from '../../lib/utils'
import type { PortalRequest } from './api'
import { STATUS_LABEL, STATUS_TONE, countByStatus } from './portalLogic'

export function StatusBadge({ s }: { s: PortalRequest['status'] }) {
  return <Badge tone={STATUS_TONE[s]}>{STATUS_LABEL[s]}</Badge>
}

/** One chip per status — never a single rolled-up label. */
export function StatusCounts({ rows }: { rows: { status: string }[] }) {
  const c = countByStatus(rows)
  const keys = Object.keys(STATUS_LABEL).filter((k) => c[k])
  if (!keys.length) return null
  return (
    <div className="flex flex-wrap gap-1.5">
      {keys.map((k) => (
        <Badge key={k} tone={STATUS_TONE[k as keyof typeof STATUS_TONE]}>{STATUS_LABEL[k as keyof typeof STATUS_LABEL]}: {c[k]}</Badge>
      ))}
    </div>
  )
}

export function Accordion({ title, sub, right, defaultOpen, children }: { title: string; sub?: string; right?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(!!defaultOpen)
  return (
    <div className="rounded-card border bg-card">
      <div className="flex items-center gap-2 px-3 py-2.5">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">{title}</span>{sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}</span>
        </button>
        {right}
      </div>
      {open && <div className="border-t p-3">{children}</div>}
    </div>
  )
}

/** What a row shows: for "add" the request itself, for deactivate / edit the doctor's CURRENT data. */
export function rowCells(r: PortalRequest) {
  const add = r.kind === 'add'
  // "No name" request: the stored account is "عيادة <speciality> <prefix> <name>". Show the hospital / centre as the account and the clinic as the doctor.
  const hospital = add && r.entry_mode === 'clinic' && r.acct_prefix && r.acct_base ? `${r.acct_prefix} ${r.acct_base}` : null
  const clinic = hospital && r.account_name?.endsWith(hospital) ? r.account_name.slice(0, -hospital.length).trim() : null
  const doctor = add ? (clinic ?? (r.entry_mode === 'clinic' ? r.account_name : r.doctor_name) ?? '—') : r.current_doctor ?? '—'
  const account = hospital ?? (add ? r.account_name : r.cur_account)
  const isClinic = (add ? r.account_type : r.cur_account_type) === 'Clinics'
  return {
    // a private clinic has no account name of its own: it is "عيادة" + the doctor
    account: account ?? (isClinic && doctor !== '—' ? `عيادة ${doctor}` : '—'),
    doctor,
    speciality: (add ? r.speciality : r.cur_speciality) ?? '—',
    territory: (add ? r.territory : r.cur_territory) ?? '—',
    brick: (add ? r.brick : r.cur_brick) ?? '—',
    details: r.kind === 'deactivate' ? `Reason: ${r.reason ?? '—'}`
      : r.kind === 'edit' ? Object.entries(r.changes ?? {}).map(([k, v]) => `${k.replace('_', ' ')}: ${v.old ?? '—'} → ${v.new}`).join(' · ') : '',
  }
}

/** One row per doctor, a check box on every row (header box = all selectable rows). */
export function RequestTable({ rows, showManager, showRep, showStatus, selected, onToggle, canSelect }: {
  rows: PortalRequest[]; showManager?: boolean; showRep?: boolean; showStatus?: boolean
  selected: Set<number>; onToggle: (ids: number[], on: boolean) => void; canSelect: (r: PortalRequest) => boolean
}) {
  const selectable = rows.filter(canSelect).map((r) => r.id)
  const allOn = selectable.length > 0 && selectable.every((i) => selected.has(i))
  const hasDetails = rows.some((r) => r.kind !== 'add')
  const th = 'whitespace-nowrap px-2 py-2 text-left font-semibold'
  const td = 'px-2 py-1.5 align-top'
  return (
    <div className="overflow-x-auto rounded-control border">
      <table className="w-full min-w-max text-xs">
        <thead className="bg-muted/60">
          <tr>
            <th className="w-8 px-2 py-2">
              <input type="checkbox" className="h-4 w-4" aria-label="Select all rows" disabled={selectable.length === 0} checked={allOn} onChange={(e) => onToggle(selectable, e.target.checked)} />
            </th>
            {showManager && <th className={th}>Direct manager</th>}
            {showRep && <th className={th}>Medical rep</th>}
            <th className={th}>Account name</th><th className={th}>Doctor name</th><th className={th}>Speciality</th>
            <th className={th}>Territory</th><th className={th}>Brick</th>
            {hasDetails && <th className={th}>Details</th>}
            {showStatus && <th className={th}>Status</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const c = rowCells(r)
            const on = selected.has(r.id)
            return (
              <tr key={r.id} className={cn('border-t', on && 'bg-accent/50')}>
                <td className="px-2 py-1.5 align-top">
                  {canSelect(r) && <input type="checkbox" className="h-4 w-4" aria-label="Select row" checked={on} onChange={(e) => onToggle([r.id], e.target.checked)} />}
                </td>
                {showManager && <td className={td}>{r.manager_name ?? '—'}</td>}
                {showRep && <td className={td}>{r.rep_name}</td>}
                <td className={td}>{c.account}</td><td className={cn(td, 'font-medium')}>{c.doctor}</td><td className={td}>{c.speciality}</td>
                <td className={td}>{c.territory}</td><td className={td}>{c.brick}</td>
                {hasDetails && <td className={cn(td, 'max-w-xs text-muted-foreground')}>{c.details}</td>}
                {showStatus && <td className={td}><StatusBadge s={r.status} /></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
