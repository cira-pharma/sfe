import { useEffect, useState } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'
import { myDoctors, saveItem, submitItems, type Lookups, type MyDoctor, type PortalMe, type PortalRequest } from './api'
import { DOCTOR_TYPES, addressProblem, nameProblem, phoneProblem } from './portalLogic'
import { Block, Choice, ErrorBox, PButton, Sheet, inputCls } from './ui'

/** Pick one of MY doctors, then deactivate it or correct its data; it goes straight to the manager. */
export default function DoctorSheet({ kind, me, lookups, item, onReload, onSent, onClose }: {
  kind: 'deactivate' | 'edit'; me: PortalMe; lookups: Lookups; item?: PortalRequest; onReload: () => Promise<void>; onSent: (n: number) => void; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [fType, setFType] = useState('')
  const [fTerr, setFTerr] = useState('')
  const [fBrick, setFBrick] = useState('')
  const [list, setList] = useState<MyDoctor[] | null>(null)
  const [pick, setPick] = useState<MyDoctor | null>(item?.doctor_id ? { doctor_id: item.doctor_id, doctor_name: item.current_doctor ?? '', account_name: item.cur_account, account_type: item.cur_account_type, speciality: item.cur_speciality, class: null, brick: item.cur_brick, territory: item.cur_territory } : null)
  const old = item?.reason ?? ''
  const [reason, setReason] = useState(old.startsWith('Other: ') ? 'Other' : old)
  const [other, setOther] = useState(old.startsWith('Other: ') ? old.slice(7) : '')
  const [ch, setCh] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(item?.changes ?? {}).map(([k, v]) => [k, v.new])))
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [id, setId] = useState(item?.id)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (k: string, v: string) => { setCh((p) => ({ ...p, [k]: v, ...(k === 'territory' ? { brick: '' } : {}) })); setErr(null) }
  const terrs = (me.territories ?? []).map((t) => t.name)
  const bricksOf = (t?: string) => me.territories?.find((x) => x.name === t)?.bricks ?? []

  useEffect(() => {
    if (pick) return
    let off = false
    const t = setTimeout(() => {
      myDoctors(q.trim(), { type: fType, territory: fTerr, brick: fBrick }).then((r) => { if (!off) { setList(r); setErr(null) } }).catch((x) => { if (!off) setErr((x as Error).message) })
    }, 250)
    return () => { off = true; clearTimeout(t) }
  }, [q, fType, fTerr, fBrick, pick])

  const submit = async () => {
    if (!pick) return
    const changes = Object.fromEntries(Object.entries(ch).filter(([, v]) => v.trim() !== ''))
    const p = kind === 'deactivate'
      ? (!reason ? 'Choose the reason' : reason === 'Other' && !other.trim() ? 'Write the reason' : null)
      : (changes.doctor_name && nameProblem(changes.doctor_name, 'Doctor name')) || (changes.phone && phoneProblem(changes.phone)) || (changes.address && addressProblem(changes.address))
        || (changes.territory && !changes.brick ? 'Choose the new brick' : null) || (Object.keys(changes).length === 0 ? 'Change at least one field' : null)
    if (p) return setErr(p)
    setBusy(true); setErr(null)
    try {
      const saved = await saveItem({ kind, id, doctor_id: pick.doctor_id, reason, reason_text: other, changes: kind === 'edit' ? changes : null, notes })
      setId(saved)
      onSent(await submitItems([saved]))
    } catch (x) { setErr((x as Error).message); void onReload().catch(() => undefined) } finally { setBusy(false) }
  }

  const title = kind === 'deactivate' ? 'Deactivate a doctor' : 'Edit doctor data'
  if (!pick) {
    return (
      <Sheet title={title} onClose={onClose}>
        <input className={inputCls} aria-label="Search my doctors" placeholder="Search your doctors" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 [&>:first-child]:col-span-2 sm:[&>:first-child]:col-span-1">
          <select className={inputCls} aria-label="Account type" value={fType} onChange={(e) => setFType(e.target.value)}><option value="">All types</option>{DOCTOR_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <select className={inputCls} aria-label="Territory" value={fTerr} onChange={(e) => { setFTerr(e.target.value); setFBrick('') }}><option value="">All territories</option>{terrs.map((t) => <option key={t}>{t}</option>)}</select>
          <select className={inputCls} aria-label="Brick" disabled={!fTerr} value={fBrick} onChange={(e) => setFBrick(e.target.value)}><option value="">All bricks</option>{bricksOf(fTerr).map((b) => <option key={b}>{b}</option>)}</select>
        </div>
        <ErrorBox text={err} />
        {!list ? !err && <div className="skeleton mt-4 h-64" aria-label="Loading" /> : (
          <>
            <p className="mb-2 mt-3 text-13 text-muted-foreground">{list.length === 1 ? '1 doctor' : `${list.length} doctors`}{list.length >= 200 && '. Only the first 200 are shown, search to narrow it'}</p>
            <ul className="divide-y overflow-hidden rounded-[18px] border">
              {list.map((d) => (
                <li key={d.doctor_id}><button type="button" onClick={() => { setPick(d); setErr(null) }} className="flex w-full items-center gap-3 px-4 py-3.5 text-start hover:bg-muted/50">
                  <span className="min-w-0 flex-1"><span className="block break-words text-left font-semibold" dir="auto">{d.doctor_name}</span><span className="block text-13 text-muted-foreground">{[d.account_name, d.speciality, d.brick, d.territory].filter(Boolean).join(' · ')}</span></span>
                  <ChevronRight className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden />
                </button></li>
              ))}
              {list.length === 0 && <li className="px-4 py-10 text-center text-sm text-muted-foreground">No doctor matches this search</li>}
            </ul>
          </>
        )}
      </Sheet>
    )
  }
  return (
    <Sheet title={title} onClose={onClose} footer={<PButton kind="primary" disabled={busy} onClick={() => void submit()}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{item?.status === 'edit_requested' ? 'Send again' : 'Send'} to {me.manager ? 'manager' : 'SFE Team'}</PButton>}>
      {item?.status === 'edit_requested' && item.decision_note && <div className="mb-3.5 rounded-[14px] bg-returned-soft px-4 py-3.5 text-returned"><b className="block font-semibold">Your manager asked for a change</b><bdi>{item.decision_note}</bdi></div>}
      <div className="rounded-[14px] bg-muted/60 px-4 py-3.5"><b className="block text-left font-semibold" dir="auto">{pick.doctor_name}</b><span className="text-sm text-muted-foreground">{[pick.account_name, pick.speciality, pick.brick, pick.territory, pick.class && `Class ${pick.class}`].filter(Boolean).join(' · ')}</span>
        {!item && <button type="button" className="block min-h-11 font-semibold text-primary" onClick={() => setPick(null)}>Choose another doctor</button>}</div>
      {kind === 'deactivate' ? (
        <>
          <Block label="Why should we remove this doctor?"><Choice label="Reason" options={lookups.deact_reasons} value={reason} onChange={(v) => { setReason(v); setErr(null) }} /></Block>
          {reason === 'Other' && <Block label="Write the reason" htmlFor="p-other"><input id="p-other" dir="auto" className={inputCls} value={other} onChange={(e) => setOther(e.target.value)} /></Block>}
        </>
      ) : (
        <>
          <p className="mt-4">Fill only what must change.</p>
          {([['doctor_name', 'New name', pick.doctor_name], ['phone', 'New phone', ''], ['address', 'New address', '']] as const).map(([k, l, now]) => (
            <Block key={k} label={l} htmlFor={`p-${k}`}><input id={`p-${k}`} dir="auto" inputMode={k === 'phone' ? 'tel' : undefined} className={inputCls} placeholder={now ? `Now: ${now}` : 'No change'} value={ch[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></Block>
          ))}
          <div className="grid gap-x-3 sm:grid-cols-2">
            {([['speciality', 'New speciality', lookups.specialities, pick.speciality], ['class', 'New class', lookups.classes, pick.class], ['territory', 'New territory', terrs, pick.territory], ['brick', 'New brick', bricksOf(ch.territory), pick.brick]] as const).map(([k, l, opts, now]) => (
              <Block key={k} label={l} htmlFor={`p-${k}`}><select id={`p-${k}`} className={inputCls} disabled={k === 'brick' && !ch.territory} value={ch[k] ?? ''} onChange={(e) => set(k, e.target.value)}><option value="">{now ? `No change (${now})` : 'No change'}</option>{opts.map((o) => <option key={o}>{o}</option>)}</select></Block>
            ))}
          </div>
        </>
      )}
      <Block label="Note, optional" htmlFor="p-dnote"><input id="p-dnote" dir="auto" className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} /></Block>
      <ErrorBox text={err} />
    </Sheet>
  )
}
