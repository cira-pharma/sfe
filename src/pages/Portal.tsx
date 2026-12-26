import '@fontsource-variable/alexandria'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Bell, Download, Loader2, LogOut, UserCog } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { downloadXlsxTables } from '../lib/xlsxExport'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/misc'
import { cn } from '../lib/utils'
import { codeSignIn, exportRows, notificationsList, notificationsRead, portalMe, sfeDecide, type ExportRow, type Notification, type PortalMe, type PortalRequest } from '../features/portal/api'
import { KIND_LABEL, STATUS_LABEL } from '../features/portal/portalLogic'
import { Accordion, RequestTable, StatusCounts, rowCells } from '../features/portal/RequestList'
import ManagerView from '../features/portal/ManagerView'
import RepView from '../features/portal/RepView'
import { Logo } from '../features/portal/Shell'
import { useRequests } from '../features/portal/useRequests'
import { Block, ErrorBox, PButton, inputCls } from '../features/portal/ui'
import { useAuth } from '../context/AuthContext'

const fail = (x: unknown) => window.alert((x as Error).message)

function NotificationBell() {
  const [rows, setRows] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const load = useCallback(() => { notificationsList().then(setRows).catch(() => undefined) }, [])
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])
  const unread = rows.filter((r) => !r.is_read).length
  const toggle = () => {
    setOpen((v) => !v)
    if (!open && unread) void notificationsRead().then(() => setTimeout(load, 1500))
  }
  return (
    <div className="relative">
      <Button size="sm" onClick={toggle} aria-label="Notifications">
        <Bell className="h-4 w-4" aria-hidden />
        {unread > 0 && <span className="rounded-full bg-danger px-1.5 text-[10px] font-semibold text-white">{unread}</span>}
      </Button>
      {open && (
        <div className="absolute right-0 top-10 z-30 max-h-96 w-80 max-w-[85vw] overflow-y-auto rounded-card border bg-card shadow-xl">
          {rows.length === 0 && <div className="p-4 text-center text-sm text-muted-foreground">No notifications</div>}
          {rows.map((n) => (
            <div key={n.id} className={cn('border-b px-3 py-2 text-sm last:border-0', !n.is_read && 'bg-accent/50')}>
              <div>{n.message}</div>
              <div className="text-xs text-muted-foreground">{new Date(n.created_at).toLocaleString()}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** SFE Team header (the rep and the manager use features/portal/Shell). */
function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-muted/30">
      <header className="sticky top-0 z-20 border-b bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">CIRA · List Updates</div>
            <div className="truncate text-xs text-muted-foreground">SFE Team</div>
          </div>
          <div className="flex gap-1">
            <NotificationBell />
            <Button size="sm" onClick={() => { window.location.hash = '#/' }}><UserCog className="h-4 w-4" aria-hidden /> Hub</Button>
            <Button size="sm" onClick={() => void supabase.auth.signOut()} aria-label="Log out"><LogOut className="h-4 w-4" aria-hidden /></Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5">{children}</main>
    </div>
  )
}

function PortalLogin() {
  const [code, setCode] = useState('')
  const [pin, setPin] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(await codeSignIn(code, pin))
    setBusy(false)
  }
  return (
    <div className="brand-cira flex min-h-screen items-center justify-center bg-brand p-4 text-[15px] text-foreground">
      <div className="w-full max-w-sm rounded-[22px] bg-card p-6 shadow-pop">
        <Logo className="h-16 w-16 border" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Rep Portal</h1>
        <p className="mt-1 text-muted-foreground">Sign in with your employee code and PIN.</p>
        <form onSubmit={submit}>
          <Block label="Employee code" htmlFor="p-code"><input id="p-code" required autoComplete="username" autoCapitalize="characters" className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} /></Block>
          <Block label="PIN" htmlFor="p-pin"><input id="p-pin" required type="password" inputMode="numeric" autoComplete="current-password" className={inputCls} value={pin} onChange={(e) => setPin(e.target.value)} /></Block>
          <ErrorBox text={err} />
          <PButton type="submit" kind="primary" className="mt-6 w-full" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Sign in</PButton>
        </form>
        <a href="#/login" className="mt-3 block py-2 text-center text-13 text-muted-foreground underline">SFE Team sign-in (email)</a>
      </div>
    </div>
  )
}

/* ---------------------------------- SFE ---------------------------------- */

const category = (r: PortalRequest) => (r.kind === 'add' ? (r.account_type ?? 'New account') : KIND_LABEL[r.kind])

/** Same columns, same order as the CRM templates (Addition_Template.xls / Deactivation_Pulpo_Template.xls). */
function exportSheets(data: ExportRow[], byId: Map<number, PortalRequest>) {
  const sheets: { name: string; rows: Record<string, string | number | null>[] }[] = []
  const put = (name: string, row: Record<string, string | number | null>) => {
    const n = name.slice(0, 31)
    let s = sheets.find((x) => x.name === n)
    if (!s) { s = { name: n, rows: [] }; sheets.push(s) }
    s.rows.push(row)
  }
  const v = (x: unknown) => (x ?? null) as string | number | null
  for (const d of data) {
    if (d.kind === 'add') {
      const phone = String(d.phone ?? '')
      // same names as the tables: clinic = "عيادة" + doctor, no-name request = hospital as the account and the clinic as the doctor
      const req = byId.get(Number(d.id))
      const cells = req ? rowCells(req) : null
      const dash = (x: string | undefined) => (x && x !== '—' ? x : null)
      put(`Add ${d.account_type} ${d.line}`, {
        Name: dash(cells?.account) ?? v(d.account_name) ?? v(d.doctor_name), Address: v(d.address), Phone: v(d.phone), Fax: null, Mobile: /^01/.test(phone) ? phone : null,
        Notes: v(d.notes), Territory: v(d.territory), 'Ter. ID': v(d.crm_territory_id), Brick: v(d.brick), 'Brick ID': v(d.crm_brick_id),
        'Doctor Name': dash(cells?.doctor) ?? v(d.doctor_name), Specialty: v(d.speciality), 'Specialty ID': v(d.crm_speciality_id), Tel: null, Email: null, '': null,
        Class: v(d.class), 'Class ID': v(d.crm_class_id) })
    } else if (d.kind === 'deactivate') {
      put(`Deactivate ${d.line}`, {
        Line: v(d.line), 'Line ID': v(d.crm_line_id), 'Account Name': v(d.current_account), 'Account ID': v(d.account_id),
        'Doctor Name': v(d.current_doctor), 'Doctor ID': v(d.doctor_ext_id), 'Account Type': v(d.current_account_type), 'Acc Type ID': v(d.crm_current_acc_type_id) })
    } else {
      const c = (d.changes ?? {}) as Record<string, { old: string | null; new: string }>
      put(`Edit ${d.line}`, { Line: v(d.line), 'Line ID': v(d.crm_line_id), 'Account Name': v(d.current_account), 'Account ID': v(d.account_id),
        'Doctor Name': v(d.current_doctor), 'Doctor ID': v(d.doctor_ext_id), 'New name': c.doctor_name?.new ?? null, 'New phone': c.phone?.new ?? null,
        'New address': c.address?.new ?? null, 'New speciality': c.speciality?.new ?? null, 'New class': c.class?.new ?? null,
        'New territory': c.territory?.new ?? null, 'New brick': c.brick?.new ?? null, Notes: v(d.notes) })
    }
  }
  return sheets
}

function SfeView() {
  const { rows, err, reload } = useRequests()
  const [status, setStatus] = useState('actionable')
  const [line, setLine] = useState('')
  const [month, setMonth] = useState('')
  const [sel, setSel] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const all = useMemo(() => rows ?? [], [rows])
  const lines = [...new Set(all.map((r) => r.line).filter(Boolean))] as string[]
  const months = [...new Set(all.map((r) => r.month).filter(Boolean))] as string[]
  const filtered = all.filter((r) =>
    (status === 'actionable' ? ['under_sfe', 'in_progress'].includes(r.status) : status === 'all' || r.status === status) &&
    (!line || r.line === line) && (!month || r.month === month))

  const tree = useMemo(() => {
    const t = new Map<string, Map<string, PortalRequest[]>>()
    for (const r of filtered) {
      const c = category(r); const l = r.line ?? '—'
      if (!t.has(c)) t.set(c, new Map())
      const cm = t.get(c)!
      cm.set(l, [...(cm.get(l) ?? []), r])
    }
    for (const cm of t.values()) for (const [l, v] of cm) cm.set(l, v.sort((x, y) => (x.manager_name ?? '').localeCompare(y.manager_name ?? '') || x.rep_name.localeCompare(y.rep_name) || x.id - y.id))
    return t
  }, [filtered])

  const toggle = (ids: number[], on: boolean) => setSel((p) => { const n = new Set(p); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n })
  const ids = [...sel].filter((i) => all.find((r) => r.id === i && ['under_sfe', 'in_progress'].includes(r.status)))
  const act = async (a: 'progress' | 'complete' | 'reject') => {
    if (!ids.length) return
    let reason = ''
    if (a === 'reject') { reason = window.prompt('Reason for rejecting (final):') ?? ''; if (!reason.trim()) return }
    setBusy(true)
    try { await sfeDecide(ids, a, reason); setSel(new Set()); reload() } catch (x) { fail(x) }
    setBusy(false)
  }
  const exportIds = async (list: number[], name: string) => {
    if (!list.length) return
    setBusy(true)
    try {
      const sheets = exportSheets(await exportRows(list), new Map(all.map((r) => [r.id, r])))
      await downloadXlsxTables(`${name}_${new Date().toISOString().slice(0, 10)}.xlsx`, sheets as never)
    } catch (x) { fail(x) }
    setBusy(false)
  }
  const exportSel = () => exportIds(ids, 'List_Updates')
  const sel_ = 'h-9 rounded-control border bg-card px-2 text-sm'

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <select className={sel_} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="actionable">To process</option><option value="all">All statuses</option>
          {Object.entries(STATUS_LABEL).filter(([k]) => k !== 'draft').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className={sel_} value={line} onChange={(e) => setLine(e.target.value)}><option value="">All lines</option>{lines.map((l) => <option key={l}>{l}</option>)}</select>
        <select className={sel_} value={month} onChange={(e) => setMonth(e.target.value)}><option value="">All months</option>{months.map((m) => <option key={m} value={m}>{m.slice(0, 7)}</option>)}</select>
        <span className="ml-auto text-sm text-muted-foreground">{filtered.length} item(s)</span>
      </div>
      <StatusCounts rows={filtered} />
      {sel.size > 0 && (
        <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 rounded-card border border-primary bg-card px-3 py-2 shadow-lg">
          <span className="text-sm font-medium">{ids.length} selected</span>
          <Button size="sm" disabled={busy} onClick={() => void act('progress')}>In Progress</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void act('complete')}>Mark Completed</Button>
          <Button size="sm" disabled={busy} onClick={() => void act('reject')}>Reject…</Button>
          <Button size="sm" disabled={busy} onClick={() => void exportSel()}><Download className="h-3.5 w-3.5" aria-hidden /> Export Excel</Button>
          <Button size="sm" onClick={() => setSel(new Set())}>Clear</Button>
        </div>
      )}
      {err && <div className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{err}</div>}
      <div className="space-y-2">
        {[...tree.entries()].map(([cat, lm]) => {
          const catRows = [...lm.values()].flat()
          return (
            <Accordion key={cat} title={cat} sub={`${catRows.length} item(s)`} defaultOpen right={<span className="hidden sm:block"><StatusCounts rows={catRows} /></span>}>
              <div className="space-y-2">
                {[...lm.entries()].map(([ln, list]) => {
                  const open_ = list.filter((r) => ['under_sfe', 'in_progress'].includes(r.status)).map((r) => r.id)
                  return (
                    <Accordion key={ln} title={ln} sub={`${list.length} item(s)`}
                      right={
                        <span className="flex items-center gap-1">
                          {open_.length > 0 && <Button size="sm" onClick={() => toggle(open_, !open_.every((i) => sel.has(i)))}>Select all</Button>}
                          <Button size="sm" disabled={busy} onClick={() => void exportIds(list.map((r) => r.id), `${cat.replace(/\W+/g, '_')}_${ln.replace(/\W+/g, '_')}`)}>
                            <Download className="h-3.5 w-3.5" aria-hidden /> Download
                          </Button>
                        </span>
                      }>
                      <RequestTable rows={list} showManager showRep showStatus selected={sel} onToggle={toggle}
                        canSelect={(r) => ['under_sfe', 'in_progress'].includes(r.status)} />
                    </Accordion>
                  )
                })}
              </div>
            </Accordion>
          )
        })}
        {tree.size === 0 && <Card className="p-8 text-center text-sm text-muted-foreground">Nothing here</Card>}
      </div>
    </>
  )
}

export default function Portal() {
  const { session, loading } = useAuth()
  const [me, setMe] = useState<PortalMe | null | undefined>(undefined)
  const uid = session?.user.id
  useEffect(() => {
    if (!uid) { setMe(undefined); return }
    portalMe().then(setMe).catch(() => setMe(null))
  }, [uid])

  const spin = <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" aria-label="Loading" /></div>
  if (loading) return spin
  if (!session) return <PortalLogin />
  if (me === undefined) return spin
  if (me === null) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p>Your account has no portal access. Contact SFE Team.</p>
        <Button onClick={() => void supabase.auth.signOut()}>Log out</Button>
      </div>
    )
  }
  if (me.role === 'rep') return <RepView me={me} />
  if (me.role === 'dm') return <ManagerView me={me} />
  return <AdminShell><SfeView /></AdminShell>
}
