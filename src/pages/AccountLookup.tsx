import { useMemo, useRef, useState } from 'react'
import { Download, FileUp, ListChecks } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, PageHeader } from '../components/app/states'
import { Button } from '../components/ui/button'
import { Badge, Card, Skeleton } from '../components/ui/misc'
import { useMonth } from '../context/MonthContext'
import {
  lookupAccounts, lookupSheets, OUTPUT_HEADERS, outputCells, readInputs, REQUIRED, TEMPLATE_HEADERS, WANTED, type LookupInput, type LookupStatus,
} from '../features/accountLookup/lookupMath'
import { useAsync } from '../features/dashboard/useAsync'
import { downloadTemplate } from '../features/uploads/UploadWizard'
import { fetchListAccounts, hasTargetList } from '../lib/api/accountLookup'
import { openWorkbook, readColumns } from '../lib/excel'
import { cn } from '../lib/utils'
import { downloadXlsxGrids } from '../lib/xlsxExport'

interface Loaded { key: number; file: string; inputs: LookupInput[]; blank: number }
let uploads = 0 // one cache key per uploaded file

const STATUS: { key: LookupStatus; label: string; hint: string; tone: 'success' | 'danger' | 'warning' }[] = [
  { key: 'found', label: 'Found', hint: 'In the Target List with a rep and a manager', tone: 'success' },
  { key: 'check', label: 'Check the ID', hint: 'The name in your sheet is another account', tone: 'danger' },
  { key: 'vacant', label: 'Vacant', hint: 'Found, but there is no rep or manager', tone: 'warning' },
  { key: 'not_found', label: 'Not found', hint: 'This line, type and ID is not in the list', tone: 'danger' },
]

/** The first sheet that has the three needed columns. */
function parseFile(buf: ArrayBuffer): { inputs: LookupInput[]; blank: number } {
  const wb = openWorkbook(buf)
  let missing: string[] | null = null
  for (const name of wb.SheetNames) {
    const read = readColumns(wb.Sheets[name], WANTED)
    const lacks = read.missing.filter((m) => m in REQUIRED).map((m) => REQUIRED[m])
    if (lacks.length === 0) return readInputs(read.rows)
    if (!missing || lacks.length < missing.length) missing = lacks
  }
  throw new Error(`Column not found: ${(missing ?? Object.values(REQUIRED)).join(', ')}. The first row must hold the headers Line, Account ID and Account Type.`)
}

export default function AccountLookup() {
  const { month } = useMonth()
  const input = useRef<HTMLInputElement>(null)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [status, setStatus] = useState<LookupStatus | null>(null)
  const [exporting, setExporting] = useState(false)

  const list = useAsync(`account-lookup:${month}:${loaded?.key ?? 0}`, async () => {
    if (!loaded) return null
    const [exists, accounts] = await Promise.all([hasTargetList(month), fetchListAccounts(month, loaded.inputs.map((i) => i.accountId).filter(Boolean))])
    return { exists, accounts }
  })
  const rows = useMemo(() => (loaded && list.data ? lookupAccounts(loaded.inputs, list.data.accounts) : []), [loaded, list.data])
  const shown = status ? rows.filter((r) => r.status === status) : rows
  const noList = list.data !== null && !list.data.exists

  const onFile = async (file: File | undefined) => {
    if (input.current) input.current.value = ''
    if (!file) return
    setFileError(null)
    setStatus(null)
    try {
      const parsed = parseFile(await file.arrayBuffer())
      if (parsed.inputs.length === 0) throw new Error('The sheet has the right headers but no accounts under them.')
      setLoaded({ key: ++uploads, file: file.name, ...parsed })
    } catch (e) {
      setLoaded(null)
      setFileError(e instanceof Error ? e.message : 'The file could not be read')
    }
  }

  const exportXlsx = async () => {
    setExporting(true)
    try {
      await downloadXlsxGrids(`accounts-${month.slice(0, 7)}.xlsx`, lookupSheets(rows))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Account Lookup"
        description="Upload accounts with their Line, Account ID and Account Type to get the rep, manager and territory of each one."
        actions={<Button onClick={() => downloadTemplate(TEMPLATE_HEADERS, 'account-lookup-template.xlsx')}><Download className="h-4 w-4" aria-hidden /> Template</Button>}
      />
      <p className="-mt-3 mb-5 text-sm text-muted-foreground">Target List and team of <b className="tnum text-foreground">{month.slice(0, 7)}</b> — change the month with the picker in the top bar.</p>

      <label
        htmlFor="lookup-file"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); void onFile(e.dataTransfer.files[0]) }}
        className="mb-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed bg-card px-6 py-8 text-center focus-within:ring-2 focus-within:ring-primary hover:bg-muted"
      >
        <FileUp className="h-6 w-6 text-muted-foreground" aria-hidden />
        <span className="text-sm font-medium">{loaded ? `${loaded.file} — drop or click to use another file` : 'Drop an Excel file here, or click to choose'}</span>
        <span className="text-xs text-muted-foreground">Account Name is optional: when it is there, IDs that belong to another account are flagged. The file is read in your browser and not saved.</span>
        <input ref={input} id="lookup-file" type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={(e) => void onFile(e.target.files?.[0])} />
      </label>

      {fileError && <div role="alert" className="mb-4 rounded-control bg-danger-soft px-4 py-3 text-sm text-danger">{fileError}</div>}

      {loaded && (list.error ? (
        <Card><ErrorState message={list.error} onRetry={list.reload} /></Card>
      ) : list.loading ? (
        <Card><div className="space-y-3 p-4" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-5" />)}</div></Card>
      ) : noList ? (
        <Card><EmptyState icon={ListChecks} title="No Target List for this month" description="Upload the list first, or pick another month in the top bar." /></Card>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STATUS.map((s) => {
              const n = rows.filter((r) => r.status === s.key).length
              return (
                <button key={s.key} aria-pressed={status === s.key} onClick={() => setStatus(status === s.key ? null : s.key)}
                  className={cn('rounded-card border bg-card p-4 text-left transition-colors hover:bg-muted', status === s.key && 'border-primary ring-1 ring-primary')}>
                  <div className="text-xs font-medium text-muted-foreground">{s.label}</div>
                  <div className={cn('tnum mt-1 text-2xl font-semibold', n > 0 && s.tone === 'danger' && 'text-danger', n > 0 && s.tone === 'warning' && 'text-warning')}>{n.toLocaleString()}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{s.hint}</div>
                </button>
              )
            })}
          </div>
          <Card>
            <div className="flex flex-wrap items-center gap-2 border-b p-3 text-xs text-muted-foreground">
              <span className="tnum">{shown.length.toLocaleString()} of {rows.length.toLocaleString()} accounts{loaded.blank > 0 && ` · ${loaded.blank} blank row(s) skipped`}</span>
              <Button size="sm" className="ml-auto" disabled={exporting} onClick={() => void exportXlsx()}>
                <Download className="h-4 w-4" aria-hidden /> {exporting ? 'Exporting…' : `Export all (${rows.length.toLocaleString()})`}
              </Button>
            </div>
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0">
                  <tr className="border-b bg-muted text-left text-xs text-muted-foreground">
                    {[...OUTPUT_HEADERS, 'Notes'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, i) => {
                    const st = STATUS.find((s) => s.key === r.status)
                    return (
                      <tr key={i} className="border-b align-top last:border-0 hover:bg-muted/60">
                        {outputCells(r).map((v, c) => <td key={c} dir="auto" className={cn('px-3 py-2.5', c === 3 && 'tnum', c !== 4 && 'whitespace-nowrap')}>{v}</td>)}
                        <td className="min-w-56 px-3 py-2.5 text-xs text-muted-foreground">
                          {r.status !== 'found' && st && <Badge tone={st.tone}>{st.label}</Badge>}
                          {r.notes.map((n) => <div key={n} className="mt-1">{n}</div>)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ))}
    </div>
  )
}
