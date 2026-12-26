import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { toast, type ExternalToast } from 'sonner'
import { cn } from '../../lib/utils'
import type { PortalStatus } from './portalLogic'

/** Building blocks of the Rep Portal look (used inside .brand-cira). Touch targets are 44px or more. */

/** Messages show under the header, so they never cover the buttons at the bottom of a panel or the phone menu. */
const place: ExternalToast = { position: 'top-center', style: { marginTop: 60 } }
export const notify = {
  ok: (text: string, o?: ExternalToast) => toast.success(text, { ...place, ...o }),
  bad: (text: string) => toast.error(text, place),
}

type Kind = 'primary' | 'plain' | 'danger' | 'reject' | 'onBrand' | 'onBrandOutline'
const KIND: Record<Kind, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
  plain: 'border-[1.5px] bg-card hover:bg-muted/60',
  danger: 'bg-danger-soft text-danger hover:bg-danger-soft/70',
  reject: 'bg-danger text-card hover:bg-danger/90',
  onBrand: 'bg-white text-[hsl(146_82%_17%)] hover:bg-white/90',
  onBrandOutline: 'border-[1.5px] border-white/40 text-white hover:bg-white/10',
}
export function PButton({ kind = 'plain', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind }) {
  return <button type="button" className={cn('inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[13px] px-4 text-[15px] font-semibold transition-colors disabled:pointer-events-none disabled:opacity-45', KIND[kind], className)} {...p} />
}

export function Chip({ on, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return <button type="button" aria-pressed={!!on} className={cn('min-h-11 rounded-xl border-[1.5px] px-3.5 py-1.5 text-start text-sm font-medium transition-colors', on ? 'border-brand bg-brand text-white dark:border-primary dark:bg-primary dark:text-primary-foreground' : 'bg-card hover:bg-muted/60', className)} {...p} />
}

export const inputCls = 'min-h-12 w-full rounded-[13px] border-[1.5px] bg-card px-3.5 py-2.5 text-base placeholder:text-muted-foreground focus:border-primary disabled:opacity-50'

/** Few options: tap one. Many options: a list. */
export function Choice({ label, options, value, onChange, max = 8 }: { label: string; options: string[]; value: string; onChange: (v: string) => void; max?: number }) {
  if (options.length > max) {
    return (
      <select aria-label={label} className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose…</option>{options.map((o) => <option key={o}>{o}</option>)}
      </select>
    )
  }
  return <div role="group" aria-label={label} className="flex flex-wrap gap-2">{options.map((o) => <Chip key={o} on={value === o} onClick={() => onChange(o)}>{o}</Chip>)}</div>
}

export function Block({ label, hint, good, htmlFor, children }: { label: string; hint?: ReactNode; good?: boolean; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="mt-5">
      {htmlFor ? <label htmlFor={htmlFor} className="mb-1.5 block font-semibold">{label}</label> : <div className="mb-1.5 font-semibold">{label}</div>}
      {children}
      {hint && <p className={cn('mt-1.5 text-13', good ? 'text-success' : 'text-muted-foreground')}>{hint}</p>}
    </div>
  )
}

export const ErrorBox = ({ text }: { text: string | null }) => (text ? <div role="alert" className="mt-4 rounded-[13px] bg-danger-soft px-4 py-3 font-medium text-danger">{text}</div> : null)

type Look = { text: string; pill: string; bar: string; on: string }
export const LOOK: Record<Exclude<PortalStatus, 'in_progress'>, Look> = {
  under_manager: { text: 'text-warning', pill: 'bg-warning-soft text-warning', bar: 'bg-warning', on: 'border-warning bg-warning-soft' },
  under_sfe: { text: 'text-info', pill: 'bg-info-soft text-info', bar: 'bg-info', on: 'border-info bg-info-soft' },
  completed: { text: 'text-success', pill: 'bg-success-soft text-success', bar: 'bg-success', on: 'border-success bg-success-soft' },
  rejected: { text: 'text-danger', pill: 'bg-danger-soft text-danger', bar: 'bg-danger', on: 'border-danger bg-danger-soft' },
  edit_requested: { text: 'text-returned', pill: 'bg-returned-soft text-returned', bar: 'bg-returned', on: '' },
  draft: { text: 'text-muted-foreground', pill: 'bg-muted text-muted-foreground', bar: 'bg-muted-foreground', on: '' },
}

/** Side panel on a computer, full screen on a phone. */
export function Sheet({ title, onClose, top, footer, children }: { title: string; onClose: () => void; top?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    window.addEventListener('keydown', k)
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = old; before?.focus?.() }
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section ref={box} tabIndex={-1} role="dialog" aria-modal aria-label={title} className="flex h-full w-full flex-col bg-card outline-none animate-sheet-in sm:w-[560px]">
        <div className="flex items-center gap-3 px-4 pb-3 pt-3.5 sm:px-6 sm:pt-4">
          <h2 className="min-w-0 flex-1 break-words text-xl font-semibold leading-tight"><bdi>{title}</bdi></h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-muted"><X className="h-5 w-5" aria-hidden /></button>
        </div>
        {top}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6">{children}</div>
        {footer && <div className="flex flex-wrap gap-2.5 border-t px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 [&>*]:flex-auto">{footer}</div>}
      </section>
    </div>
  )
}

export function Empty({ title, text }: { title: string; text: string }) {
  return <div className="rounded-[18px] border bg-card px-6 py-12 text-center"><h3 className="text-lg font-semibold">{title}</h3><p className="mt-1.5 text-13 text-muted-foreground">{text}</p></div>
}

/** Small centred dialog (My plan). */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal aria-label={title} className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-card p-5 shadow-xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-control p-1 hover:bg-muted" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}
