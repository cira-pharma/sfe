/**
 * Account Lookup: a sheet of Line + Account ID + Account Type in, the rep / manager / territory of each account out.
 * Pure functions (no I/O) so they can be tested: scripts/accountLookup.test.mjs.
 * Accounts are matched by line + account type + account ID, never by name.
 */
import { accountKind, norm, type AccountKind } from '../listCleaning/cleaningRules.ts'
import type { Cell } from '../../lib/excel.ts'
import type { GridSheet, GridSheetCell } from '../../lib/xlsxExport.ts'
import { isVacantName } from '../../pages/personnel/positions.ts'

export const TEMPLATE_HEADERS = ['Line', 'Account ID', 'Account Type', 'Account Name']
export const OUTPUT_HEADERS = ['Line', 'MR Name', 'FLM Name', 'Account ID', 'Account Name', 'Account Type', 'Territory'] as const

/** Accepted header spellings per column (compared trimmed and case-insensitive). */
export const WANTED: Record<string, string[]> = {
  line: ['Line', 'Line Name'],
  accountId: ['Account ID', 'Acc.ID', 'Acc ID', 'Acc. ID', 'AccountID', 'Account_ID', 'Account Code'],
  accountType: ['Account Type', 'Acc.Type', 'Acc Type', 'Acc. Type', 'AccountType', 'Account_Type', 'Type'],
  accountName: ['Account Name', 'Acc.Name', 'Acc Name', 'Acc. Name', 'AccountName', 'Account_Name', 'Account'],
}
export const REQUIRED: Record<string, string> = { line: 'Line', accountId: 'Account ID', accountType: 'Account Type' }

const KIND_LABEL: Record<Exclude<AccountKind, 'other'>, string> = {
  clinic: 'Clinics', hospital: 'Hospital', am_center: 'AM Center', polyclinic: 'Poly Clinics', pharmacy: 'Pharmacy', distributor: 'Distributors',
}

/** One account of the sheet, as typed (`line` / `type` are null when they could not be read). */
export interface LookupInput { line: string | null; lineRaw: string; accountId: string; type: string | null; typeRaw: string; name: string }

/** One Target List account of the month (one row per territory). */
export interface ListAccount { line: string; accountId: string; type: string; name: string; territory: string; rep: string | null; manager: string | null }

export type LookupStatus = 'found' | 'check' | 'vacant' | 'not_found'
export interface LookupRow {
  line: string; rep: string; manager: string; accountId: string; name: string; type: string; territory: string
  status: LookupStatus
  notes: string[]
}

const str = (v: Cell | undefined) => String(v ?? '').replace(/\s+/g, ' ').trim()

/** "Cira 1", "CIRA1" and "1" are all CIRA 1. */
export function lineOf(raw: string): string | null {
  const m = /^(?:cira|line)?\s*([1-3])$/i.exec(raw)
  return m ? `CIRA ${m[1]}` : null
}

/** "clinic", "Clinics" and "Poly clinic " -> the account type name of the database. */
export function typeOf(raw: string): string | null {
  const kind = accountKind(raw)
  return kind === 'other' ? null : KIND_LABEL[kind]
}

/** Excel can hand an ID over as 100, "100 " or "100.0". */
export function cleanId(v: Cell | undefined): string {
  return str(v).replace(/\.0+$/, '').replace(/^0+(?=\d)/, '')
}

/** Sheet rows -> accounts. Rows with neither an ID nor a name are blank fillers: they are skipped and counted. */
export function readInputs(rows: Record<string, Cell>[]): { inputs: LookupInput[]; blank: number } {
  const inputs: LookupInput[] = []
  let blank = 0
  for (const r of rows) {
    const accountId = cleanId(r.accountId)
    const name = str(r.accountName)
    if (!accountId && !name) { blank++; continue }
    const lineRaw = str(r.line)
    const typeRaw = str(r.accountType)
    inputs.push({ line: lineOf(lineRaw), lineRaw, accountId, type: typeOf(typeRaw), typeRaw, name })
  }
  return { inputs, blank }
}

// Words that say what the place is, not whose it is; reps add or drop them freely.
const PLACE_WORDS = new Set(['عياده', 'صيدليه', 'مستشفي', 'مركز', 'تعاقد', 'اجزخانه', 'دكتور', 'دكتوره'])
const nameWords = (s: string) => norm(s).split(/[^\p{L}\p{N}]+/u).map((w) => w.replace(/^و(?=.{3})/, '')).filter((w) => w.length > 1 && !PLACE_WORDS.has(w))

/** True when two names clearly belong to different accounts: at most half the words of the shorter one appear in the other. */
export function namesDiffer(a: string, b: string): boolean {
  const [wa, wb] = [nameWords(a), nameWords(b)]
  if (wa.length === 0 || wb.length === 0) return false
  const [few, many] = wa.length <= wb.length ? [wa, wb] : [wb, wa]
  const text = many.join('')
  return few.filter((w) => text.includes(w)).length * 2 <= few.length
}

const uniq = (xs: string[]) => [...new Set(xs)]

export function lookupAccounts(inputs: LookupInput[], accounts: ListAccount[]): LookupRow[] {
  const byKey = new Map<string, ListAccount[]>()
  for (const a of accounts) {
    const k = `${a.type}|${a.accountId}`
    const hit = byKey.get(k)
    if (hit) hit.push(a)
    else byKey.set(k, [a])
  }
  return inputs.map((i) => {
    const base = { line: i.line ?? i.lineRaw, accountId: i.accountId, type: i.type ?? i.typeRaw }
    const missing = (note: string): LookupRow => ({ ...base, rep: 'Not found', manager: 'Not found', name: i.name, territory: 'Not found', status: 'not_found', notes: [note] })
    if (!i.accountId) return missing('Account ID is empty in the sheet.')
    if (!i.type) return missing(i.typeRaw ? `Account Type "${i.typeRaw}" is not known.` : 'Account Type is empty in the sheet.')
    if (!i.line) return missing(i.lineRaw ? `Line "${i.lineRaw}" is not known.` : 'Line is empty in the sheet.')
    const sameId = byKey.get(`${i.type}|${i.accountId}`) ?? []
    const hits = sameId.filter((a) => a.line === i.line)
    if (hits.length === 0) {
      const others = uniq(sameId.map((a) => a.line)).sort()
      return missing(others.length > 0 ? `Not in the ${i.line} list; this ID is in ${others.join(', ')}.` : 'This ID is not in the Target List of the month for this account type.')
    }
    const notes: string[] = []
    const vacantRep = hits.some((h) => !h.rep)
    if (vacantRep) notes.push('The box has no rep.')
    if (hits.some((h) => !h.manager || isVacantName(h.manager))) notes.push('No manager is assigned.')
    const differs = i.name !== '' && namesDiffer(i.name, hits[0].name)
    if (differs) notes.unshift(`The sheet says "${i.name}", but this ID is "${hits[0].name}". Check the ID.`)
    const join = (xs: (string | null)[]) => uniq(xs.map((x) => x ?? 'Vacant')).join(' / ')
    return {
      ...base, name: hits[0].name, rep: join(hits.map((h) => h.rep)), manager: join(hits.map((h) => h.manager)), territory: join(hits.map((h) => h.territory)),
      status: differs ? 'check' : notes.length > 0 ? 'vacant' : 'found', notes,
    }
  })
}

export const outputCells = (r: LookupRow) => [r.line, r.rep, r.manager, r.accountId, r.name, r.type, r.territory]

const FILL: Partial<Record<LookupStatus, string>> = { check: 'FECACA', not_found: 'FECACA', vacant: 'FEF3C7' }
const HEAD = { fill: { patternType: 'solid', fgColor: { rgb: 'E5E7EB' } }, font: { bold: true } }
const idCell = (id: string) => (/^\d{1,15}$/.test(id) ? Number(id) : id)

/** The export: the table in the order of the uploaded sheet, plus a Notes sheet when a row needs a look. */
export function lookupSheets(rows: LookupRow[]): GridSheet[] {
  const head = (hs: readonly string[]): GridSheetCell[] => hs.map((v) => ({ v, s: HEAD }))
  const table = (name: string, headers: readonly string[], body: GridSheetCell[][], widths: number[]): GridSheet => ({
    name, cells: [head(headers), ...body], widths, freeze: { rows: 1, cols: 0 },
    autofilter: { row: 0, fromCol: 0, toCol: headers.length - 1, lastRow: body.length },
  })
  const main = rows.map((r) => {
    const rgb = FILL[r.status]
    const s = rgb ? { fill: { patternType: 'solid', fgColor: { rgb } } } : undefined
    return outputCells(r).map((v, c): GridSheetCell => ({ v: c === 3 ? idCell(v) : v, s }))
  })
  const noted = rows.filter((r) => r.notes.length > 0)
  const sheets = [table('Accounts', OUTPUT_HEADERS, main, [10, 26, 22, 12, 34, 15, 28])]
  if (noted.length > 0) {
    sheets.push(table('Notes', ['Line', 'Account ID', 'Account Type', 'Account Name', 'Note'],
      noted.map((r) => [r.line, idCell(r.accountId), r.type, r.name, r.notes.join(' ')].map((v) => ({ v }))), [10, 12, 15, 34, 90]))
  }
  return sheets
}
