import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { X as CloseIcon } from 'lucide-react'
import { Card, Input } from '../../components/ui/misc'
import { profileHref } from '../profile/profileLinks'
import { cn } from '../../lib/utils'
import { fmtPct } from './kpiMath'
import { QUADRANTS, countQuadrants, type RepPoint } from './companyMath'

/** Fixed colour per line (follows the line, never its rank). */
export const lineColor = (id: number): string => `var(--chart-${((id - 1) % 6) + 1})`

const PAD = { left: 46, right: 22, top: 14, bottom: 42 }
const TIP_W = 270
const HIT = 26 // px around a dot that still counts as a click on it

/** Width of an element, kept up to date. */
function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [width, setWidth] = useState(0)
  const [el, setEl] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [el])
  return [setEl, width]
}

const steps = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)
const floorTo = (v: number, s: number) => Math.floor(v / s + 1e-9) * s
const ceilTo = (v: number, s: number) => Math.ceil(v / s - 1e-9) * s

function PercentBox({ label, value, onChange }: { label: string; value: number; onChange: (v: number | null) => void }) {
  const shown = String(Math.round(value * 1000) / 10)
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft !== null && draft !== shown) { const n = Number(draft); onChange(draft.trim() !== '' && n > 0 ? n / 100 : null) }
    setDraft(null)
  }
  return (
    <label className="inline-flex items-center gap-2 whitespace-nowrap text-13">
      {label}
      <Input type="number" inputMode="decimal" min={1} step="any" className="w-20" value={draft ?? shown} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
      %
    </label>
  )
}

export function RepMatrix({ points, highSales, highKpi, kpiIsAverage, onHighSales, onHighKpi, resigned, onResigned, selected, onSelect, lines, managers, note }: {
  points: RepPoint[]; highSales: number; highKpi: number; kpiIsAverage: boolean
  onHighSales: (v: number | null) => void; onHighKpi: (v: number | null) => void
  resigned: boolean; onResigned: (v: boolean) => void
  selected: number | null; onSelect: (id: number | null) => void
  lines: Map<number, string>; managers: Map<number, string>; note?: string
}) {
  const [setBox, w] = useWidth()
  const svgRef = useRef<SVGSVGElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const h = w < 560 ? 440 : 520

  const xs = [...points.map((p) => p.total), highKpi]
  const ys = [...points.map((p) => p.ach), highSales]
  const x0 = Math.max(0, floorTo(Math.min(...xs) - 0.02, 0.1))
  const x1 = ceilTo(Math.max(...xs) + 0.02, 0.1)
  const y0 = Math.max(0, floorTo(Math.min(...ys) - 0.04, 0.2))
  const y1 = ceilTo(Math.max(...ys) + 0.06, 0.2)
  const X = (v: number) => PAD.left + ((v - x0) / (x1 - x0)) * (w - PAD.left - PAD.right)
  const Y = (v: number) => h - PAD.bottom - ((v - y0) / (y1 - y0)) * (h - PAD.bottom - PAD.top)
  const tx = X(highKpi)
  const ty = Y(highSales)
  const counts = countQuadrants(points)
  const yStep = y1 - y0 > 3.2 ? 1 : y1 - y0 > 1.6 ? 0.4 : 0.2
  const sel = points.find((p) => p.id === selected) ?? null
  const hov = points.find((p) => p.id === hover && p.id !== selected) ?? null
  const usedLines = [...lines].filter(([id]) => points.some((p) => p.line === id))

  const nearest = (e: MouseEvent): RepPoint | null => {
    const b = svgRef.current?.getBoundingClientRect()
    if (!b) return null
    let best: RepPoint | null = null
    let dist = HIT
    for (const p of points) {
      const d = Math.hypot(X(p.total) - (e.clientX - b.left), Y(p.ach) - (e.clientY - b.top))
      if (d < dist) { dist = d; best = p }
    }
    return best
  }
  const corner = (key: 'hh' | 'hl' | 'lh' | 'll') => {
    const right = key === 'hh' || key === 'lh'
    const top = key[0] === 'h'
    return (
      <text key={key} x={right ? w - PAD.right - 8 : PAD.left + 8} y={top ? PAD.top + 18 : h - PAD.bottom - 10} textAnchor={right ? 'end' : 'start'} className="fill-foreground text-13 font-bold">
        {w < 560 ? counts[key] : `${QUADRANTS.find((q) => q.key === key)?.title}: ${counts[key]}`}
      </text>
    )
  }
  const tipLeft = sel ? Math.max(0, Math.min(w - TIP_W, X(sel.total) + TIP_W + 18 > w ? X(sel.total) - TIP_W - 14 : X(sel.total) + 14)) : 0
  const tipTop = sel ? Math.max(0, Math.min(h - 330, Y(sel.ach) - 90)) : 0
  const detail: [string, string][] = sel ? [
    ['Manager', sel.manager === null ? 'Vacant' : managers.get(sel.manager) ?? 'n/a'],
    ['Sales ach', fmtPct(sel.ach)], ['Sales / target', `${(sel.sales.s / 1e6).toFixed(2)}M / ${(sel.sales.t / 1e6).toFixed(2)}M`],
    ['Total KPI', fmtPct(sel.total)], ['PCF', fmtPct(sel.kpi.pcf)], ['Coverage', fmtPct(sel.kpi.coverage)], ['Ach CR', fmtPct(sel.kpi.ach_cr)], ['Months counted', String(sel.months)],
  ] : []

  return (
    <Card id="rep-matrix" className="scroll-mt-32 p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div>
          <h2 className="font-display text-base font-bold">Sales vs KPI matrix</h2>
          <p className="text-13 text-muted-foreground">Each dot is a rep. Click a dot to see who it is.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Input type="search" list="matrix-reps" placeholder="Find a rep" aria-label="Find a rep on the matrix" className="w-52" value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              const hit = points.find((p) => p.name.toLowerCase() === e.target.value.trim().toLowerCase())
              if (hit) onSelect(hit.id)
            }} />
          <datalist id="matrix-reps">{points.map((p) => <option key={p.id} value={p.name} />)}</datalist>
          <PercentBox label="High sales from" value={highSales} onChange={onHighSales} />
          <PercentBox label="High KPI from" value={highKpi} onChange={onHighKpi} />
          <label className="inline-flex items-center gap-2 text-13"><input type="checkbox" checked={resigned} onChange={(e) => onResigned(e.target.checked)} /> Include resigned</label>
        </div>
      </div>

      <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-13 text-muted-foreground">
        {usedLines.map(([id, name]) => <span key={id} className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: lineColor(id) }} />{name}</span>)}
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-full border-2 border-muted-foreground" />Hired in the last 6 months</span>
        <span>Up: sales achievement</span>
      </div>

      {points.length === 0 ? <p className="py-16 text-center text-13 text-muted-foreground">No rep has both sales and KPI in this period.</p> : (
        <div ref={setBox} className="relative" onMouseLeave={() => setHover(null)}>
          {w > 0 && (
            <svg ref={svgRef} width={w} height={h} role="img" aria-label="Reps by Total KPI (across) and sales achievement (up). The same reps are listed below by group." className="block cursor-pointer"
              onClick={(e) => { const p = nearest(e); onSelect(p && p.id !== selected ? p.id : null) }} onMouseMove={(e) => setHover(nearest(e)?.id ?? null)}>
              <rect x={tx} y={PAD.top} width={Math.max(0, w - PAD.right - tx)} height={Math.max(0, ty - PAD.top)} className="fill-success-soft" opacity={0.6} />
              <rect x={PAD.left} y={ty} width={Math.max(0, tx - PAD.left)} height={Math.max(0, h - PAD.bottom - ty)} className="fill-danger-soft" opacity={0.6} />
              {steps(x0, x1, 0.1).map((v) => <text key={v} x={X(v)} y={h - PAD.bottom + 18} textAnchor="middle" className="fill-muted-foreground text-xs">{Math.round(v * 100)}%</text>)}
              {steps(y0, y0 + floorTo(y1 - y0, yStep), yStep).map((v) => (
                <g key={v}>
                  <line x1={PAD.left} x2={w - PAD.right} y1={Y(v)} y2={Y(v)} stroke="hsl(var(--border))" />
                  <text x={PAD.left - 8} y={Y(v) + 4} textAnchor="end" className="fill-muted-foreground text-xs">{Math.round(v * 100)}%</text>
                </g>
              ))}
              <text x={(PAD.left + w - PAD.right) / 2} y={h - 4} textAnchor="middle" className="fill-muted-foreground text-xs">Total KPI</text>
              <g stroke="hsl(var(--foreground))" strokeDasharray="4 4">
                <line x1={tx} x2={tx} y1={PAD.top} y2={h - PAD.bottom} />
                <line x1={PAD.left} x2={w - PAD.right} y1={ty} y2={ty} />
              </g>
              {(['hh', 'hl', 'lh', 'll'] as const).map(corner)}
              {[...points].sort((a, b) => Number(a.id === selected) - Number(b.id === selected)).map((p) => {
                const on = p.id === selected
                return (
                  <circle key={p.id} cx={X(p.total)} cy={Y(p.ach)} r={on ? 9 : 6} opacity={p.active ? 1 : 0.5} strokeWidth={on || p.isNew ? 2.5 : 1.5}
                    fill={p.isNew ? 'hsl(var(--card))' : lineColor(p.line)} stroke={on ? 'hsl(var(--foreground))' : p.isNew ? lineColor(p.line) : 'hsl(var(--card))'} />
                )
              })}
            </svg>
          )}
          {hov && (
            <div className="pointer-events-none absolute z-10 -translate-x-1/2 whitespace-nowrap rounded-control bg-foreground px-2.5 py-1 text-xs text-background" style={{ left: Math.max(80, Math.min(w - 80, X(hov.total))), top: Math.max(0, Y(hov.ach) - 38) }}>
              {hov.name}, {lines.get(hov.line)}
            </div>
          )}
          {sel && (
            <div role="status" className="absolute z-10 rounded-card border bg-popover p-4 text-13 shadow-pop" style={{ left: tipLeft, top: tipTop, width: Math.min(TIP_W, w) }}>
              <button type="button" aria-label="Close" onClick={() => onSelect(null)} className="absolute right-2 top-2 rounded-control p-1.5 hover:bg-muted"><CloseIcon className="h-4 w-4" aria-hidden /></button>
              <h3 className="pr-7 font-display text-base font-bold leading-5">{sel.name}</h3>
              <p className="mt-1 flex items-center gap-1.5 font-semibold"><span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: lineColor(sel.line) }} />{lines.get(sel.line)}{!sel.active && ', resigned'}</p>
              <p className="text-muted-foreground">{QUADRANTS.find((q) => q.key === sel.q)?.title}</p>
              <dl className="tnum mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
                {detail.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}
              </dl>
              <Link to={profileHref('rep', sel.id)} className="mt-3 inline-block font-semibold text-accent-foreground underline underline-offset-2">Open 360 view</Link>
            </div>
          )}
        </div>
      )}
      <p className="mt-2 text-13 text-muted-foreground">KPI limit {kpiIsAverage ? 'is the company average for the period' : 'set by you (clear it to go back to the company average)'}. {note}</p>
    </Card>
  )
}

/** The reps of each group by name: the same data as the matrix, readable without the chart. */
export function QuadrantLists({ points, selected, onSelect, lines }: { points: RepPoint[]; selected: number | null; onSelect: (id: number) => void; lines: Map<number, string> }) {
  const total = points.reduce((a, p) => a + p.sales.s, 0)
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {QUADRANTS.map((q) => {
        const list = points.filter((p) => p.q === q.key).sort((a, b) => (q.key[0] === 'h' ? b.ach - a.ach : a.ach - b.ach))
        return (
          <Card key={q.key} className="p-5">
            <h3 className="font-display text-sm font-bold">{q.title}</h3>
            <p className="flex items-baseline gap-2"><span className="tnum font-display text-kpi font-extrabold tracking-tight">{list.length}</span><span className="text-13 text-muted-foreground">reps, {total > 0 ? fmtPct(list.reduce((a, p) => a + p.sales.s, 0) / total, 0) : '0%'} of their sales</span></p>
            <p className="text-13 text-muted-foreground">{q.hint}</p>
            {list.length > 0 && <p className="mt-3 text-right text-xs text-muted-foreground">Sales ach / KPI</p>}
            <ul className="-mx-2 max-h-72 overflow-y-auto">
              {list.map((p) => (
                <li key={p.id}>
                  <button type="button" aria-pressed={p.id === selected} onClick={() => onSelect(p.id)} className={cn('flex min-h-9 w-full items-center gap-2 rounded-control px-2 py-1 text-left text-13 hover:bg-muted', p.id === selected && 'bg-muted')}>
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: lineColor(p.line) }} />
                    <span className="min-w-0 flex-1">{p.name} <span className="text-muted-foreground">{lines.get(p.line)}</span></span>
                    <span className="tnum shrink-0">{fmtPct(p.ach, 0)} / {fmtPct(p.total, 0)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {list.length === 0 && <p className="mt-3 text-13 text-muted-foreground">No reps here.</p>}
          </Card>
        )
      })}
    </div>
  )
}
