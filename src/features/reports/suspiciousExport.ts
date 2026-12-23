// The Excel layout of the Suspicious Cases report: one "Detail" sheet, one row per rep and account, visit dates spread to the right in two merged groups.
import type { GridSheet, GridSheetCell } from '../../lib/xlsxExport.ts'
import type { AccountRow, Cluster, VisitStamp } from './suspiciousMath.ts'

/** Where an account sits, and the days the rep's direct manager has a visit on it (YYYY-MM-DD). Keyed by AccountRow.account_key. */
export interface AccountExtra { territory: string; brick: string; managerDays: Set<string> }
export interface ExportItem { cluster: Cluster; line: string; manager: string; accounts: AccountRow[]; extras: Map<string, AccountExtra> }
interface ExportLine {
  line: string; manager: string; rep: string; account: AccountRow; territory: string; brick: string; lat: number | null; lng: number | null
  direct: string[]; double: string[]; other: string[]
}

/** The same key as suspicious_cluster_detail_v2: account type + ':' + Account ID (or the account name without an id). */
export const exportAccountKey = (typeId: number | string | null | undefined, extId: string | null | undefined, raw: string | null | undefined): string => `${typeId ?? ''}:${extId ?? raw ?? ''}`

/** Oldest first: column 1 of a group is the first visit of every account, column 2 the second, and so on. */
const daysAsc = (log: VisitStamp[]): string[] => [...new Set(log.map((v) => v.d))].sort((a, b) => a.localeCompare(b))
const merge = (a: string[], b: string[]): string[] => [...new Set([...a, ...b])].sort((x, y) => x.localeCompare(y))

/** One line per rep and account: an account seen at two points of the same rep is one line. A day counts once, whatever the number of doctors. */
export function exportLines(items: ExportItem[]): ExportLine[] {
  const out = new Map<string, ExportLine>()
  for (const it of items) {
    for (const a of [...it.accounts].sort((x, y) => y.visits - x.visits || x.account_name.localeCompare(y.account_name))) {
      const extra = it.extras.get(a.account_key)
      const log = a.visit_log ?? []
      const withDirect = (v: VisitStamp) => v.dbl && (v.mgr === it.manager || extra?.managerDays.has(v.d) === true)
      const direct = daysAsc(log.filter((v) => !v.dbl))
      const double = daysAsc(log.filter(withDirect))
      const other = daysAsc(log.filter((v) => v.dbl && !withDirect(v)))
      const key = `${it.cluster.rep_id}|${a.account_key}`
      const seen = out.get(key)
      if (seen) {
        seen.direct = merge(seen.direct, direct); seen.double = merge(seen.double, double); seen.other = merge(seen.other, other)
      } else {
        out.set(key, { line: it.line, manager: it.manager, rep: it.cluster.rep_name, account: a, territory: extra?.territory ?? '', brick: extra?.brick ?? '', lat: a.acc_lat, lng: a.acc_lng, direct, double, other })
      }
    }
  }
  return [...out.values()]
}

const HEAD_FILL = { patternType: 'solid', fgColor: { rgb: 'E5E7EB' } }
const HEAD = { fill: HEAD_FILL, font: { bold: true }, alignment: { vertical: 'center', wrapText: true } }
const GROUP = { fill: HEAD_FILL, font: { bold: true }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } }
const DATE_FORMAT = '[$-409]d\\-mmm;@'
const COORD_FORMAT = '0.0000'
const COLUMNS: [string, number][] = [
  ['Line', 10.8], ['Manager', 18], ['Medical Rep', 22], ['Account ID', 12.4], ['Account name', 30], ['Territory', 17.2], ['Brick', 22], ['Type', 10.8], ['Shift', 10.8], ['Account latitude', 18.8], ['Account longitude', 19.8],
]
const DATE_WIDTH = 7.5
/** The groups are at least this wide, so their titles stay readable when there are few dates. */
const MIN_DIRECT = 4
const MIN_DOUBLE = 8

/** Excel serial number of a day: a real date, with no time zone shift. */
export const excelDay = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000 + 25569

export function suspiciousSheet(items: ExportItem[]): GridSheet {
  const lines = exportLines(items)
  const widest = (pick: (l: ExportLine) => string[]) => lines.reduce((m, l) => Math.max(m, pick(l).length), 0)
  const others = widest((l) => l.other)
  const groups = [
    { title: 'Medical Rep Direct Visits', size: Math.max(MIN_DIRECT, widest((l) => l.direct)), days: (l: ExportLine) => l.direct },
    { title: 'Direct Manager Double Visits', size: Math.max(MIN_DOUBLE, widest((l) => l.double)), days: (l: ExportLine) => l.double },
    // only when another manager (not the direct one) joined a visit, so those visits are neither lost nor put under the wrong manager
    ...(others > 0 ? [{ title: 'Other Manager Double Visits', size: Math.max(MIN_DIRECT, others), days: (l: ExportLine) => l.other }] : []),
  ]
  const head: GridSheetCell[] = COLUMNS.map(([v]) => ({ v, s: HEAD }))
  const merges: NonNullable<GridSheet['merges']> = []
  for (const g of groups) {
    merges.push({ s: { r: 0, c: head.length }, e: { r: 0, c: head.length + g.size - 1 } })
    for (let i = 0; i < g.size; i++) head.push({ v: i === 0 ? g.title : null, s: GROUP })
  }
  const body = lines.map((l): GridSheetCell[] => [
    ...[l.line, l.manager, l.rep, l.account.account_ext_id ?? '', l.account.account_name, l.territory, l.brick, l.account.acc_type_code ?? '', l.account.shift_group ?? ''].map((v) => ({ v })),
    { v: l.lat, z: COORD_FORMAT }, { v: l.lng, z: COORD_FORMAT },
    ...groups.flatMap((g) => { const days = g.days(l); return Array.from({ length: g.size }, (_, i): GridSheetCell => (i < days.length ? { v: excelDay(days[i]), z: DATE_FORMAT } : { v: null })) }),
  ])
  return {
    name: 'Detail', cells: [head, ...body], merges, widths: [...COLUMNS.map(([, w]) => w), ...groups.flatMap((g) => Array<number>(g.size).fill(DATE_WIDTH))], heights: [28.8],
    freeze: { rows: 1, cols: 0 }, autofilter: { row: 0, fromCol: 0, toCol: COLUMNS.length - 1, lastRow: lines.length },
  }
}

/** "Suspicious_Cases_2026-11.xlsx" -> "Suspicious_Cases_Sara_Mohamed_2026-11.xlsx". */
export const repFileName = (base: string, rep: string): string => base.replace('Suspicious_Cases_', `Suspicious_Cases_${rep.trim().replace(/[\\/:*?"<>|\s]+/g, '_')}_`)
