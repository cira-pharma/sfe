import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, Building2, Check, ChevronDown, ChevronRight, Hospital, Pencil, Pill, Stethoscope, Sunrise, Truck, UserMinus, X, type LucideIcon } from 'lucide-react'
import { cn } from '../../lib/utils'
import { statusHistory, type DupHint, type HistoryRow, type PortalRequest } from './api'
import { KIND_LABEL, MAIN_STATUSES, STATUS_LABEL, TYPE_ONE, buildSteps, dayText, groupByType, rejectedBySfe, shownStatus, totals, type MainStatus, type PortalKind, type PortalStatus, type StepState } from './portalLogic'
import { rowCells } from './RequestList'
import { Chip, Empty, LOOK, Sheet, inputCls } from './ui'

export const TYPE_ICON: Record<string, LucideIcon> = { Clinics: Stethoscope, 'Poly Clinics': Building2, Hospitals: Hospital, 'AM Center': Sunrise, Pharmacy: Pill, Distributors: Truck }

const dash = (x: string | null | undefined) => (x && x !== '—' ? x : null)
const LABEL_OF: Record<string, string> = { doctor_name: 'Name', phone: 'Phone', address: 'Address', speciality: 'Speciality', class: 'Class', territory: 'Territory', brick: 'Brick' }

/** Everything a row or a card shows of one request. */
export function view(r: PortalRequest) {
  const c = rowCells(r)
  const clinic = (r.kind === 'add' ? r.account_type : r.cur_account_type) === 'Clinics'
  const doctor = dash(c.doctor), account = clinic ? null : dash(c.account)
  const name = [doctor, account !== doctor ? account : null].filter(Boolean).join('، ') || '—'
  const what = r.kind === 'add' ? `New ${TYPE_ONE[r.account_type ?? ''] ?? 'account'}` : KIND_LABEL[r.kind]
  const extra = r.kind === 'deactivate' ? r.reason : r.kind === 'edit' ? Object.keys(r.changes ?? {}).map((k) => LABEL_OF[k] ?? k).join(', ')
    : r.account_type === 'Pharmacy' ? null : r.speciality
  return {
    name, line: [what, extra, r.kind === 'add' && r.class ? `Class ${r.class}` : null].filter(Boolean).join(' · '),
    place: [dash(c.brick), dash(c.territory)].filter(Boolean).join(', '),
    icon: r.kind === 'deactivate' ? UserMinus : r.kind === 'edit' ? Pencil : TYPE_ICON[r.account_type ?? ''] ?? Stethoscope,
  }
}

function Road({ r }: { r: PortalRequest }) {
  const s = shownStatus(r.status), g = LOOK.completed.bar, off = 'bg-muted'
  const bars = s === 'completed' ? [g, g, g] : s === 'under_sfe' ? [g, LOOK.under_sfe.bar, off] : s === 'draft' ? [off, off, off]
    : s === 'rejected' && rejectedBySfe(r) ? [g, LOOK.rejected.bar, off] : [LOOK[s].bar, off, off]
  return <span aria-hidden className="mt-2 grid grid-cols-3 gap-1">{bars.map((b, i) => <i key={i} className={cn('h-[5px] rounded-full', b)} />)}</span>
}

export function Row({ r, showRep, statusLabel, onOpen }: { r: PortalRequest; showRep?: boolean; statusLabel?: string; onOpen: () => void }) {
  const v = view(r), s = shownStatus(r.status), Icon = v.icon
  return (
    <button type="button" onClick={onOpen} className="grid w-full grid-cols-[40px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-3.5 py-3.5 text-start transition-colors hover:bg-muted/40 md:grid-cols-[44px_minmax(0,1.5fr)_minmax(0,1fr)_200px_18px] md:gap-3.5 md:px-[18px]">
      <span className="grid h-10 w-10 place-items-center rounded-[14px] bg-accent text-primary md:h-11 md:w-11"><Icon className="h-5 w-5" aria-hidden /></span>
      <span className="min-w-0"><span className="block break-words text-left font-semibold" dir="auto">{v.name}</span>
        <span className="block text-13 text-muted-foreground">{v.line}{showRep && ` · ${r.rep_name}`}</span></span>
      <span className="hidden min-w-0 md:block"><span className="block break-words text-sm">{v.place}</span>
        <span className="block text-13 text-muted-foreground">{s === 'draft' ? 'Draft' : `${s === 'under_manager' ? 'Sent' : 'Updated'} ${dayText(r.updated_at)}`}</span></span>
      <span className="col-start-2 md:col-start-auto"><span className={cn('inline-block whitespace-nowrap rounded-[9px] px-2.5 py-1 text-13 font-semibold', LOOK[s].pill)}>{statusLabel ?? (s === 'draft' ? 'Not sent yet' : s === 'edit_requested' ? 'Returned to you' : STATUS_LABEL[s])}</span><Road r={r} /></span>
      <ChevronRight className="hidden h-[18px] w-[18px] text-muted-foreground md:block" aria-hidden />
    </button>
  )
}

export function StatusCards({ rows, hints, value, onPick, className }: { rows: PortalRequest[]; hints: Record<MainStatus, string>; value: MainStatus | ''; onPick: (s: MainStatus) => void; className?: string }) {
  return (
    <div className={cn('relative grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3', className)}>
      {MAIN_STATUSES.map((s) => (
        <button key={s} type="button" aria-pressed={value === s} onClick={() => onPick(s)}
          className={cn('flex min-h-28 flex-col rounded-[18px] border-[2.5px] p-3.5 text-start shadow-card transition-colors md:min-h-32 md:px-[18px] md:py-4', value === s ? LOOK[s].on : 'border-transparent bg-card hover:border-border')}>
          <b className={cn('tnum text-[32px] font-semibold leading-tight tracking-tight md:text-[38px]', LOOK[s].text)}>{rows.filter((r) => shownStatus(r.status) === s).length}</b>
          <span className="text-[15px] font-semibold leading-tight">{STATUS_LABEL[s]}</span>
          <span className="mt-auto pt-1.5 text-13 text-muted-foreground">{hints[s]}</span>
        </button>
      ))}
    </div>
  )
}

type Pick = Exclude<PortalStatus, 'in_progress'> | ''
const countText = (n: number) => `${n} ${n === 1 ? 'request' : 'requests'} sent`

/** One account type: its totals (tap a total to see only those requests) and its requests under it. */
function TypeGroup({ type, rows, startOpen, startPick = '', limit, showRep, onOpen }: {
  type: string; rows: PortalRequest[]; startOpen: boolean; startPick?: Pick; limit: number; showRep?: boolean; onOpen: (r: PortalRequest) => void
}) {
  const [open, setOpen] = useState(startOpen)
  const [pick, setPick] = useState<Pick>(startPick)
  const [full, setFull] = useState(false)
  const Icon = TYPE_ICON[type] ?? Stethoscope
  const t = totals(rows)
  const list = pick ? rows.filter((r) => shownStatus(r.status) === pick) : rows
  const seen = full ? list : list.slice(0, limit)
  const choose = (s: Pick) => { setPick(open && pick === s ? '' : s); setOpen(true); setFull(false) }
  const extra = ([['edit_requested', showRep ? 'Returned to rep' : 'Returned to you'], ['draft', 'Not sent yet']] as const).filter(([k]) => t[k] > 0)
  return (
    <section aria-label={type} className="overflow-hidden rounded-[18px] border bg-card">
      <div className="gap-4 p-3.5 md:px-[18px] lg:flex lg:items-center">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-3 text-start lg:w-auto lg:flex-1">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-accent text-primary"><Icon className="h-5 w-5" aria-hidden /></span>
          <span className="min-w-0 flex-1"><b className="block text-lg font-semibold leading-tight">{type}</b><span className="tnum text-sm text-muted-foreground">{countText(t.sent)}</span></span>
          <ChevronDown className={cn('h-5 w-5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:mt-0 lg:w-[660px]">
          {MAIN_STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={pick === s} disabled={!t[s]} onClick={() => choose(s)}
              className={cn('flex min-h-11 items-center gap-2 rounded-xl border-2 px-2.5 py-1 text-start transition-colors', pick === s ? LOOK[s].on : 'border-transparent bg-muted/50 enabled:hover:border-border')}>
              <b className={cn('tnum text-xl font-semibold', t[s] ? LOOK[s].text : 'text-muted-foreground')}>{t[s]}</b>
              <span className={cn('text-13 font-medium leading-tight', !t[s] && 'text-muted-foreground')}>{STATUS_LABEL[s]}</span>
            </button>
          ))}
        </div>
      </div>
      {open && (
        <div className="border-t">
          {(extra.length > 0 || pick) && (
            <div className="flex flex-wrap items-center gap-2 border-b px-3.5 py-2.5 md:px-[18px]">
              {extra.map(([k, l]) => <Chip key={k} on={pick === k} onClick={() => choose(k)}>{l}: {t[k]}</Chip>)}
              {pick && <Chip onClick={() => setPick('')}>Show all {type}</Chip>}
            </div>
          )}
          <div className="divide-y">{seen.map((r) => <Row key={r.id} r={r} showRep={showRep} statusLabel={showRep && r.status === 'edit_requested' ? 'Returned to rep' : undefined} onOpen={() => onOpen(r)} />)}</div>
          {list.length > seen.length && <button type="button" onClick={() => setFull(true)} className="min-h-12 w-full border-t text-sm font-semibold text-primary hover:bg-muted/40">Show all {list.length}</button>}
        </div>
      )}
    </section>
  )
}

/** Requests under Clinics, Poly Clinics, Hospitals... `allOpen` = every type starts open, else only the first. */
export function TypeGroups({ rows, pick, allOpen, limit, showRep, onOpen }: { rows: PortalRequest[]; pick?: MainStatus | ''; allOpen?: boolean; limit: number; showRep?: boolean; onOpen: (r: PortalRequest) => void }) {
  const groups = useMemo(() => groupByType(rows).filter(([, l]) => !pick || l.some((r) => shownStatus(r.status) === pick)), [rows, pick])
  return <div className="space-y-3">{groups.map(([t, l], i) => <TypeGroup key={`${t}|${pick ?? ''}`} type={t} rows={l} startOpen={!!allOpen || i === 0} startPick={pick} limit={limit} showRep={showRep} onOpen={onOpen} />)}</div>
}

/** Status cards + search + kind filter + the requests under their account type. The same page serves the rep (My requests) and the manager (History). */
export function RequestsPage({ rows, title, hints, filter, onFilter, showRep, onOpen }: {
  rows: PortalRequest[]; title: string; hints: Record<MainStatus, string>; filter: MainStatus | ''; onFilter: (s: MainStatus | '') => void; showRep?: boolean; onOpen: (r: PortalRequest) => void
}) {
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<PortalKind | ''>('')
  // the search and the kind narrow the totals too; the status only chooses which rows show
  const found = useMemo(() => rows.filter((r) => {
    if (kind && r.kind !== kind) return false
    if (!q.trim()) return true
    const v = view(r)
    return `${v.name} ${r.account_name ?? ''} ${r.cur_account ?? ''} ${v.place} ${showRep ? r.rep_name : ''}`.toLowerCase().includes(q.trim().toLowerCase())
  }), [rows, kind, q, showRep])
  const kept = filter ? found.filter((r) => shownStatus(r.status) === filter) : found
  return (
    <>
      <StatusCards rows={rows} hints={hints} value={filter} onPick={(s) => onFilter(filter === s ? '' : s)} className="mt-5" />
      <div className="mb-3 mt-7 flex flex-wrap items-center gap-2.5">
        <h2 className="mr-auto text-xl font-semibold">{filter ? `${STATUS_LABEL[filter]} (${kept.length})` : title}{!filter && <span className="tnum ml-2 text-base font-medium text-muted-foreground">{countText(totals(found).sent)}</span>}</h2>
        {filter && <Chip onClick={() => onFilter('')}>Show all statuses</Chip>}
      </div>
      <div className="flex flex-wrap gap-2.5">
        <input className={cn(inputCls, 'w-auto min-w-0 flex-[1_1_220px]')} aria-label="Search requests" placeholder={`Search doctor, account${showRep ? ', rep' : ''} or brick`} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          {([['', 'All'], ['add', 'New'], ['deactivate', 'Deactivate'], ['edit', 'Edit data']] as const).map(([k, l]) => <Chip key={k} on={kind === k} onClick={() => setKind(k)}>{l}</Chip>)}
        </div>
      </div>
      <div className="mt-4"><TypeGroups rows={found} pick={filter} allOpen limit={20} showRep={showRep} onOpen={onOpen} /></div>
      {kept.length === 0 && <div className="mt-4"><Empty title="Nothing here" text={rows.length ? 'No request matches this status and search.' : 'Requests appear here once they are sent.'} /></div>}
    </>
  )
}

const DOT: Record<StepState, string> = { done: 'bg-success text-card', now: 'bg-warning', no: 'bg-danger text-card', back: 'bg-returned', todo: 'bg-muted' }

export const dupText = (d: DupHint) => (d.source === 'list' ? `${d.match_name} is already on the list in this brick.` : `Another open request has the same name in this brick: ${d.match_name}.`)
export const DupNote = ({ d }: { d: DupHint }) => (
  <div className="mt-3 flex gap-2.5 rounded-[13px] bg-warning-soft px-3.5 py-3 text-sm text-warning"><AlertTriangle className="h-5 w-5 shrink-0" aria-hidden /><span>{dupText(d)}</span></div>
)

export function DetailSheet({ r, dup, asRep, footer, onClose }: { r: PortalRequest; dup?: DupHint; asRep?: boolean; footer?: ReactNode; onClose: () => void }) {
  const [hist, setHist] = useState<HistoryRow[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    statusHistory(r.id).then((h) => { if (!off) setHist(h) }).catch((x) => { if (!off) setErr((x as Error).message) })
    return () => { off = true }
  }, [r.id, r.status])
  const v = view(r), s = shownStatus(r.status), c = rowCells(r)
  const note = r.status === 'rejected' ? r.sfe_note ?? r.decision_note : r.status === 'edit_requested' ? r.decision_note : null
  const facts: [string, ReactNode][] = ([
    ['Request', r.kind === 'add' ? `New ${TYPE_ONE[r.account_type ?? ''] ?? 'account'}` : KIND_LABEL[r.kind]], ['Medical rep', `${r.rep_name} (${r.rep_code})`],
    ['Account', dash(c.account)], ['Doctor', dash(c.doctor)], ['Reason', r.kind === 'deactivate' ? r.reason : null],
    ...Object.entries(r.changes ?? {}).map(([k, x]) => [`New ${(LABEL_OF[k] ?? k).toLowerCase()}`, `${x.new}${x.old ? ` (was ${x.old})` : ''}`] as [string, string]),
    ['Speciality', dash(c.speciality)], ['Class', r.class], ['Territory', dash(c.territory)], ['Brick', dash(c.brick)], ['Address', r.address], ['Phone', r.phone], ['Note', r.notes],
  ] as [string, string | null][]).filter(([, x]) => x)
  return (
    <Sheet title={v.name} onClose={onClose} footer={footer}>
      <span className={cn('inline-block rounded-[9px] px-2.5 py-1 text-13 font-semibold', LOOK[s].pill)}>{s === 'draft' ? 'Not sent yet' : s === 'edit_requested' ? (asRep ? 'Returned to you' : 'Returned to rep') : STATUS_LABEL[s]}</span>
      {note && <div className={cn('mt-3.5 rounded-[14px] px-4 py-3.5', LOOK[s].pill)}><b className="block font-semibold">{r.status === 'rejected' ? 'Why it was rejected' : 'What to change'}</b><bdi>{note}</bdi></div>}
      {dup && <DupNote d={dup} />}
      {err ? <p role="alert" className="mt-4 text-sm text-danger">The steps could not load: {err}</p> : !hist ? <div className="skeleton mt-5 h-40" aria-label="Loading" /> : (
        <ol className="mt-5">
          {buildSteps(r, hist).map((t, i, all) => (
            <li key={i} className="relative pb-5 pl-10">
              {i < all.length - 1 && <span aria-hidden className="absolute -bottom-0.5 left-[11px] top-6 w-[3px] bg-muted" />}
              <span aria-hidden className={cn('absolute left-0 top-0 grid h-[25px] w-[25px] place-items-center rounded-full', DOT[t.state], t.state === 'now' && s === 'under_sfe' && 'bg-info')}>
                {t.state === 'done' && <Check className="h-3.5 w-3.5" strokeWidth={3} />}{t.state === 'no' && <X className="h-3.5 w-3.5" strokeWidth={3} />}
              </span>
              <b className={cn('font-semibold', t.state === 'todo' && 'text-muted-foreground')}>{t.label}</b>
              <div className="text-13 text-muted-foreground">{t.detail}</div>
            </li>
          ))}
        </ol>
      )}
      <h3 className="border-t pt-4 font-semibold">Request data</h3>
      <dl className="mt-3 grid grid-cols-[104px_minmax(0,1fr)] gap-x-3.5 gap-y-2.5 text-[15px] sm:grid-cols-[130px_minmax(0,1fr)]">
        {facts.map(([k, x]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="break-words font-medium"><bdi>{x}</bdi></dd></div>)}
      </dl>
    </Sheet>
  )
}
