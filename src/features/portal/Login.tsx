import { useState, type CSSProperties, type FormEvent } from 'react'
import { AlertCircle, Check, Eye, EyeOff, Loader2, Stethoscope } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Logo } from './Shell'
import { codeSignIn } from './api'
import { STATUS_LABEL } from './portalLogic'
import { Block, LOOK, PButton, inputCls } from './ui'

/** Grains that rise out of the open capsule: x, size, delay (s), duration (s), colour. */
const GRAINS: [number, number, number, number, string][] = [
  [262, 9, 0, 6.4, 'fill-primary'], [292, 6, 1.1, 5.6, 'fill-brand-red'], [318, 11, 2.3, 7, 'fill-card'], [278, 7, 3.1, 6, 'fill-card'], [336, 7, 0.7, 6.6, 'fill-primary'],
  [304, 8, 4, 6.2, 'fill-brand-red'], [250, 6, 4.8, 5.8, 'fill-card'], [328, 9, 5.3, 6.8, 'fill-brand'], [286, 10, 2, 7.2, 'fill-brand'],
]

/** The Cira capsule opens, its grains rise. Closes again while the sign-in is running. Drawn only, no information in it. */
function Capsule({ busy }: { busy: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 600 460" className={cn('pl-scene h-full w-full', busy && 'is-busy')}>
      {[210, 160, 110].map((r, i) => <circle key={r} cx="300" cy="230" r={r} className="pl-ring fill-card" style={{ animationDelay: `${i * 0.5}s` }} />)}
      <g>{GRAINS.map(([x, r, delay, dur, fill], i) => <circle key={i} cx={x} cy="235" r={r} className={cn('pl-grain', fill)} style={{ '--dx': `${(x - 294) * 3.2}px`, animationDelay: `${delay + 0.9}s`, animationDuration: `${dur}s` } as CSSProperties} />)}</g>
      <g className="pl-float">
        <g transform="rotate(-32 300 235)">
          <g className="pl-left">
            <path d="M300 175H190a60 60 0 000 120h110z" className="fill-primary" />
            <path d="M190 198h84" className="stroke-white/35" strokeWidth="11" strokeLinecap="round" />
          </g>
          <g className="pl-right">
            <path d="M300 175h110a60 60 0 010 120H300z" className="fill-brand-red" />
            <path d="M326 198h78" className="stroke-white/35" strokeWidth="11" strokeLinecap="round" />
          </g>
        </g>
      </g>
    </svg>
  )
}

const ROAD = ['under_manager', 'under_sfe', 'completed'] as const

/** One request on its way: the three steps light up one after the other. */
function RequestCard() {
  return (
    <div aria-hidden className="pl-card w-full max-w-[340px] rounded-[20px] bg-card p-4 shadow-pop">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-[14px] bg-accent text-primary"><Stethoscope className="h-5 w-5" /></span>
        <span className="flex-1"><b className="block font-semibold">New clinic</b><span className="block text-sm text-muted-foreground">Sent by the medical rep</span></span>
        <span className="pl-done grid h-7 w-7 place-items-center rounded-full bg-success text-card"><Check className="h-4 w-4" strokeWidth={3} /></span>
      </div>
      <div className="relative mt-4 h-7">
        {ROAD.map((s, i) => <span key={s} className={cn(`pl-pill pl-pill-${i}`, 'absolute left-0 top-0 whitespace-nowrap rounded-[9px] px-2.5 py-1 text-sm font-semibold', LOOK[s].pill)}>{STATUS_LABEL[s]}</span>)}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {ROAD.map((s, i) => <span key={s} className="h-1.5 overflow-hidden rounded-full bg-muted"><i className={cn(`pl-bar pl-bar-${i}`, 'block h-full rounded-full bg-success')} /></span>)}
      </div>
    </div>
  )
}

export default function PortalLogin() {
  const [code, setCode] = useState('')
  const [pin, setPin] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState<{ text: string; n: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const bad = await codeSignIn(code, pin)
    setErr((p) => (bad ? { text: bad, n: (p?.n ?? 0) + 1 } : null))
    setBusy(false)
  }
  return (
    <div className="brand-cira min-h-screen bg-background text-[15px] text-foreground lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <aside className="relative h-[230px] overflow-hidden rounded-b-[32px] bg-group sm:h-[280px] lg:order-2 lg:m-4 lg:h-auto lg:rounded-[32px]">
        <div className="absolute inset-0 grid place-items-center lg:inset-x-0 lg:bottom-[22%] lg:top-0"><div className="-mt-6 h-[210px] w-full sm:h-[260px] lg:mt-0 lg:h-full lg:max-h-[620px]"><Capsule busy={busy} /></div></div>
        <div className="absolute inset-x-0 bottom-[8%] hidden justify-center px-6 lg:flex"><RequestCard /></div>
      </aside>
      <main className="relative flex justify-center px-5 pb-10 lg:items-center lg:px-10">
        <div className="stagger w-full max-w-[400px]">
          <Logo className="-mt-9 h-[72px] w-[72px] rounded-[20px] shadow-card lg:mt-0" />
          <h1 className="mt-5 text-[32px] font-semibold leading-tight tracking-tight lg:text-[40px]">Rep Portal</h1>
          <p className="mt-1.5 text-balance text-base text-muted-foreground">Sign in to follow your doctor list and your plan.</p>
          <form onSubmit={submit} className="mt-7">
            <div key={err?.n ?? 0} className={cn(err && 'pl-shake')}>
              <Block label="Employee code or username" htmlFor="p-code">
                <input id="p-code" required autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={!!err} aria-describedby={err ? 'p-err' : undefined} className={cn(inputCls, 'pl-input min-h-[54px]')} value={code} onChange={(e) => setCode(e.target.value)} />
              </Block>
              <Block label="PIN" htmlFor="p-pin">
                <div className="relative">
                  <input id="p-pin" required type={show ? 'text' : 'password'} inputMode="numeric" autoComplete="current-password" aria-invalid={!!err} aria-describedby={err ? 'p-err' : undefined} className={cn(inputCls, 'pl-input min-h-[54px] pr-14')} value={pin} onChange={(e) => setPin(e.target.value)} />
                  <button type="button" aria-label={show ? 'Hide PIN' : 'Show PIN'} aria-pressed={show} onClick={() => setShow(!show)} className="absolute right-1 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-xl text-muted-foreground hover:bg-muted">{show ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}</button>
                </div>
              </Block>
            </div>
            {err && <div id="p-err" role="alert" className="mt-4 flex items-center gap-2.5 rounded-[13px] bg-danger-soft px-4 py-3 font-medium text-danger"><AlertCircle className="h-5 w-5 shrink-0" aria-hidden />{err.text}</div>}
            <PButton type="submit" kind="primary" className="mt-7 min-h-[54px] w-full text-base active:scale-[.985]" disabled={busy}>{busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}{busy ? 'Signing in' : 'Sign in'}</PButton>
          </form>
        </div>
      </main>
    </div>
  )
}
