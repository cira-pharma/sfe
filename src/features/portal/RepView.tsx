import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Home, List, Pencil, Plus, UserMinus } from 'lucide-react'
import AddWizard from './AddWizard'
import DoctorSheet from './DoctorSheet'
import PlannerTab from './PlannerTab'
import { DetailSheet, RequestsPage, Row, RowList, StatusCards, view } from './Requests'
import PortalShell from './Shell'
import { deleteItem, portalLookups, submitItems, type Lookups, type PortalMe, type PortalRequest } from './api'
import type { MainStatus } from './portalLogic'
import { Chip, Empty, ErrorBox, PButton, notify } from './ui'
import { useRequests } from './useRequests'

type Tab = 'home' | 'requests' | 'planner'
type Open = { what: 'detail'; id: number } | { what: 'add'; item?: PortalRequest; review?: boolean } | { what: 'deactivate' | 'edit'; item?: PortalRequest }

const Capsule = () => (
  <svg aria-hidden viewBox="0 0 420 330" className="pointer-events-none absolute -right-10 -top-16 hidden h-[330px] w-[420px] lg:block">
    <g transform="rotate(-38 230 170)">
      <rect x="60" y="105" width="340" height="130" rx="65" className="fill-brand-2" /><path d="M230 105h105a65 65 0 010 130H230z" className="fill-brand-red" />
      <path d="M100 128h225" className="stroke-white/20" strokeWidth="12" strokeLinecap="round" />
    </g>
  </svg>
)

export default function RepView({ me }: { me: PortalMe }) {
  const { rows, err, reload } = useRequests()
  const [tab, setTab] = useState<Tab>('home')
  const [filter, setFilter] = useState<MainStatus | ''>('')
  const [lookups, setLookups] = useState<Lookups | null>(null)
  const [lookErr, setLookErr] = useState<string | null>(null)
  const [open, setOpen] = useState<Open | null>(null)
  const loadLookups = useCallback(() => { portalLookups().then((l) => { setLookups(l); setLookErr(null) }).catch((x) => setLookErr((x as Error).message)) }, [])
  useEffect(loadLookups, [loadLookups])

  const all = useMemo(() => rows ?? [], [rows])
  const drafts = all.filter((r) => r.status === 'draft')
  const returned = all.filter((r) => r.status === 'edit_requested')
  const latest = all.filter((r) => r.status !== 'draft' && r.status !== 'edit_requested').sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5)
  const detail = open?.what === 'detail' ? all.find((r) => r.id === open.id) : undefined
  const to = me.manager ?? 'the SFE Team'
  const hints: Record<MainStatus, string> = { under_manager: me.manager ? `With ${me.manager}` : 'With your manager', under_sfe: 'With the SFE Team', completed: 'Added to the CRM', rejected: 'Open to see why' }

  const go = (t: Tab, f: MainStatus | '' = '') => { setTab(t); setFilter(f); window.scrollTo(0, 0) }
  const openForm = (o: Open) => { if (!lookups) loadLookups(); setOpen(o) }
  const fix = (r: PortalRequest) => openForm(r.kind === 'add' ? { what: 'add', item: r } : { what: r.kind, item: r })
  const sent = (n: number) => { setOpen(null); notify.ok(`${n === 1 ? '1 request' : `${n} requests`} sent to ${to}`); void reload() }
  const del = async (r: PortalRequest) => {
    if (!window.confirm(`Delete ${view(r).name}?`)) return
    try { await deleteItem(r.id); if (open?.what === 'detail') setOpen(null) } catch (x) { notify.bad((x as Error).message) }
    await reload()
  }
  const sendDrafts = async () => { try { sent(await submitItems(drafts.map((r) => r.id))) } catch (x) { notify.bad((x as Error).message); void reload() } }

  const nav = [
    { key: 'home', label: 'Home', icon: Home, active: tab === 'home', onClick: () => go('home') },
    { key: 'requests', label: 'My requests', short: 'Requests', icon: List, active: tab === 'requests', onClick: () => go('requests') },
    { key: 'add', label: 'Add', icon: Plus, action: true, onClick: () => openForm({ what: 'add' }) },
    { key: 'planner', label: 'My plan', icon: CalendarDays, active: tab === 'planner', onClick: () => go('planner') },
  ]
  const wrap = 'mx-auto max-w-[1120px] px-4 md:px-6'

  if (!me.box) {
    return <PortalShell me={me} nav={[]} onOpenRequest={() => false} onRefresh={() => undefined}><div className={`${wrap} pt-8`}><Empty title="No box yet" text="You are not assigned to a box yet. Contact the SFE Team." /></div></PortalShell>
  }
  return (
    <PortalShell me={me} nav={nav} onRefresh={() => void reload()} onOpenRequest={(id) => { if (!all.some((r) => r.id === id)) return false; setOpen({ what: 'detail', id }); return true }}>
      {tab === 'home' && (
        <div className="relative overflow-hidden bg-brand text-white">
          <div className={`${wrap} relative pb-[76px] pt-3 md:pb-[84px]`}>
            <Capsule />
            <h1 className="relative max-w-[17em] text-balance text-[27px] font-semibold leading-tight tracking-tight md:text-[34px]">Keep your doctor list up to date</h1>
            <p className="relative mt-2 max-w-[46em] text-white/80">Add, remove or correct a doctor, then follow every request until it is done in the CRM.</p>
            <div className="relative mt-5 flex flex-wrap gap-2.5">
              <PButton kind="onBrand" className="flex-[1_1_100%] md:flex-none" onClick={() => openForm({ what: 'add' })}><Plus className="h-5 w-5" aria-hidden />Add to my list</PButton>
              <PButton kind="onBrandOutline" className="flex-[1_1_40%] px-2.5 text-sm md:flex-none md:px-4 md:text-[15px]" onClick={() => openForm({ what: 'deactivate' })}><UserMinus className="h-5 w-5 shrink-0" aria-hidden />Deactivate a doctor</PButton>
              <PButton kind="onBrandOutline" className="flex-[1_1_40%] px-2.5 text-sm md:flex-none md:px-4 md:text-[15px]" onClick={() => openForm({ what: 'edit' })}><Pencil className="h-5 w-5 shrink-0" aria-hidden />Edit doctor data</PButton>
            </div>
          </div>
        </div>
      )}
      {tab === 'planner' ? <div className="mx-auto max-w-[1480px] space-y-4 px-4 py-5"><PlannerTab /></div> : (
        <div className={wrap}>
          {err && <ErrorBox text={err} />}
          {!rows ? !err && <div className="skeleton relative mt-[-58px] h-32 !rounded-[18px]" aria-label="Loading" /> : tab === 'home' ? (
            <>
              <StatusCards rows={all} hints={hints} value="" onPick={(s) => go('requests', s)} className="-mt-[58px]" />
              {returned.map((r) => (
                <div key={r.id} className="mt-3.5 flex flex-wrap items-center gap-3.5 rounded-2xl bg-returned-soft px-4 py-3.5">
                  <div className="min-w-0 flex-[1_1_220px]"><b className="block break-words text-left font-semibold" dir="auto">{view(r).name}</b><span>Your manager asked: <bdi>{r.decision_note}</bdi></span></div>
                  <PButton onClick={() => fix(r)}><Pencil className="h-[18px] w-[18px]" aria-hidden />Fix and resend</PButton>
                </div>
              ))}
              {drafts.length > 0 && (
                <div className="mt-3.5 flex flex-wrap items-center gap-3 rounded-2xl bg-warning-soft px-4 py-3.5">
                  <div className="min-w-0 flex-[1_1_220px]"><b className="block font-semibold">{drafts.length === 1 ? '1 request is not sent yet' : `${drafts.length} requests are not sent yet`}</b><span>Saved, but nobody can see {drafts.length === 1 ? 'it' : 'them'} yet.</span></div>
                  <PButton onClick={() => openForm({ what: 'add', review: true })}>Look first</PButton>
                  <PButton kind="primary" onClick={() => void sendDrafts()}>Send to {me.manager ? 'manager' : 'SFE Team'}</PButton>
                </div>
              )}
              <div className="mb-3 mt-7 flex flex-wrap items-center gap-2.5"><h2 className="mr-auto text-xl font-semibold">Latest requests</h2>{all.length > 0 && <Chip onClick={() => go('requests')}>See all requests</Chip>}</div>
              {latest.length ? <RowList>{latest.map((r) => <Row key={r.id} r={r} onOpen={() => setOpen({ what: 'detail', id: r.id })} />)}</RowList>
                : <Empty title="No requests yet" text="Add your first doctor and follow it here." />}
            </>
          ) : <RequestsPage rows={all} title="All my requests" hints={hints} filter={filter} onFilter={setFilter} onOpen={(r) => setOpen({ what: 'detail', id: r.id })} />}
        </div>
      )}
      {detail && (
        <DetailSheet key={detail.id} r={detail} asRep onClose={() => setOpen(null)} footer={(detail.status === 'draft' || detail.status === 'edit_requested') && (
          <><PButton kind="danger" onClick={() => void del(detail)}>Delete</PButton><PButton kind="primary" onClick={() => fix(detail)}>{detail.status === 'draft' ? 'Edit' : 'Fix and resend'}</PButton></>
        )} />
      )}
      {open && open.what !== 'detail' && !lookups && lookErr && <div className={wrap}><ErrorBox text={`The form could not open: ${lookErr}`} /></div>}
      {open?.what === 'add' && lookups && (
        <AddWizard key={open.item?.id ?? (open.review ? 'review' : 'new')} me={me} lookups={lookups} item={open.item} drafts={drafts} startAtReview={open.review}
          onReload={reload} onEdit={fix} onDelete={(r) => void del(r)} onSent={sent} onClose={() => { setOpen(null); void reload() }} />
      )}
      {(open?.what === 'deactivate' || open?.what === 'edit') && lookups && (
        <DoctorSheet key={`${open.what}${open.item?.id ?? ''}`} kind={open.what} me={me} lookups={lookups} item={open.item} onReload={reload} onSent={sent} onClose={() => setOpen(null)} />
      )}
    </PortalShell>
  )
}
