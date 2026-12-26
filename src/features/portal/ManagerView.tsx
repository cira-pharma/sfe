import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Inbox, List, Undo2, X } from 'lucide-react'
import { cn, initials } from '../../lib/utils'
import { DetailSheet, RequestsPage, dupText, view } from './Requests'
import PortalShell from './Shell'
import { managerDecide, managerDups, managerUndo, type Decision, type DupHint, type PortalMe, type PortalRequest } from './api'
import { dayText, groupByType, type MainStatus } from './portalLogic'
import { Block, Chip, Empty, ErrorBox, PButton, Sheet, inputCls, notify } from './ui'
import { useRequests } from './useRequests'

const HINTS: Record<MainStatus, string> = { under_manager: 'Waiting for you', under_sfe: 'Approved by you', completed: 'Added to the CRM', rejected: 'With the reason' }
const QUICK = {
  reject: ['Already on another rep’s list', 'Outside your territory', 'Not a target speciality'],
  edit: ['Complete the address', 'Check the doctor name', 'Choose the right brick'],
}
const count = (n: number) => (n === 1 ? '1 request' : `${n} requests`)

function ReasonSheet({ action, n, busy, onDone, onClose }: { action: 'reject' | 'edit'; n: number; busy: boolean; onDone: (reason: string) => void; onClose: () => void }) {
  const [why, setWhy] = useState('')
  const rej = action === 'reject'
  return (
    <Sheet title={rej ? `Why do you reject ${n === 1 ? 'it' : `these ${n} requests`}?` : 'What should the rep change?'} onClose={onClose}
      footer={<><PButton onClick={onClose}>Cancel</PButton><PButton kind={rej ? 'danger' : 'primary'} disabled={busy || !why.trim()} onClick={() => onDone(why.trim())}>{rej ? 'Reject' : 'Return to rep'}</PButton></>}>
      <p>{rej ? 'A rejected request is closed. The rep sees your reason.' : 'The request goes back to the rep to correct it and send it again.'}</p>
      <Block label="Quick reasons"><div className="flex flex-wrap gap-2">{QUICK[action].map((q) => <Chip key={q} on={why === q} onClick={() => setWhy(q)}>{q}</Chip>)}</div></Block>
      <Block label={rej ? 'Reason the rep will see' : 'Your note to the rep'} htmlFor="p-why"><textarea id="p-why" rows={3} dir="auto" className={inputCls} value={why} onChange={(e) => setWhy(e.target.value)} /></Block>
    </Sheet>
  )
}

export default function ManagerView({ me }: { me: PortalMe }) {
  const { rows, err, reload } = useRequests()
  const [dups, setDups] = useState<Map<number, DupHint>>(new Map())
  const [tab, setTab] = useState<'review' | 'history'>('review')
  const [filter, setFilter] = useState<MainStatus | ''>('')
  const [who, setWho] = useState<number | null>(null)
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [openId, setOpenId] = useState<number | null>(null)
  const [ask, setAsk] = useState<{ ids: number[]; action: 'reject' | 'edit' } | null>(null)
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
      notify.ok(`${count(done.length)} ${action === 'approve' ? 'approved and sent to SFE' : action === 'reject' ? 'rejected' : 'returned to the rep'}`, { duration: 10000, action: { label: 'Undo', onClick: () => void undo(done) } })
    } catch (x) { notify.bad((x as Error).message) }
    await reload()
    setBusy(false)
  }

  const go = (t: 'review' | 'history') => { setTab(t); setFilter(''); window.scrollTo(0, 0); void reload() }
  const nav = [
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
      <div className="mx-auto max-w-[1120px] px-4 md:px-6">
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
                          <div key={type}>
                            <h3 className="mb-1.5 text-sm font-semibold text-muted-foreground">{type} ({rows.length})</h3>
                          <ul className="divide-y overflow-hidden rounded-[18px] border bg-card">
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
                                    <button type="button" disabled={busy} className={cn(act, 'bg-danger-soft text-danger')} onClick={() => setAsk({ ids: [r.id], action: 'reject' })}><X className="h-[17px] w-[17px]" aria-hidden />Reject</button>
                                    <button type="button" disabled={busy} className={cn(act, 'bg-returned-soft text-returned')} onClick={() => setAsk({ ids: [r.id], action: 'edit' })}><Undo2 className="h-[17px] w-[17px]" aria-hidden />Return</button>
                                    <button type="button" disabled={busy} className={cn(act, 'bg-primary text-primary-foreground')} onClick={() => void decide([r.id], 'approve')}><Check className="h-[18px] w-[18px]" aria-hidden />Approve</button>
                                  </div>
                                </li>
                              )
                            })}
                          </ul>
                          </div>
                        ))}
                      </div>
                    </section>
                  )
                })}
              </div>
            </div>
          )}
      </div>
      {tab === 'review' && picked.length > 0 && !detail && !ask && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[84px] z-30 flex justify-center px-2 md:bottom-5">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-[18px] bg-foreground py-2 pl-3.5 pr-2 text-sm text-background shadow-pop md:gap-2">
            <b className="tnum font-semibold">{picked.length} selected</b>
            <PButton kind="primary" className="min-h-11 px-3 text-sm" disabled={busy} onClick={() => void decide(picked, 'approve')}>Approve</PButton>
            {([['Return', () => setAsk({ ids: picked, action: 'edit' })], ['Reject', () => setAsk({ ids: picked, action: 'reject' })], ['Clear', () => setSel(new Set())]] as [string, () => void][]).map(([l, f]) => <button key={l} type="button" onClick={f} className="min-h-11 px-1.5 font-semibold md:px-2">{l}</button>)}
          </div>
        </div>
      )}
      {detail && !ask && (
        <DetailSheet key={detail.id} r={detail} dup={detail.status === 'under_manager' ? dups.get(detail.id) : undefined} onClose={() => setOpenId(null)} footer={detail.status === 'under_manager' && (
          <><PButton kind="danger" disabled={busy} onClick={() => setAsk({ ids: [detail.id], action: 'reject' })}>Reject</PButton><PButton disabled={busy} onClick={() => setAsk({ ids: [detail.id], action: 'edit' })}>Return for edit</PButton><PButton kind="primary" disabled={busy} onClick={() => void decide([detail.id], 'approve')}>Approve</PButton></>
        )} />
      )}
      {ask && <ReasonSheet action={ask.action} n={ask.ids.length} busy={busy} onClose={() => setAsk(null)} onDone={(why) => void decide(ask.ids, ask.action, why)} />}
    </PortalShell>
  )
}
