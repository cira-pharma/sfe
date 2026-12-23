import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { Combobox, type Option } from '../ui/combobox'
import { Input } from '../ui/misc'
import { Button } from '../ui/button'
import { DateField, Field, FormDialog } from './FormDialog'
import { isActiveOn, type Manager, type OrgView, type Rep } from '../../lib/api/org'
import { rpc } from '../../lib/api/core'
import { todayIso } from '../../lib/norm'
import { nextDay } from '../../pages/personnel/positions'

interface Base {
  org: OrgView
  open: boolean
  onOpenChange: (o: boolean) => void
  onDone: () => void
}

/** Boxes with no rep on `day` (sorted by label). */
export function vacantBoxOptions(org: OrgView, day: string): Option[] {
  const taken = new Set(org.repBox.filter((rb) => isActiveOn(rb, day)).map((rb) => rb.box_id))
  return org.boxes
    .filter((b) => !taken.has(b.id))
    .map((b) => ({ value: String(b.id), label: org.boxLabel(b.id) }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

export const allBoxOptions = (org: OrgView): Option[] =>
  org.boxes.map((b) => ({ value: String(b.id), label: org.boxLabel(b.id) })).sort((a, b) => a.label.localeCompare(b.label))

export const managerOptions = (org: OrgView): Option[] =>
  org.managers.filter((m) => m.status === 'Active').map((m) => ({ value: String(m.id), label: m.name })).sort((a, b) => a.label.localeCompare(b.label))

/* ------------------------------ Hire rep ------------------------------ */
export function HireDialog({ org, open, onOpenChange, onDone, presetBox }: Base & { presetBox?: number }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [date, setDate] = useState(todayIso())
  const [box, setBox] = useState<string | null>(presetBox ? String(presetBox) : null)
  const options = useMemo(() => vacantBoxOptions(org, date), [org, date])
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title="Hire rep"
      description="Creates the rep (or re-activates an existing code) and puts them on the box from the first day."
      submitLabel="Hire"
      disabled={!code.trim() || !name.trim() || !box}
      onSubmit={async () => {
        await rpc('hire_rep', { p_code: code.trim(), p_name: name.trim(), p_box: Number(box), p_date: date })
        return { message: `${name.trim()} hired`, rebuiltFrom: date }
      }}
    >
      <Field label="Rep code" htmlFor="h-code"><Input id="h-code" required value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. 1C0813" /></Field>
      <Field label="Full name" htmlFor="h-name"><Input id="h-name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <DateField id="h-date" label="First day on the box" value={date} onChange={setDate} />
      <Field label="Box" hint="Only boxes that are vacant on the chosen date are listed.">
        <Combobox allowAll={false} label="Box" placeholder="Select a box" options={options} value={box} onChange={setBox} className="w-full" />
      </Field>
    </FormDialog>
  )
}

/* ----------------------------- Resign rep ----------------------------- */
export function ResignRepDialog({ rep, open, onOpenChange, onDone }: Omit<Base, 'org'> & { rep: Rep }) {
  const [date, setDate] = useState(todayIso())
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={`Resign ${rep.name}`}
      description="The box becomes Vacant after the last day."
      submitLabel="Resign"
      variant="danger"
      onSubmit={async () => {
        await rpc('resign_rep', { p_rep: rep.id, p_last_day: date })
        return { message: `${rep.name} resigned`, rebuiltFrom: date }
      }}
    >
      <DateField id="r-date" label="Last day on the box" value={date} onChange={setDate} hint="The resignation date is the last day the rep still covers the box." />
    </FormDialog>
  )
}

/* --------------------------- Edit rep dates --------------------------- */
export function EditRepDatesDialog({ org, rep, open, onOpenChange, onDone }: Base & { rep: Rep }) {
  const span = org.lastSpanOfRep.get(rep.id) ?? null
  const old = { hire: rep.hire_date ?? '', from: span?.valid_from ?? '', last: rep.resign_date ?? '' }
  const [hire, setHire] = useState(old.hire)
  const [from, setFrom] = useState(old.from)
  const [last, setLast] = useState(old.last)
  // Hired straight onto the box: both dates are the same day, so they move together.
  const together = old.hire !== '' && old.hire === old.from
  const changed = (value: string, before: string) => (value !== '' && value !== before ? value : null)
  const args = { p_rep: rep.id, p_hire: changed(hire, old.hire), p_box_from: changed(from, old.from), p_last_day: changed(last, old.last) }
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={`Edit dates: ${rep.name}`}
      description={span ? org.boxLabel(span.box_id) : 'No box assignment on record.'}
      submitLabel="Save"
      disabled={!args.p_hire && !args.p_box_from && !args.p_last_day}
      onSubmit={async () => {
        const rebuilt = await rpc<string | null>('update_rep_dates', args)
        return { message: `Dates of ${rep.name} updated`, rebuiltFrom: rebuilt ?? undefined }
      }}
    >
      <Field label="Hire date" htmlFor="e-hire">
        <Input id="e-hire" type="date" value={hire} onChange={(e) => { setHire(e.target.value); if (together && from === hire) setFrom(e.target.value) }} />
      </Field>
      {span && <DateField id="e-from" label="First day on the box" value={from} onChange={setFrom} />}
      {rep.status === 'Resigned' && (
        <DateField id="e-last" label="Last day" value={last} onChange={setLast} hint="A later last day does not bring back visits that were already left out: upload that month again." />
      )}
    </FormDialog>
  )
}

/* ---------------------------- Transfer rep ---------------------------- */
export function TransferDialog({ org, rep, open, onOpenChange, onDone }: Base & { rep: Rep }) {
  const [date, setDate] = useState(todayIso())
  const [box, setBox] = useState<string | null>(null)
  const options = useMemo(() => vacantBoxOptions(org, date), [org, date])
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={`Transfer ${rep.name}`}
      submitLabel="Transfer"
      disabled={!box}
      onSubmit={async () => {
        await rpc('transfer_rep', { p_rep: rep.id, p_new_box: Number(box), p_first_day: date })
        return { message: `${rep.name} transferred`, rebuiltFrom: date }
      }}
    >
      <DateField id="t-date" label="First day on the new box" value={date} onChange={setDate} />
      <Field label="New box" hint="Only boxes that are vacant on the chosen date are listed.">
        <Combobox allowAll={false} label="Box" placeholder="Select a box" options={options} value={box} onChange={setBox} className="w-full" />
      </Field>
    </FormDialog>
  )
}

/* ---------------------------- Hire manager ---------------------------- */
const NO_AREA = 'none'

/** Puts a new or an existing manager on an area (a district of a line): every box of the area is assigned at once. */
export function HireManagerDialog({ org, open, onOpenChange, onDone, presetPosition }: Base & { presetPosition?: string }) {
  const firstDayOf = (key: string | null) => {
    const last = org.positions.find((p) => p.key === key)?.lastCovered
    return last ? nextDay(last) : todayIso()
  }
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [area, setArea] = useState<string | null>(presetPosition ?? null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [mgr, setMgr] = useState<string | null>(null)
  const [date, setDate] = useState(firstDayOf(presetPosition ?? null))
  const pos = org.positions.find((p) => p.key === area) ?? null
  const areaOptions = useMemo<Option[]>(
    () => [
      ...org.positions.map((p) => ({ value: p.key, label: p.managerName ? `${p.name} (${p.managerName})` : p.title })),
      ...(mode === 'new' ? [{ value: NO_AREA, label: 'No area yet' }] : []),
    ],
    [org, mode],
  )
  const dmOptions = useMemo(
    () => org.managers.filter((m) => m.status === 'Active' && m.role_type === 'DM').map((m) => ({ value: String(m.id), label: m.name })).sort((a, b) => a.label.localeCompare(b.label)),
    [org],
  )
  const pickArea = (v: string | null) => { setArea(v); setDate(firstDayOf(v)) }
  const pickMode = (m: 'new' | 'existing') => { setMode(m); if (m === 'existing' && area === NO_AREA) setArea(null) }
  const who = mode === 'new' ? name.trim() : dmOptions.find((o) => o.value === mgr)?.label ?? ''
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={pos ? `Hire manager: ${pos.name}` : 'Hire manager'}
      description="The manager gets every box of the area from the first day."
      submitLabel="Hire"
      disabled={!who || !area}
      onSubmit={async () => {
        if (!pos) {
          await rpc('create_manager', { p_code: code.trim() || null, p_name: name.trim(), p_hire: date })
          return { message: `Manager ${who} created` }
        }
        const r = await rpc<{ boxes: number }>('hire_manager_to_district', {
          p_line: pos.lineId, p_district: pos.district, p_first_day: date,
          p_manager: mode === 'existing' ? Number(mgr) : null,
          p_code: mode === 'new' ? code.trim() || null : null,
          p_name: mode === 'new' ? name.trim() : null,
        })
        return { message: `${who} assigned to ${pos.name} (${r.boxes} boxes)`, rebuiltFrom: date }
      }}
    >
      <div role="radiogroup" aria-label="Manager choice" className="flex gap-1 rounded-control bg-muted p-1">
        {(['new', 'existing'] as const).map((m) => (
          <Button key={m} type="button" size="sm" variant={mode === m ? 'outline' : 'ghost'} role="radio" aria-checked={mode === m} className="flex-1" onClick={() => pickMode(m)}>
            {{ new: 'New manager', existing: 'Existing manager' }[m]}
          </Button>
        ))}
      </div>
      {mode === 'new' ? (
        <>
          <Field label="Code (optional)" htmlFor="m-code" hint="The employee code used in the visits file. A resigned manager's code brings them back."><Input id="m-code" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
          <Field label="Full name" htmlFor="m-name"><Input id="m-name" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
        </>
      ) : (
        <Field label="Manager">
          <Combobox allowAll={false} label="Manager" placeholder="Select a manager" options={dmOptions} value={mgr} onChange={setMgr} className="w-full" />
        </Field>
      )}
      <Field label="Area" hint={pos?.managerName ? `Replaces ${pos.managerName} from the first day.` : undefined}>
        <Combobox allowAll={false} label="Area" placeholder="Select an area" options={areaOptions} value={area} onChange={pickArea} className="w-full" />
        {pos && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {pos.boxes.map((b) => <span key={b.id} className="rounded-full bg-accent px-2.5 py-1 text-xs text-accent-foreground">{b.name}</span>)}
          </div>
        )}
      </Field>
      <DateField id="m-date" label="First day" value={date} onChange={setDate} hint={pos?.lastCovered ? `The last manager left on ${pos.lastCovered}.` : undefined} />
    </FormDialog>
  )
}

/* --------------------------- Assign manager --------------------------- */
export function AssignManagerDialog({ org, open, onOpenChange, onDone, manager, presetBox, presetBoxes }: Base & { manager?: Manager; presetBox?: number; presetBoxes?: number[] }) {
  const [mgr, setMgr] = useState<string | null>(manager ? String(manager.id) : null)
  const [boxes, setBoxes] = useState<number[]>(presetBoxes ?? (presetBox ? [presetBox] : []))
  const [date, setDate] = useState(todayIso())
  const options = allBoxOptions(org).filter((o) => !boxes.includes(Number(o.value)))
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title="Assign manager to box(es)"
      description="Replaces the box's current manager from the first day."
      submitLabel="Assign"
      disabled={!mgr || boxes.length === 0}
      onSubmit={async () => {
        for (const b of boxes) await rpc('assign_manager', { p_manager: Number(mgr), p_box: b, p_first_day: date })
        return { message: `Manager assigned to ${boxes.length} box(es)`, rebuiltFrom: date }
      }}
    >
      {!manager && (
        <Field label="Manager">
          <Combobox allowAll={false} label="Manager" placeholder="Select a manager" options={managerOptions(org)} value={mgr} onChange={setMgr} className="w-full" />
        </Field>
      )}
      <DateField id="a-date" label="First day" value={date} onChange={setDate} />
      <Field label="Boxes">
        <div className="mb-2 flex flex-wrap gap-1.5">
          {boxes.map((b) => (
            <span key={b} className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs text-accent-foreground">
              {org.boxLabel(b)}
              <button type="button" aria-label={`Remove ${org.boxLabel(b)}`} onClick={() => setBoxes((x) => x.filter((y) => y !== b))}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <Combobox allowAll={false} label="Box" placeholder="Add a box…" options={options} value={null} onChange={(v) => v && setBoxes((x) => [...x, Number(v)])} className="w-full" />
      </Field>
    </FormDialog>
  )
}

/* -------------------------- Unassign manager -------------------------- */
export function UnassignManagerDialog({ org, boxId, open, onOpenChange, onDone }: Base & { boxId: number }) {
  const [date, setDate] = useState(todayIso())
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={`Unassign manager — ${org.boxLabel(boxId)}`}
      description="The box becomes Vacant manager; its sales roll up to the NSM."
      submitLabel="Unassign"
      variant="danger"
      onSubmit={async () => {
        await rpc('unassign_manager', { p_box: boxId, p_last_day: date })
        return { message: 'Manager unassigned', rebuiltFrom: date }
      }}
    >
      <DateField id="u-date" label="Last day with this manager" value={date} onChange={setDate} />
    </FormDialog>
  )
}

/* --------------------------- Resign manager --------------------------- */
export function ResignManagerDialog({ manager, open, onOpenChange, onDone }: Omit<Base, 'org'> & { manager: Manager }) {
  const [date, setDate] = useState(todayIso())
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={`Resign ${manager.name}`}
      description="The area becomes Vacant and keeps its boxes; its sales roll up to the NSM until you hire another manager."
      submitLabel="Resign"
      variant="danger"
      onSubmit={async () => {
        await rpc('resign_manager', { p_manager: manager.id, p_last_day: date })
        return { message: `${manager.name} resigned`, rebuiltFrom: date }
      }}
    >
      <DateField id="rm-date" label="Last day" value={date} onChange={setDate} />
    </FormDialog>
  )
}

/* ------------------------------ Change NSM ------------------------------ */
export function ChangeNsmDialog({ org, lineId, open, onOpenChange, onDone }: Base & { lineId: number }) {
  const [mode, setMode] = useState<'existing' | 'new' | 'vacant'>('existing')
  const [nsm, setNsm] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [date, setDate] = useState(todayIso())
  const lineName = org.lineById.get(lineId)?.name ?? ''
  const valid = mode === 'vacant' || (mode === 'existing' && nsm) || (mode === 'new' && newName.trim())
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      onDone={onDone}
      title={`Change NSM — ${lineName}`}
      submitLabel="Save"
      disabled={!valid}
      onSubmit={async () => {
        await rpc('set_nsm', {
          p_line: lineId,
          p_nsm: mode === 'existing' ? Number(nsm) : null,
          p_first_day: date,
          p_new_name: mode === 'new' ? newName.trim() : null,
        })
        return { message: `NSM of ${lineName} updated`, rebuiltFrom: date }
      }}
    >
      <div role="radiogroup" aria-label="NSM choice" className="flex gap-1 rounded-control bg-muted p-1">
        {(['existing', 'new', 'vacant'] as const).map((m) => (
          <Button key={m} type="button" size="sm" variant={mode === m ? 'outline' : 'ghost'} role="radio" aria-checked={mode === m} className="flex-1" onClick={() => setMode(m)}>
            {{ existing: 'Existing', new: 'New person', vacant: 'Vacant' }[m]}
          </Button>
        ))}
      </div>
      {mode === 'existing' && (
        <Field label="NSM">
          <Combobox allowAll={false} label="NSM" placeholder="Select NSM" options={org.nsms.map((n) => ({ value: String(n.id), label: n.name }))} value={nsm} onChange={setNsm} className="w-full" />
        </Field>
      )}
      {mode === 'new' && (
        <Field label="Name" htmlFor="n-name"><Input id="n-name" value={newName} onChange={(e) => setNewName(e.target.value)} /></Field>
      )}
      <DateField id="n-date" label="First day" value={date} onChange={setDate} />
    </FormDialog>
  )
}
