import { useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, Loader2, Pencil, Plus, X } from 'lucide-react'
import { cn } from '../../lib/utils'
import { myDoctors, saveItem, submitItems, type Lookups, type PortalMe, type PortalRequest } from './api'
import { ACCOUNT_TYPES, AM_PREFIXES, GROUP_TYPES, POLY_PREFIXES, TYPE_ONE, addressProblem, cleanName, composeAccountName, fieldMap, nameProblem, normName, phoneProblem } from './portalLogic'
import { TYPE_ICON, view } from './Requests'
import { Block, Chip, Choice, ErrorBox, PButton, Sheet, inputCls } from './ui'

const TYPE_HINT: Record<string, string> = {
  Clinics: 'Private clinic of one doctor', 'Poly Clinics': 'Center with several doctors', Hospitals: 'Hospital departments', 'AM Center': 'Morning centers and contracts', Pharmacy: 'Pharmacy and its owner', Distributors: 'Distribution branch',
}

interface DocDraft { key: number; id?: number; mode: 'name' | 'clinic'; n: string; sp: string; ph: string; cl: string }
interface Form { prefix: string; acc: string; docs: DocDraft[]; terr: string; brick: string; addr: string; notes: string }
let docKey = 0
const blankDoc = (): DocDraft => ({ key: ++docKey, mode: 'name', n: '', sp: '', ph: '', cl: '' })
const prefixesOf = (type: string) => (type === 'Poly Clinics' ? POLY_PREFIXES : type === 'AM Center' ? AM_PREFIXES : [])
const blankForm = (type: string, terr = '', brick = ''): Form => ({ prefix: prefixesOf(type)[0] ?? '', acc: '', docs: [blankDoc()], terr, brick, addr: '', notes: '' })
const formOf = (r: PortalRequest): Form => ({
  prefix: r.acct_prefix ?? prefixesOf(r.account_type ?? '')[0] ?? '', acc: (GROUP_TYPES.includes(r.account_type ?? '') ? r.acct_base : r.account_name) ?? '',
  docs: [{ ...blankDoc(), id: r.id, mode: r.entry_mode ?? 'name', n: r.entry_mode === 'clinic' ? '' : r.doctor_name ?? '', sp: r.speciality ?? '', ph: r.phone ?? '', cl: r.class ?? '' }],
  terr: r.territory ?? '', brick: r.brick ?? '', addr: r.address ?? '', notes: r.notes ?? '',
})
const pristine = (f: Form) => !f.acc.trim() && !f.addr.trim() && !f.notes.trim() && f.docs.every((d) => !d.n.trim() && !d.sp && !d.ph.trim())

const Steps = ({ at }: { at: number }) => (
  <ol className="grid grid-cols-3 gap-1.5 px-4 pb-3 text-13 text-muted-foreground sm:px-6">
    {['Type', 'Details', 'Review and send'].map((l, i) => <li key={l} aria-current={i + 1 === at ? 'step' : undefined} className={cn('border-t-4 pt-1.5', i < at ? 'border-primary font-semibold text-foreground' : 'border-muted')}>{l}</li>)}
  </ol>
)

/** The name as it will be saved + a warning when the rep already has a doctor with this name. */
function NameField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const clean = cleanName(value)
  const [found, setFound] = useState<{ name: string; text: string } | null>(null)
  useEffect(() => {
    if (clean.split(' ').length < 2) return
    let off = false
    // search by the first word (spelling of the rest may differ), compare the unified letters
    const t = setTimeout(() => {
      myDoctors(clean.split(' ')[0]).then((rows) => {
        const hit = rows.find((d) => normName(d.doctor_name) === normName(clean))
        if (!off) setFound(hit ? { name: clean, text: `${hit.doctor_name} is already on your list${hit.brick ? ` in ${hit.brick}` : ''}.` } : null)
      }).catch(() => undefined)
    }, 400)
    return () => { off = true; clearTimeout(t) }
  }, [clean])
  return (
    <Block label={label} htmlFor={id} good hint={clean && clean !== value.trim() ? <>Saved as: <bdi>{clean}</bdi></> : undefined}>
      <input id={id} dir="auto" className={inputCls} placeholder="First and second name, no title" value={value} onChange={(e) => onChange(e.target.value)} />
      {found?.name === clean && <div className="mt-2.5 flex gap-2.5 rounded-[13px] bg-warning-soft px-3.5 py-3 text-sm text-warning"><AlertTriangle className="h-5 w-5 shrink-0" aria-hidden /><span>{found.text} You can still send it.</span></div>}
    </Block>
  )
}

/** Add accounts / doctors: type, details, review and send. `item` = change a draft or an item the manager returned. */
export default function AddWizard({ me, lookups, item, drafts, startAtReview, onReload, onEdit, onDelete, onSent, onClose }: {
  me: PortalMe; lookups: Lookups; item?: PortalRequest; drafts: PortalRequest[]; startAtReview?: boolean
  onReload: () => Promise<void>; onEdit: (r: PortalRequest) => void; onDelete: (r: PortalRequest) => void; onSent: (n: number) => void; onClose: () => void
}) {
  const [step, setStep] = useState(startAtReview ? 3 : item ? 2 : 1)
  const [type, setType] = useState(item?.account_type ?? '')
  const [f, setF] = useState<Form>(() => (item ? formOf(item) : blankForm('')))
  const [err, setErr] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const to = me.manager ?? 'the SFE Team'
  const returned = item?.status === 'edit_requested'

  const group = GROUP_TYPES.includes(type), prefixes = prefixesOf(type)
  const cfg = fieldMap(lookups.fields, type)
  const show = (k: string) => cfg[k]?.visible !== false
  const hasDoctor = group || show('doctor_name')
  const hasAcc = group || show('account_name')
  const hasSpec = group || show('speciality')
  const hasClass = group || show('class')
  const canClinic = type === 'AM Center' || type === 'Hospitals'
  const lab = (k: string, d: string) => (cfg[k]?.label && cfg[k].label !== k ? cfg[k].label : d)
  const bricks = me.territories?.find((t) => t.name === f.terr)?.bricks ?? []
  const up = (p: Partial<Form>) => { setF((o) => ({ ...o, ...p })); setErr(null); setSaved(null) }
  const upDoc = (key: number, p: Partial<DocDraft>) => up({ docs: f.docs.map((d) => (d.key === key ? { ...d, ...p } : d)) })
  const accName = group ? composeAccountName(type, f.prefix, f.acc, 'name', '') : ''

  const problem = (docs: DocDraft[]): string | null => {
    if (hasAcc && !f.acc.trim()) return `${group ? 'Account name' : lab('account_name', 'Account name')} is required`
    for (const [i, d] of docs.entries()) {
      const who = docs.length > 1 ? `Doctor ${i + 1}: ` : ''
      if (hasDoctor && d.mode === 'name') { const p = nameProblem(d.n, group ? 'Doctor name' : lab('doctor_name', 'Doctor name')); if (p) return who + p }
      if (hasSpec && !d.sp) return `${who}Choose the speciality`
      if (d.ph.trim()) { const p = phoneProblem(d.ph); if (p) return who + p }
    }
    if (!f.terr || !f.brick) return 'Choose the territory and the brick'
    return addressProblem(f.addr)
  }

  const save = async (then: 'more' | 'review' | 'resend') => {
    if (then === 'review' && !item && pristine(f) && drafts.length) { setErr(null); return setStep(3) }
    const docs = f.docs.filter((d, i) => i === 0 || d.n.trim() || d.sp || d.ph.trim())
    const p = problem(docs)
    if (p) return setErr(p)
    setBusy(true); setErr(null)
    const ids: number[] = []
    try {
      for (const d of docs) {
        const base = { kind: 'add', id: d.id, account_type: type, phone: d.ph, class: d.cl, speciality: d.sp, address: f.addr, territory: f.terr, brick: f.brick, notes: f.notes }
        const doctor_name = hasDoctor && d.mode === 'name' ? cleanName(d.n) : ''
        ids.push(await saveItem(group ? { ...base, doctor_name, acct_prefix: type === 'Hospitals' ? '' : f.prefix, acct_base: f.acc, entry_mode: canClinic ? d.mode : 'name' } : { ...base, doctor_name, account_name: hasAcc ? f.acc : '' }))
      }
      if (then === 'resend') { const n = await submitItems(ids); onSent(n); return }
      await onReload()
      if (then === 'more') { setF(blankForm(type, f.terr, f.brick)); setSaved(`${ids.length === 1 ? 'Saved' : `${ids.length} doctors saved`}. Add the next one.`) } else setStep(3)
    } catch (x) {
      // what was saved keeps its id, so a second try updates it instead of adding it twice
      setF((o) => ({ ...o, docs: docs.map((d, i) => (ids[i] ? { ...d, id: ids[i] } : d)) }))
      setErr((x as Error).message)
      void onReload().catch(() => undefined)
    } finally { setBusy(false) }
  }
  const send = async () => {
    setBusy(true); setErr(null)
    try { onSent(await submitItems(drafts.map((r) => r.id))) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }

  let title = 'What do you want to add?', footer: ReactNode, body: ReactNode
  const spin = busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
  if (step === 1) {
    body = (
      <>
        <div className="grid grid-cols-2 gap-3">
          {ACCOUNT_TYPES.map((t) => {
            const Icon = TYPE_ICON[t]
            return (
              <button key={t} type="button" onClick={() => { setType(t); setF(blankForm(t, f.terr, f.brick)); setErr(null); setSaved(null); setStep(2) }} className="flex min-h-32 flex-col gap-3.5 rounded-[18px] bg-muted/60 p-4 text-start transition-colors hover:bg-accent">
                <Icon className="h-7 w-7 text-primary" strokeWidth={1.8} aria-hidden />
                <span><b className="block font-semibold first-letter:uppercase">{TYPE_ONE[t]}</b><span className="text-13 text-muted-foreground">{TYPE_HINT[t]}</span></span>
              </button>
            )
          })}
        </div>
        {drafts.length > 0 && <PButton className="mt-4 w-full" onClick={() => setStep(3)}>{drafts.length === 1 ? 'See the request not sent yet' : `See the ${drafts.length} requests not sent yet`}</PButton>}
      </>
    )
  } else if (step === 2) {
    title = `${returned ? 'Fix' : item ? 'Edit' : 'New'} ${TYPE_ONE[type] ?? 'account'}`
    footer = item
      ? <PButton kind="primary" disabled={busy} onClick={() => void save(returned ? 'resend' : 'review')}>{spin}{returned ? `Send again to ${me.manager ? 'manager' : 'SFE Team'}` : 'Save changes'}</PButton>
      : <><PButton disabled={busy} onClick={() => void save('more')}>Save and add another</PButton><PButton kind="primary" disabled={busy} onClick={() => void save('review')}>{spin}Review and send</PButton></>
    body = (
      <>
        {returned && item?.decision_note && <div className="rounded-[14px] bg-returned-soft px-4 py-3.5 text-returned"><b className="block font-semibold">Your manager asked for a change</b><bdi>{item.decision_note}</bdi></div>}
        {saved && <div role="status" className="rounded-[13px] bg-success-soft px-4 py-3 font-medium text-success">{saved}</div>}
        {hasAcc && (
          <Block label={group ? (type === 'Hospitals' ? 'Hospital name' : type === 'AM Center' ? 'Center or contract name' : 'Poly clinic name') : lab('account_name', 'Account name')} htmlFor="p-acc" good hint={accName ? <>Saved as: <bdi>{accName}</bdi></> : undefined}>
            {prefixes.length > 0 && <div className="mb-2"><Choice label="Kind of place" options={prefixes} value={f.prefix} onChange={(v) => up({ prefix: v })} /></div>}
            <input id="p-acc" dir="auto" className={inputCls} placeholder="Write the name only" value={f.acc} onChange={(e) => up({ acc: e.target.value })} />
          </Block>
        )}
        {f.docs.map((d, i) => (
          <div key={d.key} className={f.docs.length > 1 ? 'mt-3.5 rounded-2xl border-[1.5px] px-4 pb-4' : undefined}>
            {f.docs.length > 1 && <div className="-mb-3 mt-3 flex items-center justify-between"><b className="font-semibold">Doctor {i + 1}</b>{i > 0 && !d.id && <button type="button" className="min-h-11 px-2 text-sm font-semibold text-danger" onClick={() => up({ docs: f.docs.filter((x) => x.key !== d.key) })}>Remove</button>}</div>}
            {canClinic && <div className="mt-5 flex flex-wrap gap-2"><Chip on={d.mode === 'name'} onClick={() => upDoc(d.key, { mode: 'name' })}>I have the doctor name</Chip><Chip on={d.mode === 'clinic'} onClick={() => upDoc(d.key, { mode: 'clinic' })}>No name, add the clinic</Chip></div>}
            {hasDoctor && d.mode === 'name' && <NameField id={`p-doc-${d.key}`} label={group ? 'Doctor name' : lab('doctor_name', 'Doctor name')} value={d.n} onChange={(v) => upDoc(d.key, { n: v })} />}
            {hasSpec && (
              <Block label={d.mode === 'clinic' ? 'Clinic speciality' : 'Speciality'} htmlFor={`p-sp-${d.key}`}>
                <select id={`p-sp-${d.key}`} className={inputCls} value={d.sp} onChange={(e) => upDoc(d.key, { sp: e.target.value })}>
                  <option value="">Choose…</option>
                  {group ? lookups.clinic_specialities.map((s) => <option key={s.name} value={s.name}>{s.name} — {s.ar}</option>) : lookups.specialities.map((s) => <option key={s}>{s}</option>)}
                </select>
              </Block>
            )}
            <div className="grid gap-x-3 sm:grid-cols-2">
              <Block label="Phone, optional" htmlFor={`p-ph-${d.key}`}><input id={`p-ph-${d.key}`} inputMode="tel" className={inputCls} placeholder="01x xxxx xxxx" value={d.ph} onChange={(e) => upDoc(d.key, { ph: e.target.value })} /></Block>
              {hasClass && <Block label="Class, optional"><Choice label="Class" options={lookups.classes} value={d.cl} onChange={(v) => upDoc(d.key, { cl: v === d.cl ? '' : v })} /></Block>}
            </div>
          </div>
        ))}
        {group && !item && <PButton className="mt-3 w-full" onClick={() => up({ docs: [...f.docs, blankDoc()] })}><Plus className="h-[18px] w-[18px]" aria-hidden />Another doctor in the same place</PButton>}
        <Block label="Territory"><Choice label="Territory" options={(me.territories ?? []).map((t) => t.name)} value={f.terr} onChange={(v) => up({ terr: v, brick: '' })} /></Block>
        {f.terr && <Block label="Brick"><Choice label="Brick" options={bricks} value={f.brick} onChange={(v) => up({ brick: v })} /></Block>}
        <Block label="Address" htmlFor="p-addr"><input id="p-addr" dir="auto" className={inputCls} placeholder="Street, area and a landmark" value={f.addr} onChange={(e) => up({ addr: e.target.value })} /></Block>
        <Block label="Note, optional" htmlFor="p-note"><input id="p-note" dir="auto" className={inputCls} value={f.notes} onChange={(e) => up({ notes: e.target.value })} /></Block>
        <ErrorBox text={err} />
      </>
    )
  } else {
    title = 'Review and send'
    footer = <PButton kind="primary" disabled={busy || !drafts.length} onClick={() => void send()}>{spin}{drafts.length === 1 ? 'Send 1 request' : `Send ${drafts.length} requests`}</PButton>
    body = (
      <>
        <p>{drafts.length ? <>Check the list, then send it once to <bdi>{to}</bdi>.</> : 'Nothing is waiting to be sent.'}</p>
        {drafts.length > 0 && (
          <ul className="mt-3.5 divide-y overflow-hidden rounded-[18px] border">
            {drafts.map((r) => {
              const v = view(r)
              return (
                <li key={r.id} className="flex items-center gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1"><div className="break-words text-left font-semibold" dir="auto">{v.name}</div><div className="text-13 text-muted-foreground">{v.line}</div><div className="text-13 text-muted-foreground">{v.place}</div></div>
                  <button type="button" aria-label={`Edit ${v.name}`} onClick={() => onEdit(r)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-muted"><Pencil className="h-[18px] w-[18px]" aria-hidden /></button>
                  <button type="button" aria-label={`Delete ${v.name}`} onClick={() => onDelete(r)} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-danger-soft text-danger"><X className="h-[18px] w-[18px]" aria-hidden /></button>
                </li>
              )
            })}
          </ul>
        )}
        <PButton className="mt-3.5 w-full" onClick={() => { setErr(null); setStep(1) }}><Plus className="h-[18px] w-[18px]" aria-hidden />Add another one</PButton>
        <ErrorBox text={err} />
      </>
    )
  }
  return <Sheet title={title} onClose={onClose} top={!returned && <Steps at={step} />} footer={footer}>{body}</Sheet>
}
