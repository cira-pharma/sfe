/** Pure helpers of the Rep Portal (no imports, so native-node tests can load this file). */

export const EMAIL_DOMAIN = 'portal.cira.app'
export const PIN_PREFIX = 'cira-'

/** The portal's own admin login (SFE Team work on requests, no Hub): username "Admin". */
export const ADMIN_USER = 'admin'
export const isAdminUser = (code: string) => code.trim().toLowerCase() === ADMIN_USER

/** Username (employee code, or Admin) -> the e-mail the account was created with. */
export function loginEmail(role: 'rep' | 'dm' | 'admin', code: string): string {
  if (role === 'admin') return `${ADMIN_USER}@${EMAIL_DOMAIN}`
  const clean = code.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
  return `${role === 'rep' ? 'rep-' : 'dm-'}${clean}@${EMAIL_DOMAIN}`
}

/** Supabase needs >= 6 characters; the PIN is padded so a 4-digit PIN works. */
export function pinToPassword(pin: string): string {
  return PIN_PREFIX + pin.trim()
}

export function pinProblem(pin: string): string | null {
  if (!/^\d{4,12}$/.test(pin.trim())) return 'PIN must be 4 to 12 digits'
  return null
}

/** True when the name starts with a title (Dr / د. / دكتور / أ.د). */
export function hasTitlePrefix(name: string): boolean {
  return /^\s*(د\.?|دكتور|دكتورة|دكتوره|أ\.?\s?د\.?|ا\.?\s?د\.?|dr\.?|prof\.?)(\s|$)/i.test(name)
}

const TITLE = 'د\\.|دكتور|دكتورة|دكتوره|أ\\.?\\s?د\\.?|ا\\.?\\s?د\\.?|dr\\.?|prof\\.?|د'

/** Same rules as the database function portal_clean_name: strip titles, keep letters and single spaces. */
export function cleanName(raw: string): string {
  let s = raw.replace(/\s+/g, ' ')
  s = s.replace(/(^|\s)(د|أ\s?د|ا\s?د)\.(?=\S)/gi, ' ')
  s = s.replace(/(^|\s)(dr|prof)\.(?=\S)/gi, ' ')
  const re = new RegExp(`(^|\\s)(${TITLE})(?=\\s|$)`, 'gi')
  s = s.replace(re, ' ').replace(re, ' ')
  s = s.replace(/[^ء-يA-Za-z ]/g, '')
  return s.replace(/\s+/g, ' ').trim()
}

/** Arabic letters unified for the duplicate check only. */
export function normName(raw: string): string {
  return cleanName(raw).replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase()
}

export function nameProblem(raw: string, label = 'Name'): string | null {
  const c = cleanName(raw)
  if (!c) return `${label} is required`
  if (c.split(' ').length < 2) return `${label} must have at least first and second name`
  if (/[ء-ي]/.test(c) && /[A-Za-z]/.test(c)) return `${label} must be all Arabic or all English`
  return null
}

export function normPhone(raw: string): string {
  return raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '')
}

export function phoneProblem(raw: string): string | null {
  const d = normPhone(raw)
  if (/^01[0125]\d{8}$/.test(d) || /^0[2-9]\d{7,9}$/.test(d)) return null
  return 'Phone must be an Egyptian mobile (11 digits, 010/011/012/015) or a landline with area code'
}

export function addressProblem(raw: string): string | null {
  return raw.trim().length >= 10 ? null : 'Address must be at least 10 characters'
}

export type PortalKind = 'add' | 'deactivate' | 'edit'
export const KIND_LABEL: Record<PortalKind, string> = { add: 'New account', deactivate: 'Deactivate', edit: 'Edit data' }

export type PortalStatus = 'draft' | 'under_manager' | 'edit_requested' | 'under_sfe' | 'in_progress' | 'completed' | 'rejected'
export const STATUS_LABEL: Record<PortalStatus, string> = {
  draft: 'Draft',
  under_manager: 'Under Manager Review',
  edit_requested: 'Edit Requested',
  under_sfe: 'Under SFE Review',
  in_progress: 'In Progress',
  completed: 'Completed',
  rejected: 'Rejected',
}
export type StatusTone = 'neutral' | 'warning' | 'success' | 'danger' | 'info' | 'accent'
export const STATUS_TONE: Record<PortalStatus, StatusTone> = {
  draft: 'neutral', under_manager: 'warning', edit_requested: 'accent', under_sfe: 'info', in_progress: 'info', completed: 'success', rejected: 'danger',
}
export const ACCOUNT_TYPES = ['Clinics', 'Poly Clinics', 'Hospitals', 'AM Center', 'Pharmacy', 'Distributors']

export interface FieldCfg { account_type: string; field: string; visible: boolean; required: boolean; label: string | null }
/** Field config of one account type (defaults: visible, optional). */
export function fieldMap(all: FieldCfg[], type: string): Record<string, { visible: boolean; required: boolean; label: string }> {
  const out: Record<string, { visible: boolean; required: boolean; label: string }> = {}
  for (const f of all) if (f.account_type === type) out[f.field] = { visible: f.visible, required: f.required, label: f.label ?? f.field }
  return out
}

export function countByStatus<T extends { status: string }>(rows: T[]): Record<string, number> {
  const o: Record<string, number> = {}
  for (const r of rows) o[r.status] = (o[r.status] ?? 0) + 1
  return o
}

/** account_types.name as stored on doctors (filter of the Deactivate / Edit search). */
export const DOCTOR_TYPES = ['Clinics', 'Poly Clinics', 'Hospital', 'AM Center', 'Pharmacy', 'Distributors']
export const GROUP_TYPES = ['Poly Clinics', 'AM Center', 'Hospitals']
export const POLY_PREFIXES = ['مركز', 'مستشفى', 'مستوصف']
export const AM_PREFIXES = ['تعاقد', 'مركز']

/** Account name of Poly Clinics / AM Center / Hospitals (mirrors portal_save_item). */
export function composeAccountName(type: string, prefix: string, base: string, mode: 'name' | 'clinic', dept: string): string {
  const b = base.replace(/\s+/g, ' ').trim()
  if (!b) return ''
  const acc = `${type === 'Hospitals' ? 'مستشفى' : prefix} ${b}`
  return mode === 'clinic' && dept ? `عيادة ${dept} ${acc}` : acc
}

/* ------------------------------ redesigned portal ------------------------------ */

/** The four statuses shown as cards. "In progress" is an SFE Team step: reps and managers see it as Under SFE Review. */
export const MAIN_STATUSES = ['under_manager', 'under_sfe', 'completed', 'rejected'] as const
export type MainStatus = (typeof MAIN_STATUSES)[number]
export function shownStatus(s: PortalStatus): Exclude<PortalStatus, 'in_progress'> {
  return s === 'in_progress' ? 'under_sfe' : s
}

export const TYPE_ONE: Record<string, string> = {
  Clinics: 'clinic', 'Poly Clinics': 'poly clinic', Hospitals: 'hospital', 'AM Center': 'AM center', Pharmacy: 'pharmacy', Distributors: 'distributor',
}

/** The account type a request belongs to: its own for a new account, the doctor's current one for deactivate / edit. */
export function typeOf(r: { kind: PortalKind; account_type: string | null; cur_account_type: string | null }): string {
  const t = r.kind === 'add' ? r.account_type : r.cur_account_type
  if (t === 'Hospital') return 'Hospitals'
  if (t === 'Clinic') return 'Clinics' // an early request was saved with this name
  return t || 'Other'
}

/** Every deactivation sits in one group of its own, whatever the account type. */
export const DEACTIVATION = 'Deactivation'

/** Requests under their account type, in the fixed order of ACCOUNT_TYPES, then Deactivation; newest first. Groups without requests are left out. */
export function groupByType<T extends { kind: PortalKind; account_type: string | null; cur_account_type: string | null; updated_at: string }>(rows: T[]): [string, T[]][] {
  const m = new Map<string, T[]>()
  for (const r of [...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at))) {
    const g = r.kind === 'deactivate' ? DEACTIVATION : typeOf(r)
    m.set(g, [...(m.get(g) ?? []), r])
  }
  const at = (t: string) => { const i = ACCOUNT_TYPES.indexOf(t); return i >= 0 ? i : ACCOUNT_TYPES.length + (t === DEACTIVATION ? 1 : 0) }
  return [...m.entries()].sort((a, b) => at(a[0]) - at(b[0]) || a[0].localeCompare(b[0]))
}

/** Totals of a group. Sent = everything but drafts, so sent = the four statuses + returned. */
export function totals(rows: { status: PortalStatus }[]) {
  const n = (s: PortalStatus) => rows.filter((r) => shownStatus(r.status) === s).length
  const draft = n('draft')
  return { sent: rows.length - draft, draft, edit_requested: n('edit_requested'), under_manager: n('under_manager'), under_sfe: n('under_sfe'), completed: n('completed'), rejected: n('rejected') }
}

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Africa/Cairo', ...o })
export const dayText = (iso: string) => fmt(iso, { day: 'numeric', month: 'short' })
export const monthText = (iso: string) => fmt(iso, { month: 'long', year: 'numeric' })

/** Rejected by SFE keeps its reason in sfe_note, rejected by the manager in decision_note. */
export const rejectedBySfe = (r: { status: string; sfe_note: string | null }) => r.status === 'rejected' && !!r.sfe_note

export type StepState = 'done' | 'now' | 'no' | 'back' | 'todo'
export interface Step { label: string; detail: string; state: StepState }
interface HistLike { created_at: string; from_status: string | null; to_status: string; by_name: string | null; reason?: string | null }

/** The road of one request, from its status and its log (oldest first). */
export function buildSteps(r: { status: PortalStatus; sfe_note: string | null; manager_name: string | null }, hist: HistLike[]): Step[] {
  const last = (rows: HistLike[], f: (h: HistLike) => boolean) => [...rows].reverse().find(f)
  const s = shownStatus(r.status)
  const sent = last(hist, (h) => (h.from_status === 'draft' || h.from_status === 'edit_requested') && (h.to_status === 'under_manager' || h.to_status === 'under_sfe'))
  const at = (h?: HistLike) => (h ? dayText(h.created_at) : '')
  const by = (h?: HistLike, d = 'the manager') => h?.by_name || d
  const steps: Step[] = [s === 'draft'
    ? { label: 'Not sent yet', detail: 'Send it when you are ready', state: 'now' }
    : { label: sent?.by_name ? `Sent by ${sent.by_name}` : 'Sent', detail: at(sent), state: 'done' }]
  const bySfe = rejectedBySfe(r)
  const skipped = sent?.to_status === 'under_sfe'
  if (!skipped) {
    // an undone decision goes back to under_manager: only what happened after that counts
    const from = hist.reduce((k, h, i) => (h.to_status === 'under_manager' ? i : k), -1)
    const mgr = last(hist.slice(from + 1), (h) => h.from_status === 'under_manager')
    if (s === 'edit_requested') steps.push({ label: `Returned by ${by(mgr)}`, detail: at(mgr), state: 'back' })
    else if (s === 'rejected' && !bySfe) steps.push({ label: `Rejected by ${by(mgr)}`, detail: at(mgr), state: 'no' })
    else if (s === 'under_sfe' || s === 'completed' || bySfe) steps.push({ label: `Approved by ${by(mgr)}`, detail: at(mgr), state: 'done' })
    else steps.push({ label: STATUS_LABEL.under_manager, detail: s === 'under_manager' && r.manager_name ? `Waiting for ${r.manager_name}` : '', state: s === 'under_manager' ? 'now' : 'todo' })
  }
  if (s === 'rejected' && !bySfe) return steps
  const end = last(hist, (h) => h.from_status === 'under_sfe' || h.from_status === 'in_progress')
  if (bySfe) return [...steps, { label: 'Rejected by SFE Team', detail: at(end), state: 'no' }]
  steps.push(s === 'completed' ? { label: 'Checked by SFE Team', detail: at(end), state: 'done' }
    : { label: STATUS_LABEL.under_sfe, detail: s === 'under_sfe' ? 'The SFE Team is adding it to the CRM' : '', state: s === 'under_sfe' ? 'now' : 'todo' })
  steps.push({ label: 'Completed', detail: s === 'completed' ? `Done in the CRM${end ? ` on ${at(end)}` : ''}` : 'You get a notification', state: s === 'completed' ? 'done' : 'todo' })
  return steps
}
