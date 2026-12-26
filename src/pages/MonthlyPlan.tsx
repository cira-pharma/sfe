import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarRange, CheckCircle2, ChevronDown, ChevronRight, FileSpreadsheet, Lock, Plus, Save, Sparkles, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorBoundary } from '../components/app/ErrorBoundary'
import { EmptyState, ErrorState, PageHeader } from '../components/app/states'
import { Button } from '../components/ui/button'
import { Card, Input, Skeleton } from '../components/ui/misc'
import { downloadPlanWorkbook } from '../features/planner/planExport'
import { dowName, generatePlan, goalsMet, RULES, type PlanDoctor, type PlannerInput, type PlanRow, type PlanSummary, type Validation } from '../features/planner/engine'
import RepPlansCard from '../features/planner/RepPlansCard'
import { useAsync } from '../features/dashboard/useAsync'
import {
  addPlanRequest, approvePlan, deletePlanRequest, fetchPlanDoctors, fetchPlannerInputs, fetchPlanReps, fetchPlanRequests, fetchSavedPlan, savePlan,
  type PlanRep, type PlanRequest, type SavedPlan,
} from '../lib/api/planner'
import { cn } from '../lib/utils'

const LOGO = `${import.meta.env.BASE_URL}assets/cira-logo.png`
const SELECT = 'h-9 rounded-control border bg-card px-2 text-sm text-foreground'
const KIND_LABEL = { activity: 'Activity', training: 'Training', other: 'Other' } as const
const SHIFT_LABEL = { AM: 'AM', PM: 'PM', FULL: 'Full day' } as const
const isoDow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7
const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const errText = (e: unknown) => (e instanceof Error ? e.message : 'Failed')

const APPROVE_RULE = 'Approve needs Coverage and PCF at 90% or more.'
const thisMonth = () => `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(new Date())}-01`

function nextMonth(): string {
  const d = new Date()
  const n = new Date(Date.UTC(d.getFullYear(), d.getMonth() + 1, 1))
  return `${n.getUTCFullYear()}-${String(n.getUTCMonth() + 1).padStart(2, '0')}-01`
}

interface Working { rows: PlanRow[]; summary: PlanSummary; dirty: boolean; validation: Validation | null }

/* ------------------------------ requests ------------------------------ */
function RequestsSection({ rep, month, requests, locked, onChanged }: { rep: number; month: string; requests: PlanRequest[]; locked: boolean; onChanged: () => void }) {
  const [day, setDay] = useState('')
  const [kind, setKind] = useState<PlanRequest['kind']>('activity')
  const [shift, setShift] = useState<PlanRequest['shift']>('PM')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)
  const add = async () => {
    if (!day) return
    setBusy(true)
    try {
      await addPlanRequest(rep, month, { day, kind, shift, note: note.trim() === '' ? null : note.trim() })
      setNote('')
      onChanged()
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const remove = async (id: number) => {
    try { await deletePlanRequest(id); onChanged() } catch (e) { toast.error(errText(e)) }
  }
  return (
    <Card className="p-4">
      <h2 className="text-base font-semibold">Days the rep cannot visit</h2>
      <p className="mt-1 text-xs text-muted-foreground">PM and Full day close that PM day. Holidays, approved leaves, office work and activities close automatically.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Input type="date" aria-label="Request day" className="h-9 w-40" min={month} max={last} value={day} disabled={locked} onChange={(e) => setDay(e.target.value)} />
        <select aria-label="Type" className={SELECT} value={kind} disabled={locked} onChange={(e) => setKind(e.target.value as PlanRequest['kind'])}>
          {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select aria-label="Shift" className={SELECT} value={shift} disabled={locked} onChange={(e) => setShift(e.target.value as PlanRequest['shift'])}>
          {Object.entries(SHIFT_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <Input aria-label="Note" placeholder="Note" className="h-9 w-56" value={note} disabled={locked} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
        <Button disabled={busy || locked || !day} onClick={() => void add()}><Plus className="h-4 w-4" aria-hidden /> Add</Button>
      </div>
      {requests.length > 0 && (
        <table className="mt-3 w-full max-w-3xl text-sm">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-1 text-left">Day</th><th className="py-1 text-left">Type</th><th className="py-1 text-left">Shift</th><th className="py-1 text-left">Note</th><th /></tr></thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="py-1.5">{r.day} <span className="text-muted-foreground">{dowName(isoDow(r.day))}</span></td>
                <td>{KIND_LABEL[r.kind]}</td>
                <td>{SHIFT_LABEL[r.shift]}{r.shift === 'AM' && <span className="ml-1 text-xs text-muted-foreground">(no effect)</span>}</td>
                <td>{r.note ?? ''}</td>
                <td className="text-right"><button aria-label="Delete request" disabled={locked} className="rounded-control p-1 text-muted-foreground hover:bg-muted disabled:opacity-40" onClick={() => void remove(r.id)}><Trash2 className="h-4 w-4" aria-hidden /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}

/* ------------------------------ KPI cards ------------------------------ */
function Kpi({ label, value, goal, hint }: { label: string; value: number; goal: number; hint: string }) {
  const tone = value >= goal ? 'border-green-300 bg-green-50 text-green-900' : value >= goal - 0.05 ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-red-300 bg-red-50 text-red-900'
  return (
    <div className={cn('rounded-card border px-3 py-2', tone)}>
      <div className="text-xs font-medium">{label}</div>
      <div className="tnum text-2xl font-bold">{pct(value)}</div>
      <div className="text-[11px] opacity-80">{hint}</div>
    </div>
  )
}

function KpiCards({ s }: { s: PlanSummary }) {
  const k = s.kpi
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <Kpi label="Expected KPI" value={k.kpi} goal={0.9} hint="PCF 50% + Coverage 35% + Call Rate 15%" />
      <Kpi label="Call Rate" value={k.achCr} goal={1} hint={`${k.planned + k.done} / (${s.target} × ${s.openDays}) · not capped`} />
      <Kpi label="Coverage" value={k.covEnd} goal={RULES.goal} hint={`${Math.round(k.covEnd * k.listDoctors)} of ${k.listDoctors} doctors · goal 90%`} />
      <Kpi label="PCF" value={k.pcf} goal={RULES.goal} hint={`${k.freqSum} visits in the list · goal 90%`} />
    </div>
  )
}

/* ------------------------------ the plan ------------------------------ */
function DaysTable({ s, rows, doctors }: { s: PlanSummary; rows: PlanRow[]; doctors: Map<number, PlanDoctor> }) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const byDay = useMemo(() => {
    const m = new Map<string, PlanRow[]>()
    for (const r of [...rows].sort((a, b) => a.day.localeCompare(b.day) || a.seq - b.seq)) m.set(r.day, [...(m.get(r.day) ?? []), r])
    return m
  }, [rows])
  const toggle = (d: string) => setOpen((o) => { const n = new Set(o); if (n.has(d)) n.delete(d); else n.add(d); return n })
  const allOpen = open.size === s.days.length
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b px-4 py-2">
        <h2 className="text-base font-semibold">Daily plan</h2>
        <Button size="sm" onClick={() => setOpen(allOpen ? new Set() : new Set(s.days.map((d) => d.day)))}>{allOpen ? 'Collapse all' : 'Expand all'}</Button>
      </div>
      <div className="overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted text-xs"><tr><th className="px-2 py-1.5 text-left">Date</th><th className="px-2 py-1.5 text-left">Day</th><th className="px-2 py-1.5 text-left">Half</th><th className="px-2 py-1.5 text-left">Start</th><th className="px-2 py-1.5 text-left">Brick(s)</th><th className="px-2 py-1.5 text-right">Visits</th><th className="px-2 py-1.5 text-left">New / repeat</th></tr></thead>
          <tbody>
            {s.days.map((d) => {
              const list = byDay.get(d.day) ?? []
              const isOpen = open.has(d.day)
              const first = list.filter((r) => r.visit_no === 1).length
              return (
                <Fragment key={d.day}>
                  <tr className={cn('cursor-pointer border-t hover:bg-muted/50', d.count === 0 && 'text-muted-foreground')} onClick={() => toggle(d.day)}>
                    <td className="px-2 py-1.5 font-medium">{isOpen ? <ChevronDown className="mr-1 inline h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="mr-1 inline h-3.5 w-3.5" aria-hidden />}{d.day}</td>
                    <td className="px-2 py-1.5">{dowName(d.isodow)}</td>
                    <td className="px-2 py-1.5 text-xs">{d.wave === 1 ? '1st half' : '2nd half'}</td>
                    <td className="tnum px-2 py-1.5 font-semibold">{d.start ?? '–'}</td>
                    <td className="px-2 py-1.5">{d.bricks.join(' + ') || '–'}{d.bricks.length > 1 && <span className="ml-1.5 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-900">done before</span>}</td>
                    <td className={cn('tnum px-2 py-1.5 text-right font-semibold', d.count > s.target && 'text-amber-700')}>{d.count}</td>
                    <td className="tnum px-2 py-1.5 text-xs text-muted-foreground">{first} new · {list.length - first} repeat</td>
                  </tr>
                  {isOpen && list.map((r) => {
                    const doc = doctors.get(r.doctor_id)
                    return (
                      <tr key={`${r.day}-${r.seq}`} className="border-t bg-muted/20 text-xs">
                        <td className="tnum px-2 py-1 pl-8 text-muted-foreground">{r.seq}</td>
                        <td colSpan={2} className="px-2 py-1 font-medium">{doc?.name ?? `Doctor #${r.doctor_id}`}</td>
                        <td className="px-2 py-1 text-muted-foreground" colSpan={2}>{doc?.account ?? ''}{doc?.brick ? ` · ${doc.brick}` : ''}</td>
                        <td className="tnum px-2 py-1 text-right">{r.visit_no}/{doc?.freq ?? '?'}</td>
                        <td className="px-2 py-1 text-amber-800">{r.note ?? ''}</td>
                      </tr>
                    )
                  })}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function Notes({ s, validation }: { s: PlanSummary; validation: Validation | null }) {
  return (
    <div className="space-y-2">
      {validation && !validation.ok && (
        <div role="alert" className="rounded-card border border-red-400 bg-red-50 px-4 py-3 text-sm text-red-900">
          <div className="font-semibold">The plan broke a rule and cannot be saved</div>
          <ul className="mt-1 list-disc pl-5 text-xs">{validation.failures.slice(0, 15).map((f) => <li key={f}>{f}</li>)}</ul>
        </div>
      )}
      {s.warnings.map((w) => <div key={w} className="rounded-card border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{w}</div>)}
      <div className="rounded-card border bg-muted px-3 py-2 text-xs text-foreground">
        {s.openDays} open PM days{s.closedDays.length > 0 ? ` (closed: ${s.closedDays.map((d) => `${d.day} ${d.reason}`).join(', ')})` : ''} · day limit {s.dayCap} visits · month limit {s.totalCap} visits (120% of target) · PCF 90% needs {s.neededPerDay.toFixed(1)} a day · {s.noHistory} doctor{s.noHistory === 1 ? '' : 's'} without visit history{s.otherHistory > 0 ? ` · ${s.otherHistory} with another rep's history` : ''}
      </div>
    </div>
  )
}

function UnplacedCard({ s }: { s: PlanSummary }) {
  if (s.unplaced.length === 0) return null
  return (
    <Card className="p-4">
      <h2 className="text-base font-semibold">Not placed: {s.unplaced.length} visit{s.unplaced.length === 1 ? '' : 's'}</h2>
      <p className="mt-1 text-xs text-muted-foreground">The rules did not allow these visits (no day on their weekdays, or their days are given to other bricks). Nothing is placed against the rules.</p>
      <table className="mt-2 w-full text-sm">
        <thead className="text-xs text-muted-foreground"><tr><th className="py-1 text-left">Doctor</th><th className="py-1 text-left">Brick</th><th className="py-1 text-center">Visit</th><th className="py-1 text-left">Why</th></tr></thead>
        <tbody>{s.unplaced.map((u) => <tr key={`${u.doctor_id}-${u.visit_no}`} className="border-t"><td className="py-1">{u.name}</td><td className="py-1 text-muted-foreground">{u.brick ?? '–'}</td><td className="py-1 text-center">{u.visit_no}</td><td className="py-1 text-xs">{u.reason}</td></tr>)}</tbody>
      </table>
    </Card>
  )
}

/* ------------------------------ page ------------------------------ */
function MonthlyPlanBody() {
  const [month, setMonth] = useState(nextMonth)
  const [lineId, setLineId] = useState<number | null>(null)
  const [managerId, setManagerId] = useState<number | null>(null)
  const [repId, setRepId] = useState<number | null>(null)
  const repsQ = useAsync(`plan:reps:${month}`, () => fetchPlanReps(month))
  const reps = useMemo(() => repsQ.data ?? [], [repsQ.data])
  const lines = useMemo(() => [...new Map(reps.filter((r) => r.line_id !== null).map((r) => [r.line_id as number, r.line_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [reps])
  const managers = useMemo(() => [...new Map(reps.filter((r) => r.manager_id !== null && (lineId === null || r.line_id === lineId)).map((r) => [r.manager_id as number, r.manager_name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [reps, lineId])
  const filtered = useMemo(() => reps.filter((r) => (lineId === null || r.line_id === lineId) && (managerId === null || r.manager_id === managerId)), [reps, lineId, managerId])
  const rep: PlanRep | null = filtered.find((r) => r.rep_id === repId) ?? null

  const [inputs, setInputs] = useState<PlannerInput | null>(null)
  const [requests, setRequests] = useState<PlanRequest[]>([])
  const [saved, setSaved] = useState<SavedPlan | null>(null)
  const [work, setWork] = useState<Working | null>(null)
  const [savedDoctors, setSavedDoctors] = useState<PlanDoctor[]>([])
  const [loading, setLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [fromDay, setFromDay] = useState('')

  // A newer rep / month makes the answers still on their way for the old one void.
  const ticket = useRef(0)

  /** Opening a rep reads only his closed days and his saved plan; the list and the visit history are read by Generate. */
  const load = useCallback(async (repKey: number, m: string) => {
    const mine = ++ticket.current
    setLoading(true)
    setError(null)
    try {
      const [req, sp] = await Promise.all([fetchPlanRequests(repKey, m), fetchSavedPlan(repKey, m)])
      const docs = sp?.summary ? await fetchPlanDoctors(repKey, m, sp.rows.map((r) => r.doctor_id)) : []
      if (mine !== ticket.current) return
      setRequests(req)
      setSaved(sp)
      setSavedDoctors(docs)
      setWork(sp && sp.summary ? { rows: sp.rows, summary: sp.summary, dirty: false, validation: null } : null)
    } catch (e) {
      if (mine === ticket.current) setError(errText(e))
    } finally {
      if (mine === ticket.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    ticket.current++
    setInputs(null); setRequests([]); setSaved(null); setSavedDoctors([]); setWork(null); setError(null); setLoading(false); setGenerating(false)
    if (repId !== null && rep) void load(repId, month)
  }, [repId, month, rep, load])

  const locked = saved?.status === 'approved'
  const doctors = useMemo(() => new Map<number, PlanDoctor>([...savedDoctors, ...(inputs?.doctors ?? [])].map((d) => [d.doctor_id, d])), [savedDoctors, inputs])
  // the days left of a month in progress may not be enough for 90%, so the SFE Team decides
  const canApprove = work !== null && (goalsMet(work.summary.kpi) || month === thisMonth())
  const noList = inputs !== null && inputs.doctors.length === 0

  const generate = async () => {
    if (repId === null) return
    const mine = ticket.current
    setGenerating(true)
    try {
      const inp = await fetchPlannerInputs(repId, month, fromDay || null)
      if (mine !== ticket.current) return
      setInputs(inp)
      if (inp.doctors.length === 0) { setWork(null); return }
      const res = generatePlan(inp)
      setWork({ rows: res.rows, summary: res.summary, dirty: true, validation: res.validation })
    } catch (e) {
      if (mine === ticket.current) toast.error(`The plan could not be generated: ${errText(e)}`)
    } finally {
      if (mine === ticket.current) setGenerating(false)
    }
  }
  const persist = async (): Promise<number | null> => {
    if (!work || repId === null) return null
    if (work.validation && !work.validation.ok) { toast.error('The plan broke a rule and cannot be saved.'); return null }
    const id = await savePlan(repId, month, work.summary, work.rows)
    if (id === null) { toast.error('This plan is already approved and cannot be changed.'); return null }
    return id
  }
  const saveDraft = async () => {
    setBusy(true)
    try {
      const id = await persist()
      if (id !== null && repId !== null) { toast.success('Draft saved'); await load(repId, month) }
    } catch (e) { toast.error(errText(e)) } finally { setBusy(false) }
  }
  const approve = async () => {
    if (!work || repId === null) return
    if (!canApprove) { toast.error(APPROVE_RULE); return }
    const k = work.summary.kpi
    if (!window.confirm(`${goalsMet(k) ? '' : `Coverage ${pct(k.covEnd)} and PCF ${pct(k.pcf)}: under the 90% goal. `}Approve this plan? An approved plan is locked.`)) return
    setBusy(true)
    try {
      const id = work.dirty || !saved ? await persist() : saved.id
      if (id !== null) { await approvePlan(id); toast.success('Plan approved'); await load(repId, month) }
    } catch (e) { toast.error(errText(e)) } finally { setBusy(false) }
  }
  const exportXlsx = () => {
    if (!work || !rep) return
    void downloadPlanWorkbook({ rep: rep.name, month, rows: work.rows, doctors, summary: work.summary, status: locked ? 'approved' : work.dirty ? 'unsaved draft' : 'draft' }, LOGO)
      .catch((e) => toast.error(errText(e)))
  }
  const failed = work?.validation ? !work.validation.ok : false
  const refreshRequests = async () => {
    if (repId === null) return
    const mine = ticket.current
    try {
      const req = await fetchPlanRequests(repId, month)
      if (mine === ticket.current) setRequests(req)
    } catch (e) { toast.error(errText(e)) }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Monthly Plan" description="AI plan for one rep and month, built from his own visit history: first half of the month = first visit to every doctor, second half = the repeat visits." />

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input type="month" aria-label="Month" className={SELECT} value={month.slice(0, 7)} onChange={(e) => { if (e.target.value) { setMonth(`${e.target.value}-01`); setRepId(null) } }} />
          <select aria-label="Line" className={SELECT} value={lineId ?? ''} onChange={(e) => { setLineId(e.target.value === '' ? null : Number(e.target.value)); setManagerId(null); setRepId(null) }}>
            <option value="">All lines</option>
            {lines.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select aria-label="Direct manager" className={SELECT} value={managerId ?? ''} onChange={(e) => { setManagerId(e.target.value === '' ? null : Number(e.target.value)); setRepId(null) }}>
            <option value="">All managers</option>
            {managers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <select aria-label="Rep" className={cn(SELECT, 'min-w-56')} value={repId ?? ''} onChange={(e) => setRepId(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">{repsQ.loading ? 'Loading reps…' : `Select a rep (${filtered.length})`}</option>
            {filtered.map((r) => <option key={r.rep_id} value={r.rep_id}>{r.name} · {r.line_name}</option>)}
          </select>
          {saved && <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', locked ? 'bg-green-100 text-green-900' : 'bg-amber-100 text-amber-900')}>{locked ? <><Lock className="mr-1 inline h-3 w-3" aria-hidden />Approved</> : 'Draft saved'}</span>}
        </div>
        {repsQ.error && <ErrorState message={repsQ.error} onRetry={repsQ.reload} className="py-4" />}
      </Card>

      {rep === null ? (
        <>
          <Card><EmptyState icon={CalendarRange} title="Select a rep" description="Choose the month and a rep to generate his plan." /></Card>
          <RepPlansCard reps={filtered} month={month} onOpen={setRepId} />
        </>
      ) : error ? (
        <Card><ErrorState message={error} onRetry={() => void load(rep.rep_id, month)} /></Card>
      ) : loading ? (
        <div className="space-y-3" aria-busy="true"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>
      ) : (
        <>
          <RequestsSection rep={rep.rep_id} month={month} requests={requests} locked={locked || generating} onChanged={() => void refreshRequests()} />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={locked || busy || generating} onClick={() => void generate()}><Sparkles className={cn('h-4 w-4', generating && 'animate-pulse')} aria-hidden /> {generating ? 'Generating…' : 'Generate plan'}</Button>
            <Button disabled={!work || !work.dirty || locked || busy || generating || failed} onClick={() => void saveDraft()}><Save className="h-4 w-4" aria-hidden /> Save draft</Button>
            <Button disabled={!work || locked || busy || generating || failed || !canApprove} title={work && !canApprove ? APPROVE_RULE : undefined} onClick={() => void approve()}><CheckCircle2 className="h-4 w-4" aria-hidden /> Approve</Button>
            <Button disabled={!work || generating} onClick={exportXlsx}><FileSpreadsheet className="h-4 w-4" aria-hidden /> Download Excel</Button>
            <label className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              Re-plan from
              <Input type="date" aria-label="Re-plan from" className="h-9 w-40" min={month} max={`${month.slice(0, 8)}31`} value={fromDay} disabled={locked || generating} onChange={(e) => setFromDay(e.target.value)} />
            </label>
            <span className="text-xs text-muted-foreground">
              {inputs && <>{inputs.fromDay ? `Re-plan from ${inputs.fromDay}: ${inputs.done.length} visits already done are counted · ` : ''}List of {inputs.list_month?.slice(0, 7) ?? '—'} · {inputs.doctors.length} doctors · {inputs.doctors.reduce((a, d) => a + d.freq, 0)} visits · PM target {inputs.daily_target ?? 'not set'} a day · {inputs.own.length} past visits of his own</>}
              {work?.dirty && ' · unsaved changes'}
            </span>
          </div>
          {generating ? (
            <div className="space-y-3" aria-busy="true"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>
          ) : noList ? (
            <Card><EmptyState title="No list for this rep" description={`${rep.name} has no PM list (Clinics / Poly Clinics) in ${month.slice(0, 7)} or before, so there is nothing to plan.`} /></Card>
          ) : work ? (
            <>
              <KpiCards s={work.summary} />
              <Notes s={work.summary} validation={work.validation} />
              <DaysTable s={work.summary} rows={work.rows} doctors={doctors} />
              <UnplacedCard s={work.summary} />
            </>
          ) : (
            <Card><EmptyState icon={Sparkles} title={saved && !saved.summary ? 'The saved plan is from the old planner' : 'No plan yet'} description="Press Generate plan to build the plan from the list, his visit history and the open days." /></Card>
          )}
        </>
      )}
    </div>
  )
}

export default function MonthlyPlan() {
  return (
    <ErrorBoundary label="Monthly Plan">
      <MonthlyPlanBody />
    </ErrorBoundary>
  )
}
