import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Check, Home, Inbox, List, MapPin, Pill, Users, X } from 'lucide-react'
import { cn, initials } from '../../lib/utils'
import { DetailSheet, GroupBar, RequestsPage, StatusCards, dupText, view } from './Requests'
import PortalShell from './Shell'
import { managerDecide, managerDups, managerUndo, type Decision, type DupHint, type PortalMe, type PortalRequest } from './api'
import { dayText, groupByType, type MainStatus } from './portalLogic'
import { Block, Chip, Empty, ErrorBox, PButton, Sheet, inputCls, notify } from './ui'
import { ActionCard, Hero, ListArt, SignsArt, jump } from './home/Hero'
import HomeSections from './home/HomeSections'
import { greeting } from './home/homeLogic'
import { useRequests } from './useRequests'

type Tab = 'home' | 'review' | 'history'
const HINTS: Record<MainStatus, string> = { under_manager: 'Waiting for you', under_sfe: 'Approved by you', completed: 'Added to the CRM', rejected: 'With the reason' }
const QUICK = ['Already on another rep’s list', 'Outside your territory', 'Not a target speciality']
const count = (n: number) => (n === 1 ? '1 request' : `${n} requests`)

function ReasonSheet({ n, busy, onDone, onClose }: { n: number; busy: boolean; onDone: (reason: string) => void; onClose: () => void }) {
  const [why, setWhy] = useState('')
  return (
    <Sheet title={`Why do you reject ${n === 1 ? 'it' : `these ${n} requests`}?`} onClose={onClose}
      footer={<><PButton onClick={onClose}>Cancel</PButton><PButton kind="reject" disabled={busy || !why.trim()} onClick={() => onDone(why.trim())}>Reject</PButton></>}>
      <p>A rejected request is closed. The rep sees your reason.</p>
      <Block label="Quick reasons"><div className="flex flex-wrap gap-2">{QUICK.map((q) => <Chip key={q} on={why === q} onClick={() => setWhy(q)}>{q}</Chip>)}</div></Block>
      <Block label="Reason the rep will see" htmlFor="p-why"><textarea id="p-why" rows={3} dir="auto" className={inputCls} value={why} onChange={(e) => setWhy(e.target.value)} /></Block>
    </Sheet>
  )
}

/** Requests of one rep and one type: closed until the manager opens it. */
function ReviewGroup({ type, n, picked, children }: { type: string; n: number; picked: number; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section aria-label={type} className="overflow-hidden rounded-[18px] border bg-card">
      <GroupBar type={type} sub={`${count(n)} to review${picked ? `, ${picked} selected` : ''}`} open={open} onToggle={() => setOpen(!open)} />
      {open && <ul className="divide-y">{children}</ul>}
    </section>
  )
}

export default function ManagerView({ me }: { me: PortalMe }) {
  const { rows, err, reload } = useRequests()
  const [dups, setDups] = useState<Map<number, DupHint>>(new Map())
  const [tab, setTab] = useState<Tab>('home')
  const [filter, setFilter] = useState<MainStatus | ''>('')
  const [who, setWho] = useState<number | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [openId, setOpenId] = useState<number | null>(null)
  const [ask, setAsk] = useState<number[] | null>(null) // requests waiting for a reject reason
  const [busy, setBusy] = useState(false)

  const all = useMemo(() => rows ?? [], [rows])
  const pending = useMemo(() => all.filter((r) => r.status === 'under_manager'), [all])
  // a hint only: when it cannot load, the review still works
  const loadDups = useCallback(() => { managerDups().then((d) => setDups(new Map(d.map((x) => [x.request_id, x])))).catch(() => undefined) }, [])
  useEffect(() => { if (pending.length) loadDups() }, [pending, loadDups])
  const reps = useMemo(() => {
    const m = new Map<number, PortalRequest[]>()
    for (const r of pending) m.set(r.rep_id, [...(m.get(r.rep_id) ?? []), r])
    return [...m.values()].map((list) => list.sort((a, b) => a.updated_at.localeCompare(b.updated_at))).sort((a, b) => a[0].updated_at.localeCompare(b[0].updated_at))
  }, [pending])
  const shown = reps.some((l) => l[0].rep_id === who) ? reps.filter((l) => l[0].rep_id === who) : reps
  const picked = pending.filter((r) => sel.has(r.id)).map((r) => r.id)
  const mark = (ids: number[], on: boolean) => setSel((p) => { const n = new Set(p); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n })

  const undo = async (ids: number[]) => {
    try { await managerUndo(ids); notify.ok('Taken back. It is waiting for you again.') } catch (x) { notify.bad((x as Error).message) }
    void reload()
  }
  const decide = async (ids: number[], action: Decision, reason = '') => {
    setBusy(true)
    try {
      const done = await managerDecide(ids, action, reason)
      setAsk(null); setOpenId(null); setSel(new Set())
      notify.ok(`${count(done.length)} ${action === 'approve' ? 'approved and sent to SFE' : 'rejected'}`, { duration: 10000, action: { label: 'Undo', onClick: () => void undo(done) } })
    } catch (x) { notify.bad((x as Error).message) }
    await reload()
    setBusy(false)
  }

  const go = (t: Tab, f: MainStatus | '' = '') => { setTab(t); setFilter(f); window.scrollTo(0, 0); void reload() }
  const nav = [
    { key: 'home', label: 'Home', icon: Home, active: tab === 'home', onClick: () => go('home') },
    { key: 'review', label: 'To review', icon: Inbox, count: pending.length, active: tab === 'review', onClick: () => go('review') },
    { key: 'history', label: 'History', icon: List, active: tab === 'history', onClick: () => go('history') },
  ]
  const detail = all.find((r) => r.id === openId)
  const act = 'inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold disabled:opacity-45 lg:flex-none lg:text-[15px]'
  const repBtn = (key: string, on: boolean, ini: string, name: string, n: number, onClick: () => void) => (
    <button key={key} type="button" aria-pressed={on} onClick={onClick} className={cn('flex min-h-14 shrink-0 items-center gap-2.5 rounded-[14px] border-2 bg-card px-3 py-1.5 text-start md:w-full', on ? 'border-primary' : 'border-transparent md:bg-transparent md:hover:bg-card')}>
      <span aria-hidden className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-xl bg-accent text-13 font-semibold text-accent-foreground">{ini}</span>
      <span className="min-w-0 flex-1 leading-tight md:break-words">{name}</span><span className="tnum rounded-[9px] bg-warning-soft px-2 py-0.5 font-semibold text-warning">{n}</span>
    </button>
  )
  return (
    <PortalShell me={me} nav={nav} onRefresh={() => void reload()} onOpenRequest={(id) => { if (!all.some((r) => r.id === id)) return false; setOpenId(id); return true }}>
      {tab === 'home' && (
        <>
          <Hero hello={greeting(me.name, new Date().getHours())} title={!rows || !pending.length ? 'Your team, their list, one place.' : pending.length === 1 ? 'One request is waiting for your answer.' : `${pending.length} requests are waiting for your answer.`} text="Decide on requests, see who covers what, and check product prices in one place."
            orbs={[{ label: 'Requests', icon: Inbox, onClick: () => go('review') }, { label: 'My team', icon: MapPin, onClick: () => jump('ph-territory') }, { label: 'SFE Team', icon: Users, onClick: () => jump('ph-team') }, { label: 'Products', icon: Pill, red: true, onClick: () => jump('ph-products') }]} />
          <div className="relative mx-auto -mt-14 max-w-[1120px] px-4 md:-mt-16 md:px-6">
            <div className="grid gap-3 md:grid-cols-2 md:gap-[18px]">
              <ActionCard strong title={pending.length ? `Review ${count(pending.length)}` : 'Review requests'} text="Additions and deactivations from your reps. Approve one, or all of a rep at once." cta="Open requests" art={<ListArt />} onClick={() => go('review')} />
              <ActionCard title="See my team on the ground" text="Each rep, their territories and the Arabic names of the areas they cover." cta="Open my team" art={<SignsArt />} onClick={() => jump('ph-territory')} />
            </div>
            <ErrorBox text={err} />
            <h2 className="mb-3 mt-10 text-2xl font-semibold">My team’s requests</h2>
            {rows ? <StatusCards rows={all} hints={HINTS} value="" onPick={(s) => (s === 'under_manager' ? go('review') : go('history', s))} /> : !err && <div className="skeleton h-32 !rounded-[18px]" aria-label="Loading" />}
          </div>
          <HomeSections manager />
        </>
      )}
      {tab !== 'home' && <div className="mx-auto max-w-[1120px] px-4 md:px-6">
        <h1 className="sr-only">{tab === 'review' ? 'Requests to review' : 'History'}</h1>
        <ErrorBox text={err} />
        {!rows ? !err && <div className="skeleton mt-6 h-64 !rounded-[18px]" aria-label="Loading" /> : tab === 'history'
          ? <RequestsPage rows={all} title="All team requests" hints={HINTS} filter={filter} onFilter={setFilter} showRep onOpen={(r) => setOpenId(r.id)} />
          : pending.length === 0 ? <div className="mt-6"><Empty title="All caught up" text="No request is waiting for you. Open History to follow what you decided." /></div> : (
            <div className="grid items-start gap-4 pt-5 md:grid-cols-[230px_minmax(0,1fr)] md:gap-6 md:pt-6">
              <nav aria-label="Medical reps" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 md:sticky md:top-20 md:mx-0 md:max-h-[calc(100vh-6rem)] md:flex-col md:overflow-y-auto md:px-0">
                {repBtn('all', shown === reps, 'All', 'All reps', pending.length, () => setWho(null))}
                {reps.map((l) => repBtn(String(l[0].rep_id), shown !== reps && who === l[0].rep_id, initials(l[0].rep_name), l[0].rep_name, l.length, () => setWho(l[0].rep_id)))}
              </nav>
              <div className="min-w-0 space-y-7 pb-24">
                {shown.map((list) => {
                  const ids = list.map((r) => r.id), full = ids.every((i) => sel.has(i))
                  return (
                    <section key={list[0].rep_id}>
                      <div className="mb-2.5 flex flex-wrap items-center gap-2.5">
                        <div className="min-w-0 flex-[1_1_100%] sm:flex-[1_1_160px]"><h2 className="text-lg font-semibold">{list[0].rep_name}</h2><span className="text-13 text-muted-foreground">{list[0].box ? `${list[0].box} · ` : ''}{count(list.length)}, {list.length > 1 && 'oldest '}sent {dayText(list[0].updated_at)}</span></div>
                        <PButton className="flex-1 sm:flex-none" onClick={() => mark(ids, !full)}>{full ? 'Unselect' : 'Select all'}</PButton>
                        <PButton kind="primary" className="flex-1 sm:flex-none" disabled={busy} onClick={() => void decide(ids, 'approve')}><Check className="h-[18px] w-[18px]" aria-hidden />{list.length === 1 ? 'Approve it' : `Approve all ${list.length}`}</PButton>
                      </div>
                      <div className="space-y-3">
                        {groupByType(list).map(([type, rows]) => (
                          <ReviewGroup key={type} type={type} n={rows.length} picked={rows.filter((r) => sel.has(r.id)).length}>
                            {rows.map((r) => {
                              const v = view(r), d = dups.get(r.id)
                              return (
                                <li key={r.id} className={cn('flex flex-wrap items-center gap-x-3.5 gap-y-2.5 p-3.5 lg:flex-nowrap lg:px-[18px]', sel.has(r.id) && 'bg-accent/60')}>
                                  <label className="-m-2 grid h-11 w-10 shrink-0 cursor-pointer place-items-center"><input type="checkbox" className="h-[22px] w-[22px] accent-[hsl(var(--primary))]" aria-label={`Select ${v.name}`} checked={sel.has(r.id)} onChange={(e) => mark([r.id], e.target.checked)} /></label>
                                  <button type="button" onClick={() => setOpenId(r.id)} className="min-w-0 flex-1 text-left">
                                    <span className="block break-words font-semibold" dir="auto" style={{ textAlign: 'left' }}>{v.name}</span>
                                    <span className="block text-13 text-muted-foreground">{v.line}</span>
                                    <span className="block text-13 text-muted-foreground">{[v.place, `Sent ${dayText(r.updated_at)}`].filter(Boolean).join(' · ')}</span>
                                    {d && <span className="mt-0.5 block text-13 font-medium text-warning">{dupText(d)}</span>}
                                  </button>
                                  <div className="flex w-full gap-2 lg:w-auto">
                                    <button type="button" disabled={busy} className={cn(act, 'bg-danger text-card')} onClick={() => setAsk([r.id])}><X className="h-[17px] w-[17px]" aria-hidden />Reject</button>
                                    <button type="button" disabled={busy} className={cn(act, 'bg-primary text-primary-foreground')} onClick={() => void decide([r.id], 'approve')}><Check className="h-[18px] w-[18px]" aria-hidden />Approve</button>
                                  </div>
                                </li>
                              )
                            })}
                          </ReviewGroup>
                        ))}
                      </div>
                    </section>
                  )
                })}
              </div>
            </div>
          )}
      </div>}
      {tab === 'review' && picked.length > 0 && !detail && !ask && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[84px] z-30 flex justify-center px-2 md:bottom-5">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-[18px] bg-foreground py-2 pl-3.5 pr-2 text-sm text-background shadow-pop md:gap-2">
            <b className="tnum font-semibold">{picked.length} selected</b>
            <PButton kind="primary" className="min-h-11 px-3 text-sm" disabled={busy} onClick={() => void decide(picked, 'approve')}>Approve</PButton>
            <PButton kind="reject" className="min-h-11 px-3 text-sm" disabled={busy} onClick={() => setAsk(picked)}>Reject</PButton>
            <button type="button" onClick={() => setSel(new Set())} className="min-h-11 px-1.5 font-semibold md:px-2">Clear</button>
          </div>
        </div>
      )}
      {detail && !ask && (
        <DetailSheet key={detail.id} r={detail} dup={detail.status === 'under_manager' ? dups.get(detail.id) : undefined} onClose={() => setOpenId(null)} footer={detail.status === 'under_manager' && (
          <><PButton kind="reject" disabled={busy} onClick={() => setAsk([detail.id])}>Reject</PButton><PButton kind="primary" disabled={busy} onClick={() => void decide([detail.id], 'approve')}>Approve</PButton></>
        )} />
      )}
      {ask && <ReasonSheet n={ask.length} busy={busy} onClose={() => setAsk(null)} onDone={(why) => void decide(ask, 'reject', why)} />}
    </PortalShell>
  )
}
