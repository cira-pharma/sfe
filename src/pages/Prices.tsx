import { useMemo, useState } from 'react'
import { Download, Pencil, Search, Tag } from 'lucide-react'
import { toast } from 'sonner'
import { Field, FormDialog } from '../components/app/FormDialog'
import { EmptyState, ErrorState, PageHeader } from '../components/app/states'
import { Button } from '../components/ui/button'
import { Badge, Card, Input, Skeleton } from '../components/ui/misc'
import { useAsync } from '../features/dashboard/useAsync'
import { fetchPrices, savePrice, type PriceRow } from '../lib/api/prices'
import { downloadXlsxTables } from '../lib/xlsxExport'

const ALL = 'All'
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function EditPrice({ row, onClose, onDone }: { row: PriceRow; onClose: () => void; onDone: () => void }) {
  const [ex, setEx] = useState(String(row.ex_factory))
  const [pub, setPub] = useState(String(row.public_price))
  const e = Number(ex), p = Number(pub)
  const problem = !(e > 0) || !(p > 0) ? 'Write both prices.' : e > p ? 'The X-Factory price is higher than the public price.' : null
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={row.name_en} description="Reps and managers see the new prices on their Home page." submitLabel="Save prices" disabled={!!problem} onDone={onDone}
      onSubmit={async () => { await savePrice(row.item_ids, e, p); return { message: `${row.name_en}: prices saved` } }}>
      <Field label="X-Factory price (EGP)" htmlFor="ex"><Input id="ex" type="number" inputMode="decimal" step="0.01" min="0.01" required value={ex} onChange={(x) => setEx(x.target.value)} /></Field>
      <Field label="Public price (EGP)" htmlFor="pub" hint={problem ?? undefined}><Input id="pub" type="number" inputMode="decimal" step="0.01" min="0.01" required value={pub} onChange={(x) => setPub(x.target.value)} /></Field>
    </FormDialog>
  )
}

export default function Prices() {
  const list = useAsync('product-prices', fetchPrices)
  const [q, setQ] = useState('')
  const [line, setLine] = useState(ALL)
  const [edit, setEdit] = useState<PriceRow | null>(null)
  const rows = useMemo(() => list.data ?? [], [list.data])
  const lines = [ALL, ...new Set(rows.map((r) => r.line).sort())]
  const needle = q.trim().toLowerCase()
  const shown = rows.filter((r) => (line === ALL || r.line === line) && (!needle || [r.name_en, r.name_ar, ...r.item_ids].some((v) => v.toLowerCase().includes(needle))))

  const exportXlsx = async () => {
    try {
      await downloadXlsxTables('product-prices.xlsx', [{ name: 'Prices', rows: shown.map((r) => ({ 'Item ID': r.item_ids.join(', '), 'Item Arabic Name': r.name_ar, 'Item English Name': r.name_en, Line: r.line, 'X-Factory Price': r.ex_factory, 'Public Price': r.public_price })) }])
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Export failed') }
  }
  return (
    <div>
      <PageHeader title="Product Prices" description="X-Factory and public price of every product. Reps and managers see the prices of their own line in the Rep Portal."
        actions={<Button disabled={!shown.length} onClick={() => void exportXlsx()}><Download className="h-4 w-4" aria-hidden /> Export</Button>} />
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <div className="relative w-full sm:w-72"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input className="pl-9" aria-label="Search products" placeholder="Search name or item ID" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div role="group" aria-label="Line" className="flex flex-wrap gap-1">{lines.map((l) => <Button key={l} size="sm" variant={l === line ? 'primary' : undefined} aria-pressed={l === line} onClick={() => setLine(l)}>{l}</Button>)}</div>
          <span className="tnum ml-auto text-xs text-muted-foreground">{shown.length} of {rows.length} products</span>
        </div>
        {list.error ? <ErrorState message={list.error} onRetry={list.reload} />
          : list.loading ? <div className="space-y-3 p-4" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-5" />)}</div>
            : shown.length === 0 ? <EmptyState icon={Tag} title="No product found" description="Try another name, or choose All lines." /> : (
              <div className="max-h-[70vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-[1]"><tr className="border-b bg-muted text-left text-xs text-muted-foreground">
                    {['Product', 'Arabic name', 'Line', 'X-Factory (EGP)', 'Public (EGP)', 'Item ID', ''].map((h, i) => <th key={h} className={`whitespace-nowrap px-3 py-2 font-medium ${i === 3 || i === 4 ? 'text-right' : ''}`}>{h || <span className="sr-only">Edit</span>}</th>)}
                  </tr></thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.item_ids[0]} className="border-b last:border-0 hover:bg-muted/60">
                        <td className="px-3 py-2.5 font-medium">{r.name_en}</td>
                        <td className="px-3 py-2.5" dir="rtl" lang="ar">{r.name_ar}</td>
                        <td className="whitespace-nowrap px-3 py-2.5"><Badge>{r.line}</Badge></td>
                        <td className="tnum px-3 py-2.5 text-right">{money(r.ex_factory)}</td>
                        <td className="tnum px-3 py-2.5 text-right font-semibold">{money(r.public_price)}</td>
                        <td className="tnum px-3 py-2.5 text-xs text-muted-foreground">{r.item_ids.join(', ')}</td>
                        <td className="px-3 py-1.5 text-right"><Button size="sm" aria-label={`Edit the prices of ${r.name_en}`} onClick={() => setEdit(r)}><Pencil className="h-4 w-4" aria-hidden /> Edit</Button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Card>
      {edit && <EditPrice key={edit.item_ids[0]} row={edit} onClose={() => setEdit(null)} onDone={list.reload} />}
    </div>
  )
}
