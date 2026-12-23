import { useMemo, useState } from 'react'
import { Activity, AlertTriangle, CalendarDays, CalendarX2, CheckCircle2, Clock, GraduationCap, Handshake, ListChecks, Moon, Package, Palmtree, PieChart, Sun, Target, TrendingUp } from 'lucide-react'
import { Badge, Skeleton } from '../../components/ui/misc'
import { ErrorState } from '../../components/app/states'
import { useDateRange } from '../../context/DateRangeContext'
import { periodLabel } from '../../lib/dateRange'
import { kpiTone, toneText, type Tone } from '../../lib/kpi'
import {
  fetchCompanyKpiYear, fetchJointFor, fetchLastVisitDay, fetchRepCoachingFull, fetchRepDays, fetchRepKpiYear, fetchRepLeaves, fetchRepsSalesAch, fetchRepSpecMix, fetchRepVisitsLite,
  fetchSalesCube, fetchSalesMonthList, lastDayOf, yearMonths, yearStart, type DaySlot, type RepMonthKpi,
} from '../../lib/api/profile'
import { cn } from '../../lib/utils'
import { fmtInt, fmtPct, fmtRate } from '../dashboard/kpiMath'
import { useAsync } from '../dashboard/useAsync'
import { fmtNum, monthLong, monthShort } from '../reports/salesMath'
import { Big, Body, DetailSheet, InfoCard, Lines, MarkBar, Ring, Rows, YtdTile, type SheetData } from './cards360'
import { coachSummary, monthlyAvg, skillViews } from './coachingAnalysis'
import { attention, byWeekday, daySummaries, farVisits, FAR_METERS, leaveDays, missingDays, rankOf, sumByType, weekday, ytdEnd, ytdKpi, type YtdKpiMonth } from './rep360Math'
import { salesByMonth, salesByProduct } from './salesFold'

const pct0 = (v: number) => `${Math.round(v)}%`
const compact = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v)))
const dayText = (d: string) => `${weekday(d)} ${Number(d.slice(8))} ${monthShort(d)}`
const days = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} day${n === 1 ? '' : 's'}`
const ytdRow = (k: RepMonthKpi): YtdKpiMonth => k

const DAY_BG: Record<string, string> = { worked: 'var(--st-worked)', leave: 'var(--st-leave)', office_work: 'var(--st-ow)', activity: 'var(--st-activity)', missing: 'var(--st-missing)' }
const DAY_TEXT: Record<string, string> = { worked: 'Worked', leave: 'Leave', office_work: 'Office work', activity: 'Activity', missing: 'Missing' }
const WAITING = 'repeating-linear-gradient(45deg, hsl(var(--muted-foreground) / .45) 0 2px, transparent 2px 4px)'

/** Month calendar, AM bar over PM bar. A missing slot after the last uploaded visit day is shown as "not uploaded". */
function DayGrid({ slots, from, lastUpload }: { slots: DaySlot[]; from: string; lastUpload: string | null }) {
  const by = new Map(slots.map((s) => [`${s.day}|${s.shift}`, s]))
  const last = slots.reduce((a, s) => (s.day > a ? s.day : a), from)
  const list: string[] = []
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${last}T00:00:00Z`); t += 86400000) list.push(new Date(t).toISOString().slice(0, 10))
  const lead = (new Date(`${from}T00:00:00Z`).getUTCDay() + 1) % 7 // the week starts on Saturday
  const waiting = (s: DaySlot) => s.status === 'missing' && lastUpload !== null && s.day > lastUpload
  const used = [...Object.keys(DAY_TEXT)].filter((k) => slots.some((s) => s.status === k && !waiting(s)))
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-muted-foreground">
        {['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d) => <div key={d}>{d}</div>)}
        {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} />)}
        {list.map((d) => (
          <div key={d} className="pb-1">
            <div className="tnum leading-4">{Number(d.slice(8))}</div>
            {(['AM', 'PM'] as const).map((sh) => {
              const s = by.get(`${d}|${sh}`)
              const label = !s ? 'off' : waiting(s) ? 'visits not uploaded yet' : `${(DAY_TEXT[s.status] ?? s.status).toLowerCase()}${s.visits ? `, ${s.visits} visits` : ''}`
              return <div key={sh} role="img" aria-label={`${d} ${sh}: ${label}`} title={`${dayText(d)} ${sh}: ${label}`} className={cn('mt-0.5 h-2 rounded-sm', !s && 'bg-muted')} style={s ? { background: waiting(s) ? WAITING : DAY_BG[s.status] } : undefined} />
            })}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
        {used.map((k) => <span key={k} className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: DAY_BG[k] }} />{DAY_TEXT[k]}</span>)}
        {slots.some(waiting) && <span className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: WAITING }} />Not uploaded yet</span>}
      </div>
    </div>
  )
}

export function RepOverview({ repId, managerId, month, teamIds, onCoaching }: { repId: number; managerId: number | null; month: string; teamIds: number[]; onCoaching: () => void }) {
  const range = useDateRange()
  const [sheet, setSheet] = useState<SheetData | null>(null)
  const year = month.slice(0, 4)
  const start = yearStart(month)
  const months = useMemo(() => yearMonths(month).filter((m) => m <= month), [month])

  const salesMonths = useAsync('prof:salesmonths', fetchSalesMonthList)
  const end = salesMonths.data ? ytdEnd(salesMonths.data, month) ?? month : null
  const endDay = end ? lastDayOf(end) : null
  const k = end ?? 'wait'

  const kpiQ = useAsync(`prof:kpi:${repId}:${year}`, () => fetchRepKpiYear(repId, month))
  const companyQ = useAsync(`prof:cokpi:${month}`, () => fetchCompanyKpiYear(month))
  const salesQ = useAsync(`prof:sales:rep_id:${repId}:${year}`, () => fetchSalesCube('rep_id', repId, month))
  const salesAchQ = useAsync(`prof:salesach:${k}`, () => (end ? fetchRepsSalesAch(start, end) : Promise.resolve([])))
  const ytdDaysQ = useAsync(`prof:ytddays:${repId}:${k}`, async () => {
    if (!endDay) return null
    const [slots, leaves] = await Promise.all([fetchRepDays(repId, start, endDay), fetchRepLeaves(repId, start, endDay)])
    return { slots, leaves }
  })
  const coachQ = useAsync(`prof:coachfull:${repId}:${managerId ?? 0}:${k}`, () => (end ? fetchRepCoachingFull(repId, managerId, start, end) : Promise.resolve(null)))
  const daysQ = useAsync(`prof:days:${repId}:${range.from}:${range.to}`, () => fetchRepDays(repId, range.from, range.to))
  const uploadQ = useAsync('prof:lastvisitday', fetchLastVisitDay)
  const visitsQ = useAsync(`prof:visitslite:${repId}:${range.from}:${range.to}`, () => fetchRepVisitsLite(repId, range.from, range.to))
  const jointQ = useAsync(`prof:joint:rep:${repId}:${month}`, () => fetchJointFor('rep', repId, month))
  const mixQ = useAsync(`prof:mix:${repId}:${month}`, () => fetchRepSpecMix(repId, month))

  /* ---------------- derived ---------------- */
  const series = useMemo(() => (kpiQ.data ?? []).filter((x): x is RepMonthKpi => x !== null && x.month <= month), [kpiQ.data, month])
  const cur = series.find((x) => x.month === month) ?? null
  const ytd = useMemo(() => (end ? ytdKpi(series.map(ytdRow), start, end) : null), [series, start, end])
  const companyRows = companyQ.data
  const ranks = useMemo(() => {
    if (!companyRows || !end) return null
    const inYtd = companyRows.filter((r) => r.month <= end)
    const span = new Set(inYtd.map((r) => r.month)).size
    const byRep = new Map<number, YtdKpiMonth[]>()
    for (const r of inYtd) byRep.set(r.rep_id, [...(byRep.get(r.rep_id) ?? []), r])
    const full = [...byRep].filter(([, rs]) => new Set(rs.map((r) => r.month)).size === span)
    const fullIds = new Set(full.map(([id]) => id))
    const now = companyRows.filter((r) => r.month === month).map((r) => ({ id: r.rep_id, v: r.total_kpi }))
    return {
      month: rankOf(now, repId), team: rankOf(now.filter((r) => teamIds.includes(r.id)), repId),
      ytd: rankOf(full.map(([id, rs]) => ({ id, v: ytdKpi(rs, start, end).total })), repId),
      sales: rankOf((salesAchQ.data ?? []).filter((r) => fullIds.has(r.id)), repId),
      company: ytdKpi(inYtd, start, end).total,
    }
  }, [companyRows, salesAchQ.data, end, start, month, repId, teamIds])

  const salesRows = useMemo(() => (end ? salesByMonth(salesQ.data ?? [], months.filter((m) => m <= end)).filter((m) => m.hasData) : []), [salesQ.data, months, end])
  const sTot = salesRows.reduce((a, m) => ({ s: a.s + m.sales, t: a.t + m.target }), { s: 0, t: 0 })
  const sAch = sTot.t > 0 ? sTot.s / sTot.t : null
  const products = useMemo(() => salesByProduct(salesQ.data ?? [], salesRows.map((m) => m.month)), [salesQ.data, salesRows])

  const att = useMemo(() => {
    const d = ytdDaysQ.data
    if (!d) return null
    const leave = leaveDays(d.slots, d.leaves)
    return { leave, total: leave.reduce((a, x) => a + x.days, 0), types: sumByType(leave), am: missingDays(d.slots, 'AM'), pm: missingDays(d.slots, 'PM') }
  }, [ytdDaysQ.data])

  const coachVisits = coachQ.data?.visits
  const catalog = coachQ.data?.catalog
  const coach = useMemo(() => {
    if (!coachVisits || !catalog) return null
    const ms = months.filter((m) => end !== null && m <= end)
    return { sum: coachSummary(coachVisits), skills: skillViews(coachVisits, catalog, ms), months: ms, monthly: monthlyAvg(coachVisits, ms) }
  }, [coachVisits, catalog, months, end])
  const company = coachQ.data?.company ?? null
  const companyByMonth = new Map((coachQ.data?.trend ?? []).map((t) => [t.month, t.avg_score]))

  const notVisited = cur && cur.list_doctors !== null ? cur.list_doctors - (cur.covered_doctors ?? 0) : null
  const alerts = attention({
    notVisited, listSize: cur?.list_doctors ?? null, sales: salesRows, callRatePm: cur?.call_rate_pm ?? null, targetPm: cur?.target_pm ?? null, callRateAm: cur?.call_rate_am ?? null, targetAm: cur?.target_am ?? null,
    coachAvg: coach?.sum.avg ?? null, coachCompany: company, weakestSkill: coach?.skills[0]?.name ?? null,
  })
  const alertsLoading = kpiQ.loading || salesQ.loading || salesMonths.loading || coachQ.loading
  const recent = useMemo(() => daySummaries(visitsQ.data ?? []), [visitsQ.data])
  const period = end ? `January to ${monthLong(end)}` : year
  const ytdLoading = salesMonths.loading || end === null
  const rankText = (r: { rank: number; of: number } | null | undefined) => (r ? `Rank ${r.rank} of ${r.of} reps with the full period` : null)
  const lines = (...l: (string | null | false)[]) => l.filter((x): x is string => !!x)
  const topShare = products.length > 0 && sTot.s > 0 ? products[0].sales / sTot.s : null
  const rest = { s: sTot.s - (products[0]?.sales ?? 0), t: sTot.t - (products[0]?.target ?? 0) }
  const wd = att ? byWeekday(att.am) : []
  const wdMax = Math.max(1, ...wd.map((w) => w.n))

  /* ---------------- details ---------------- */
  const kpiSheet = (): SheetData => ({ title: 'KPI per month', text: 'Total KPI, then PCF / Coverage / Ach CR.', rows: series.map((x) => ({ a: monthLong(x.month), b: `${fmtPct(x.total_kpi)}   (${fmtPct(x.pcf, 0)} / ${fmtPct(x.coverage, 0)} / ${fmtPct(x.ach_cr, 0)})` })) })
  const salesSheet = (): SheetData => ({ title: 'Sales per month', text: `${period}. Sales of target, then achievement.`, rows: salesRows.map((m) => ({ a: `${monthLong(m.month)}${m.vacant ? ' (vacant)' : ''}`, b: `${fmtNum(m.sales)} of ${fmtNum(m.target)}   ${fmtPct(m.ach, 0)}` })) })
  const productSheet = (): SheetData => ({ title: 'Sales per product', text: `${period}. Sales of target, then achievement.`, rows: products.map((p) => ({ a: p.product, b: `${fmtNum(p.sales)} of ${fmtNum(p.target)}   ${fmtPct(p.ach, 0)}` })) })
  const callSheet = (): SheetData => ({ title: 'Call rate per month', text: 'PM / AM / Pharmacy.', rows: series.map((x) => ({ a: monthLong(x.month), b: `${fmtRate(x.call_rate_pm)} / ${fmtRate(x.call_rate_am)} / ${fmtRate(x.call_rate_pharmacy)}` })) })
  const missSheet = (sh: 'AM' | 'PM', list: string[]): SheetData => ({ title: `${sh} missing days`, text: `${period}, ${days(list.length)}.`, rows: list.map((d) => ({ a: `${Number(d.slice(8))} ${monthLong(d)}`, b: weekday(d) })) })

  return (
    <div className="space-y-6">
      {/* ---------- year to date ---------- */}
      <section aria-label="Year to date">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
          <h3 className="font-display text-base font-bold">Year to date</h3>
          {salesMonths.error ? <span className="text-13 text-danger">{salesMonths.error}</span> : <span className="text-13 text-muted-foreground">{end ? `${period}. Every card here stops at the last month with sales.` : 'Loading…'}</span>}
        </div>
        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          <YtdTile sec="sales" icon={TrendingUp} label="YTD Sales Ach" value={fmtPct(sAch)} tone={kpiTone(sAch, 1)} loading={ytdLoading || salesQ.loading} error={salesQ.error} onDetails={salesRows.length > 0 ? () => setSheet(salesSheet()) : undefined}
            lines={lines(sTot.t > 0 ? `${fmtNum(sTot.s)} of ${fmtNum(sTot.t)}` : 'No sales in this period', rankText(ranks?.sales))} />
          <YtdTile icon={Target} label="YTD Total KPI" value={fmtPct(ytd?.total ?? null)} tone={kpiTone(ytd?.total, 1)} loading={ytdLoading || kpiQ.loading} error={kpiQ.error} onDetails={() => setSheet(kpiSheet())}
            lines={lines(`PCF ${fmtPct(ytd?.pcf ?? null, 0)}, Coverage ${fmtPct(ytd?.coverage ?? null, 0)}, Ach CR ${fmtPct(ytd?.ach_cr ?? null, 0)}`, ranks?.company != null && `Company ${fmtPct(ranks.company)}`, rankText(ranks?.ytd))} />
          <YtdTile sec="coaching" icon={GraduationCap} label="YTD Coaching Skills" value={coach?.sum.avg == null ? '—' : `${coach.sum.avg.toFixed(2)} / 5`} loading={ytdLoading || coachQ.loading} error={coachQ.error} onDetails={onCoaching} detailsText="Analysis"
            tone={coach?.sum.avg != null && company !== null ? (coach.sum.avg >= company ? 'success' : 'warning') : 'neutral'}
            lines={coach && coach.sum.visits > 0 ? lines(company !== null && `Company ${company.toFixed(2)}`, `${coach.sum.visits} coaching visits`, coach.skills[0] && `Weakest: ${coach.skills[0].name}`) : ['No coaching in this period']} />
          <YtdTile sec="visits" icon={Palmtree} label="Total vacation" value={att ? days(att.total) : '—'} loading={ytdLoading || ytdDaysQ.loading || !att} error={ytdDaysQ.error}
            onDetails={att && att.leave.length > 0 ? () => setSheet({ title: 'Vacation days', text: `${period}. A full day counts 1, one shift counts 0.5.`, rows: att.leave.map((l) => ({ a: `${Number(l.day.slice(8))} ${monthLong(l.day)}, ${l.type}`, b: l.shifts })) }) : undefined}
            lines={att ? att.types.slice(0, 3).map((t) => `${t.type}: ${days(t.days)}`) : []} />
          <YtdTile icon={Moon} label="Total PM missing" value={att ? days(att.pm.length) : '—'} tone={att && att.pm.length > 0 ? 'danger' : 'success'} loading={ytdLoading || ytdDaysQ.loading || !att} error={ytdDaysQ.error}
            onDetails={att && att.pm.length > 0 ? () => setSheet(missSheet('PM', att.pm)) : undefined} lines={att ? [att.pm.length === 0 ? 'No missing PM shift' : `Last: ${dayText(att.pm[att.pm.length - 1])}`] : []} />
          <YtdTile icon={Sun} label="Total AM missing" value={att ? days(att.am.length) : '—'} tone={att && att.am.length > 0 ? 'danger' : 'success'} loading={ytdLoading || ytdDaysQ.loading || !att} error={ytdDaysQ.error}
            onDetails={att && att.am.length > 0 ? () => setSheet(missSheet('AM', att.am)) : undefined} lines={att ? [att.am.length === 0 ? 'No missing AM shift' : `Last: ${dayText(att.am[att.am.length - 1])}`] : []} />
        </div>
      </section>

      {/* ---------- month ---------- */}
      <div className="grid gap-4 xl:grid-cols-3">
        <InfoCard icon={Activity} title={`Total KPI, ${monthLong(month)}`} sub="PCF 50%, Coverage 35%, Ach CR 15%" onDetails={() => setSheet(kpiSheet())} className="xl:col-span-2">
          <Body state={kpiQ} empty={() => (series.length === 0 ? `No KPI rows in ${year}.` : null)}>
            {() => (
              <>
                <div className="flex flex-wrap items-center gap-6">
                  <Ring value={cur?.total_kpi ?? null} text={fmtPct(cur?.total_kpi ?? null)} caption="Total KPI" />
                  <div className="min-w-[240px] flex-1 space-y-3">
                    {([['PCF', cur?.pcf ?? null], ['Coverage', cur?.coverage ?? null], ['Ach CR', cur?.ach_cr ?? null]] as [string, number | null][]).map(([n, v]) => <MarkBar key={n} label={n} text={fmtPct(v)} value={v ?? 0} title={`${n}: ${fmtPct(v)}`} />)}
                  </div>
                  <div className="flex gap-6 text-13 sm:flex-col sm:gap-3">
                    <div><div className="text-muted-foreground">In the company</div><div className="tnum text-base font-bold">{ranks?.month ? `${ranks.month.rank} of ${ranks.month.of}` : '—'}</div></div>
                    <div><div className="text-muted-foreground">In the team</div><div className="tnum text-base font-bold">{ranks?.team ? `${ranks.team.rank} of ${ranks.team.of}` : '—'}</div></div>
                  </div>
                </div>
                <Lines label={`Total KPI by month, ${year}`} height={190} fmt={pct0} series={[{ key: 'v', name: 'Total KPI', color: 'var(--chart-1)' }]} data={months.map((m) => { const v = series.find((x) => x.month === m)?.total_kpi ?? null; return { m: monthShort(m), v: v === null ? null : Math.round(v * 1000) / 10 } })} />
              </>
            )}
          </Body>
        </InfoCard>

        <InfoCard icon={AlertTriangle} title="Needs attention" sub="What to look at first">
          {alertsLoading ? <div aria-busy="true" className="space-y-3"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : alerts.length === 0 ? (
            <p className="flex items-center gap-2 text-13"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> Nothing under target in the loaded data.</p>
          ) : (
            <ul className="space-y-2.5">
              {alerts.map((a) => (
                <li key={a.kind} className={cn('flex items-start gap-3 rounded-xl p-3', a.tone === 'danger' ? 'bg-danger-soft' : 'bg-warning-soft')}>
                  <AlertTriangle aria-hidden className={cn('mt-0.5 h-4 w-4 shrink-0', toneText[a.tone])} />
                  <div className="min-w-0"><div className="text-13 font-semibold">{a.title}</div><div className="text-xs text-muted-foreground">{a.text}</div></div>
                </li>
              ))}
            </ul>
          )}
        </InfoCard>
      </div>

      {/* ---------- sales ---------- */}
      <div className="grid gap-4 xl:grid-cols-3">
        <InfoCard sec="sales" icon={TrendingUp} title="Sales and target" sub={`Value per month, ${period}`} onDetails={salesRows.length > 0 ? () => setSheet(salesSheet()) : undefined} className="xl:col-span-2">
          <Body state={salesQ} empty={() => (end !== null && salesRows.length === 0 ? 'No sales for this rep in the period.' : null)}>
            {() => (
              <>
                <Lines label="Sales and target per month" height={250} fmt={compact} series={[{ key: 'sales', name: 'Sales', color: 'hsl(var(--sec-sales))' }, { key: 'target', name: 'Target', color: 'hsl(var(--muted-foreground))', dash: true }]} data={salesRows.map((m) => ({ m: monthShort(m.month), sales: Math.round(m.sales), target: Math.round(m.target) }))} />
                <div className="flex flex-wrap gap-1.5" aria-label="Achievement per month">
                  {salesRows.map((m) => <Badge key={m.month} tone={kpiTone(m.ach, 1)} className="tnum">{monthShort(m.month)} {fmtPct(m.ach, 0)}</Badge>)}
                </div>
              </>
            )}
          </Body>
        </InfoCard>
        <InfoCard sec="sales" icon={Package} title="Products" sub={period} onDetails={products.length > 0 ? () => setSheet(productSheet()) : undefined}>
          <Body state={salesQ} empty={() => (end !== null && products.length === 0 ? 'No sales for this rep in the period.' : null)}>
            {() => (
              <>
                {topShare !== null && <Big value={fmtPct(topShare, 0)} unit={`of sales from ${products[0].product}`} />}
                <Rows items={[{ k: 'Achievement, all products', v: fmtPct(sAch), tone: kpiTone(sAch, 1) }, ...(products.length > 1 && rest.t > 0 ? [{ k: `Without ${products[0].product}`, v: fmtPct(rest.s / rest.t), tone: kpiTone(rest.s / rest.t, 1) }] : [])]} />
                {products.some((p) => p.gap > 0) && (
                  <div><div className="mb-2 text-13 font-semibold">Largest gaps to target</div>
                    <Rows items={[...products].filter((p) => p.gap > 0).sort((a, b) => b.gap - a.gap).slice(0, 4).map((p) => ({ k: p.product, v: `${fmtPct(p.ach, 0)}, short ${fmtNum(p.gap)}`, tone: kpiTone(p.ach, 1) as Tone }))} />
                  </div>
                )}
              </>
            )}
          </Body>
        </InfoCard>
      </div>

      {/* ---------- detail cards ---------- */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <InfoCard sec="visits" icon={Activity} title="Visits and call rate" sub={`${monthLong(month)}, marker = target`} onDetails={() => setSheet(callSheet())}>
          <Body state={kpiQ} empty={() => (cur ? null : 'No KPI rows for this month.')}>
            {() => cur && (
              <>
                {([['PM', cur.call_rate_pm, cur.target_pm], ['AM', cur.call_rate_am, cur.target_am]] as [string, number | null, number | null][]).map(([n, v, t]) => <MarkBar key={n} label={n} text={`${fmtRate(v)}${t ? ` of ${t}` : ''}`} value={t ? (v ?? 0) / (t * 1.25) : 0} mark={t ? 0.8 : null} title={`Call rate ${n}: ${fmtRate(v)}${t ? `, target ${t}` : ''}`} />)}
                <Rows items={[{ k: 'Pharmacy call rate', v: fmtRate(cur.call_rate_pharmacy) }, { k: 'PM / AM / pharmacy visits', v: `${fmtInt(cur.total_visits)} / ${fmtInt(cur.visits_am)} / ${fmtInt(cur.pharmacy_visits)}` }, { k: 'Planned / direct (PM)', v: `${fmtInt(cur.planned_visits)} / ${fmtInt(cur.direct_visits)}` }, { k: 'Working days AM / PM', v: `${fmtInt(cur.days_am)} / ${fmtInt(cur.days_pm)}` }]} />
              </>
            )}
          </Body>
        </InfoCard>

        <InfoCard sec="visits" icon={ListChecks} title="List and coverage" sub={`PM list of ${monthLong(month)}`}>
          <Body state={kpiQ} empty={() => (cur?.list_doctors ? null : 'No PM list for this month.')}>
            {() => cur && (
              <>
                <Big value={fmtPct(cur.coverage)} unit={`${fmtInt(cur.covered_doctors)} of ${fmtInt(cur.list_doctors)} doctors visited`} tone={kpiTone(cur.coverage, 1)} />
                <MarkBar label="Coverage" text={fmtPct(cur.coverage, 0)} value={cur.coverage ?? 0} title={`Coverage ${fmtPct(cur.coverage)}`} />
                <MarkBar label="PCF" text={fmtPct(cur.pcf, 0)} value={cur.pcf ?? 0} title={`PCF ${fmtPct(cur.pcf)}`} />
                <Rows items={[{ k: 'Valid / target visits', v: `${fmtInt(cur.valid_visits)} / ${fmtInt(cur.target_visits)}` }, { k: 'Visits left to 100% PCF', v: fmtInt(Math.max(0, (cur.target_visits ?? 0) - (cur.valid_visits ?? 0))) }]} />
              </>
            )}
          </Body>
        </InfoCard>

        <InfoCard icon={CalendarDays} title="Days and attendance" sub={`${periodLabel(range.from, range.to)}, AM over PM`}>
          <Body state={daysQ} empty={(d) => (d.length === 0 ? 'No working slots in this period.' : null)}>{(d) => <DayGrid slots={d} from={range.from} lastUpload={uploadQ.data} />}</Body>
        </InfoCard>

        <InfoCard sec="coaching" icon={GraduationCap} title="Coaching Skills" sub={`Average score per month, ${period}`} onDetails={onCoaching} detailsText="Analysis" className="md:col-span-2 xl:col-span-2">
          <Body state={coachQ} empty={() => (coach && coach.sum.visits === 0 ? 'No coaching visits in the period.' : null)}>
            {() => coach && (
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_240px]">
                <Lines label="Coaching score of the rep and of the company per month" height={210} fmt={(v) => String(Math.round(v * 100) / 100)} domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} series={[{ key: 'rep', name: 'This rep', color: 'hsl(var(--sec-coaching))' }, { key: 'co', name: 'Company', color: 'hsl(var(--muted-foreground))', dash: true }]} data={coach.months.map((m, i) => ({ m: monthShort(m), rep: coach.monthly[i], co: companyByMonth.get(m) ?? null }))} />
                <div className="space-y-4">
                  <div><div className="mb-2 text-13 font-semibold">Weakest skills</div><Rows items={coach.skills.slice(0, 3).map((s) => ({ k: s.name, v: s.score.toFixed(2), tone: s.status === 'priority' ? 'danger' as const : 'neutral' as const }))} /></div>
                  <div><div className="mb-2 text-13 font-semibold">Strongest skills</div><Rows items={[...coach.skills].sort((a, b) => b.score - a.score).slice(0, 3).map((s) => ({ k: s.name, v: s.score.toFixed(2), tone: s.status === 'strength' ? 'success' as const : 'neutral' as const }))} /></div>
                </div>
              </div>
            )}
          </Body>
        </InfoCard>

        <InfoCard icon={CalendarX2} title="Missing AM by weekday" sub={period} onDetails={att && att.am.length > 0 ? () => setSheet(missSheet('AM', att.am)) : undefined}>
          {ytdDaysQ.error ? <ErrorState message={ytdDaysQ.error} onRetry={ytdDaysQ.reload} className="py-4" /> : !att ? <Skeleton className="h-32" /> : att.am.length === 0 ? <p className="py-6 text-center text-13 text-muted-foreground">No missing AM shift.</p> : (
            <div className="space-y-2.5">
              {wd.map((w) => (
                <div key={w.day} className="grid grid-cols-[36px_1fr_28px] items-center gap-2 text-13"><span className="text-muted-foreground">{w.day}</span><div className="h-2 rounded-full bg-muted"><div className={cn('h-full rounded-full', w.n === wdMax ? 'bg-danger' : 'bg-muted-foreground/50')} style={{ width: `${(w.n / wdMax) * 100}%` }} /></div><b className="tnum text-right">{w.n}</b></div>
              ))}
            </div>
          )}
        </InfoCard>

        <InfoCard icon={Clock} title="Last working days" sub="First to last visit, every shift" onDetails={recent.length > 5 ? () => setSheet({ title: 'Visits per day', text: periodLabel(range.from, range.to), rows: recent.map((d) => ({ a: dayText(d.day), b: `${d.visits} visit${d.visits === 1 ? '' : 's'}${d.first ? `, ${d.first} to ${d.last}` : ''}` })) }) : undefined}>
          <Body state={visitsQ} empty={(d) => (d.length === 0 ? 'No visits in this period.' : null)}>
            {(d) => { const far = farVisits(d); return (
              <>
                <Rows items={recent.slice(0, 5).map((x) => ({ k: dayText(x.day), v: `${x.visits} visit${x.visits === 1 ? '' : 's'}${x.first ? `, ${x.first} to ${x.last}` : ''}` }))} />
                {far.withGps > 0 && <div className="border-t pt-3"><Rows items={[{ k: `Visits over ${FAR_METERS} m from the account`, v: `${far.far} of ${far.withGps}`, tone: far.far > 0 ? 'warning' : 'success' }]} /></div>}
              </>
            ) }}
          </Body>
        </InfoCard>

        <InfoCard sec="coaching" icon={Handshake} title="Manager support" sub={`Joint days, ${monthLong(month)}`}>
          <Body state={jointQ} empty={(d) => (d.length === 0 ? 'No joint days this month.' : null)}>
            {(d) => <Rows items={d.flatMap((r) => [{ k: r.manager ?? '—', v: `${r.joint_days ?? 0} day${r.joint_days === 1 ? '' : 's'}, ${r.joint_total} of ${r.rep_total} visits` }])} />}
          </Body>
        </InfoCard>

        <InfoCard sec="visits" icon={PieChart} title="Speciality mix" sub="Share of the list, marker = line strategy">
          <Body state={mixQ} empty={(d) => (d.length === 0 ? 'No speciality mix for this month.' : null)}>
            {(d) => {
              const rows = d.map((r) => ({ n: String(r.speciality ?? '—'), a: Number(r.share_pct ?? 0), b: r.strategy_pct == null ? null : Number(r.strategy_pct), docs: Number(r.doctors ?? 0) })).filter((r) => r.a > 0 || (r.b ?? 0) > 0).sort((a, b) => b.a - a.a).slice(0, 7)
              const max = Math.max(1, ...rows.map((r) => Math.max(r.a, r.b ?? 0))) * 1.1
              return <div className="space-y-3">{rows.map((r) => <MarkBar key={r.n} label={r.n} text={`${r.a.toFixed(0)}%${r.b !== null ? ` / ${r.b.toFixed(0)}%` : ''}`} value={r.a / max} mark={r.b === null ? null : r.b / max} title={`${r.n}: ${r.docs} doctors, ${r.a.toFixed(1)}% of the list${r.b !== null ? `, strategy ${r.b.toFixed(1)}%` : ''}`} />)}</div>
            }}
          </Body>
        </InfoCard>
      </div>
      <DetailSheet data={sheet} onClose={() => setSheet(null)} />
    </div>
  )
}
