import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Bell, KeyRound, LogOut, type LucideIcon } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { cn } from '../../lib/utils'
import { changePin, notificationsList, notificationsRead, type Notification, type PortalMe } from './api'
import { pinProblem } from './portalLogic'
import { Block, ErrorBox, PButton, Sheet, inputCls } from './ui'

const LOGO = `${import.meta.env.BASE_URL}assets/cira-logo.png`
export interface NavItem { key: string; label: string; short?: string; icon: LucideIcon; count?: number; onClick: () => void; active?: boolean; action?: boolean }

export const Logo = ({ className }: { className?: string }) => <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white p-0.5', className)}><img src={LOGO} alt="Cira Pharma" className="h-full w-full object-contain" /></span>

export function PinSheet({ onClose }: { onClose: () => void }) {
  const [cur, setCur] = useState('')
  const [a, setA] = useState('')
  const [b, setB] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const p = pinProblem(a) ?? (a !== b ? 'The two PINs do not match' : null)
    if (p) return setErr(p)
    setBusy(true); setErr(null)
    const bad = await changePin(cur, a)
    setBusy(false)
    if (bad) return setErr(bad)
    setDone(true)
  }
  return (
    <Sheet title="Change PIN" onClose={onClose} footer={done ? <PButton kind="primary" onClick={onClose}>Done</PButton> : <PButton kind="primary" type="submit" form="pin-form" disabled={busy}>Save PIN</PButton>}>
      {done ? <div role="status" className="rounded-[13px] bg-success-soft px-4 py-3 font-medium text-success">Your PIN is changed. Use the new one next time.</div> : (
        <form id="pin-form" onSubmit={submit}>
          {([['pin-cur', 'Current PIN', cur, setCur, 'current-password'], ['pin-new', 'New PIN, 4 to 12 digits', a, setA, 'new-password'], ['pin-rep', 'Repeat the new PIN', b, setB, 'new-password']] as const).map(([id, l, v, set, ac]) => (
            <Block key={id} label={l} htmlFor={id}><input id={id} type="password" inputMode="numeric" autoComplete={ac} className={inputCls} value={v} onChange={(e) => set(e.target.value)} /></Block>
          ))}
          <ErrorBox text={err} />
        </form>
      )}
    </Sheet>
  )
}

/** Header, navigation (top on a computer, bottom bar on a phone), notifications and PIN. */
export default function PortalShell({ me, nav, onOpenRequest, onRefresh, children }: { me: PortalMe; nav: NavItem[]; onOpenRequest: (id: number) => boolean; onRefresh: () => void; children: ReactNode }) {
  const [notes, setNotes] = useState<Notification[]>([])
  const [panel, setPanel] = useState<'notes' | 'pin' | null>(null)
  const load = useCallback(() => { notificationsList().then(setNotes).catch(() => undefined) }, [])
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])
  const unread = notes.filter((n) => !n.is_read).length
  const openNotes = () => { setPanel('notes'); onRefresh(); if (unread) void notificationsRead().catch(() => undefined) }
  const closeNotes = () => { setPanel(null); load() }
  const ib = 'relative grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-muted hover:bg-accent'
  return (
    <div className="brand-cira min-h-screen bg-background text-[15px] leading-normal text-foreground">
      <header className="sticky top-0 z-30 border-b bg-card">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center gap-3 px-4 md:px-6">
          <Logo />
          <div className="min-w-0 leading-tight"><b className="block truncate font-semibold">{me.name}</b><span className="block truncate text-13 text-muted-foreground">{me.role === 'rep' ? 'Medical rep' : 'Manager'}{me.line ? ` · ${me.line}` : ''}{me.box ? ` · ${me.box}` : ''}</span></div>
          <nav aria-label="Main" className="ml-auto hidden gap-1 md:flex">
            {nav.filter((n) => !n.action).map((n) => (
              <button key={n.key} type="button" aria-current={n.active ? 'page' : undefined} onClick={n.onClick} className={cn('flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl px-4', n.active ? 'bg-accent font-semibold text-accent-foreground' : 'text-muted-foreground hover:bg-muted')}>
                {n.label}{!!n.count && <span className="tnum rounded-[9px] bg-warning-soft px-1.5 text-xs font-semibold leading-5 text-warning">{n.count}</span>}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex gap-1.5 md:ml-0">
            <button type="button" className={ib} aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={openNotes}><Bell className="h-5 w-5" aria-hidden />{unread > 0 && <span className="tnum absolute -right-1 -top-1 min-w-5 rounded-full bg-brand-red px-1 text-center text-white text-[11px] font-semibold leading-5">{unread}</span>}</button>
            <button type="button" className={ib} aria-label="Change PIN" onClick={() => setPanel('pin')}><KeyRound className="h-5 w-5" aria-hidden /></button>
            <button type="button" className={ib} aria-label="Log out" onClick={() => void supabase.auth.signOut()}><LogOut className="h-5 w-5" aria-hidden /></button>
          </div>
        </div>
      </header>
      <main className="pb-28 md:pb-12">{children}</main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid auto-cols-fr grid-flow-col border-t bg-card px-2 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-1.5 md:hidden">
        {nav.map((n) => (
          <button key={n.key} type="button" aria-current={n.active ? 'page' : undefined} onClick={n.onClick} className={cn('relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl text-13', n.action ? 'bg-primary text-primary-foreground' : n.active ? 'font-semibold text-primary' : 'text-muted-foreground')}>
            <n.icon className="h-[22px] w-[22px]" aria-hidden />{n.short ?? n.label}
            {!!n.count && <span className="tnum absolute left-1/2 top-0.5 ml-2 rounded-[9px] bg-warning-soft px-1.5 text-[11px] font-semibold leading-[18px] text-warning">{n.count}</span>}
          </button>
        ))}
      </nav>
      {panel === 'pin' && <PinSheet onClose={() => setPanel(null)} />}
      {panel === 'notes' && (
        <Sheet title="Notifications" onClose={closeNotes}>
          {notes.length === 0 ? <p className="py-10 text-center text-muted-foreground">No notifications yet</p> : (
            <ul className="divide-y overflow-hidden rounded-[18px] border">
              {notes.map((n) => (
                <li key={n.id}><button type="button" className={cn('flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start hover:bg-muted/50', !n.is_read && 'bg-accent/60')} onClick={() => { closeNotes(); if (n.request_id) onOpenRequest(n.request_id) }}>
                  <span className="min-w-0 flex-1 break-words"><bdi>{n.message}</bdi></span><span className="shrink-0 text-13 text-muted-foreground">{new Date(n.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' })}</span>
                </button></li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </div>
  )
}
