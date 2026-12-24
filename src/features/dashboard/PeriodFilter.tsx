import { Segmented } from '../../components/app/Controls'
import { MONTHS, type PeriodMode, type PeriodPick } from './companyMath'

const MODES: { value: PeriodMode; label: string }[] = [
  { value: 'ytd', label: 'YTD' }, { value: 'current', label: 'Current month' }, { value: 'quarter', label: 'Quarter' }, { value: 'semester', label: 'Semester' }, { value: 'custom', label: 'From / to' },
]
const select = 'h-9 rounded-control border bg-card px-2 text-13'

function MonthSelect({ label, value, onChange }: { label: string; value: number; onChange: (m: number) => void }) {
  return (
    <label className="inline-flex items-center gap-2 text-13 text-muted-foreground">
      {label}
      <select className={`${select} text-foreground`} value={value} onChange={(e) => onChange(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
    </label>
  )
}

/** Period of the Dashboard: whole months, because sales and KPIs are monthly. `shown` = the months on screen, the start of a new pick. */
export function PeriodFilter({ value, shown, years, year, onChange, onYear }: {
  value: PeriodPick; shown: { from: number; to: number }; years: number[]; year: number; onChange: (p: PeriodPick) => void; onYear: (y: number) => void
}) {
  const setMode = (mode: PeriodMode) => {
    if (mode === value.mode) return
    const n = mode === 'quarter' ? Math.ceil(shown.to / 3) : mode === 'semester' ? Math.ceil(shown.to / 6) : 1
    onChange({ mode, n, from: shown.from, to: shown.to })
  }
  const range = (from: number, to: number) => onChange({ ...value, from: Math.min(from, to), to: Math.max(from, to) })
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Period">
      <Segmented label="Period type" className="flex-wrap" value={value.mode} onChange={setMode} options={MODES} />
      {value.mode === 'quarter' && <Segmented label="Quarter" value={value.n} onChange={(n) => onChange({ ...value, n })} options={[1, 2, 3, 4].map((n) => ({ value: n, label: `Q${n}` }))} />}
      {value.mode === 'semester' && <Segmented label="Semester" value={value.n} onChange={(n) => onChange({ ...value, n })} options={[{ value: 1, label: 'S1, Jan to Jun' }, { value: 2, label: 'S2, Jul to Dec' }]} />}
      {value.mode === 'custom' && <><MonthSelect label="From" value={value.from} onChange={(m) => range(m, Math.max(m, value.to))} /><MonthSelect label="To" value={value.to} onChange={(m) => range(Math.min(value.from, m), m)} /></>}
      {years.length > 1 && value.mode !== 'current' && <select aria-label="Year" className={select} value={year} onChange={(e) => onYear(Number(e.target.value))}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>}
    </div>
  )
}
