import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, Home, List, MapPin, Pencil, Pill, Plus, Sparkles, UserMinus } from 'lucide-react'
import AddWizard from './AddWizard'
import DoctorSheet from './DoctorSheet'
import PlannerTab from './PlannerTab'
import { DetailSheet, RequestsPage, StatusCards, view } from './Requests'
import PortalShell from './Shell'
import { deleteItem, portalLookups, submitItems, type Lookups, type PortalMe, type PortalRequest } from './api'
import { totals, type MainStatus } from './portalLogic'
import { Empty, ErrorBox, PButton, notify } from './ui'
import { ActionCard, Hero, ListArt, PlanArt, jump } from './home/Hero'
import HomeSections from './home/HomeSections'
import { greeting } from './home/homeLogic'
import { useRequests } from './useRequests'

type Tab = 'home' | 'requests' | 'planner'
type Open = { what: 'detail'; id: number } | { what: 'add'; item?: PortalRequest; review?: boolean } | { what: 'deactivate' | 'edit'; item?: PortalRequest }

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
        <>
          <Hero hello={greeting(me.name, new Date().getHours())} title="Your list, your plan, your month." text="Send a request, build your plan, and see your territory and product prices in one place."
            orbs={[{ label: 'List addition', icon: Plus, onClick: () => openForm({ what: 'add' }) }, { label: 'My AI plan', icon: Sparkles, onClick: () => go('planner') }, { label: 'My territory', icon: MapPin, onClick: () => jump('ph-territory') }, { label: 'My products', icon: Pill, red: true, onClick: () => jump('ph-products') }]} />
          <div className={`${wrap} relative -mt-14 md:-mt-16`}>
            <div className="grid gap-3 md:grid-cols-2 md:gap-[18px]">
              <ActionCard strong title="Add doctors to my list" text="Clinics, centers, hospitals and pharmacies. Send them all in one go." cta="Start a list addition" art={<ListArt />} onClick={() => openForm({ what: 'add' })} />
              <ActionCard title="Plan my month with AI" text="It reads your own visit history and drafts every day. You drag, change and save." cta="Build my plan" art={<PlanArt />} onClick={() => go('planner')} />
            </div>
            <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
              <PButton className="flex-1 px-2.5 text-sm md:flex-none md:px-4 md:text-[15px]" onClick={() => openForm({ what: 'deactivate' })}><UserMinus className="h-5 w-5 shrink-0" aria-hidden />Deactivate a doctor</PButton>
              <PButton className="flex-1 px-2.5 text-sm md:flex-none md:px-4 md:text-[15px]" onClick={() => openForm({ what: 'edit' })}><Pencil className="h-5 w-5 shrink-0" aria-hidden />Edit doctor data</PButton>
            </div>
          </div>
        </>
      )}
      {tab === 'planner' ? <div className="mx-auto max-w-[1480px] space-y-4 px-4 py-5"><PlannerTab /></div> : (
        <div className={wrap}>
          {err && <ErrorBox text={err} />}
          {!rows ? !err && <div className="skeleton mt-10 h-32 !rounded-[18px]" aria-label="Loading" /> : tab === 'home' ? (
            <>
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
              <h2 className="mb-3 mt-10 text-2xl font-semibold">My requests<span className="tnum ml-2 text-base font-medium text-muted-foreground">{totals(all).sent} sent</span></h2>
              <StatusCards rows={all} hints={hints} value="" onPick={(s) => go('requests', s)} />
            </>
          ) : <RequestsPage rows={all} title="All my requests" hints={hints} filter={filter} onFilter={setFilter} onOpen={(r) => setOpen({ what: 'detail', id: r.id })} />}
        </div>
      )}
      {tab === 'home' && <HomeSections />}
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
