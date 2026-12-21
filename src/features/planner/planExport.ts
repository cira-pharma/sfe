import { patchSheetXml } from '../daily/dailyExport'
import { dowName, type PlannerDoctor, type PlanRow, type PlanSummary } from './engine'

const GREEN = '1B5E42'
const STRIP = 'C5E0B3'
const thin = { style: 'thin', color: { rgb: 'BFBFBF' } }
const fill = (rgb: string) => ({ patternType: 'solid', fgColor: { rgb } })
const font = (sz: number, o: { bold?: boolean; rgb?: string } = {}) => ({ name: 'Arial', sz, bold: o.bold ?? false, color: { rgb: o.rgb ?? '000000' } })
const NS = 'xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const RELS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const HEADERS = ['Date', 'Day', 'Start time', 'Brick(s)', '#', 'Doctor', 'Account', 'Brick', 'Visit', 'Note']
const WIDTHS = [13, 8, 11, 24, 5, 34, 34, 18, 8, 60]
const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const isoDow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() || 7

export interface PlanBook { rep: string; month: string; rows: PlanRow[]; doctors: Map<number, PlannerDoctor>; summary: PlanSummary; status: string }

/** The plan as a CIRA workbook: banner with the logo, one table of all days (start time of the day only), and a Summary sheet. */
export async function downloadPlanWorkbook(book: PlanBook, logoUrl: string): Promise<void> {
  const [mod, fflate] = await Promise.all([import('xlsx-js-style'), import('fflate')])
  const XLSX = mod.default ?? (mod as unknown as typeof mod.default)
  const { unzipSync, zipSync, strToU8, strFromU8 } = fflate
  const logo = await fetch(logoUrl).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
  const s = book.summary
  const k = s.kpi

  const ws: Record<string, unknown> = {}
  const put = (r: number, c: number, v: string | number, st?: object) => { ws[XLSX.utils.encode_cell({ r, c })] = { t: typeof v === 'number' ? 'n' : 's', v, ...(st ? { s: st } : {}) } }
  const last = HEADERS.length - 1
  for (let r = 0; r < 3; r++) for (let c = 0; c <= last; c++) put(r, c, '', { fill: fill(GREEN) })
  put(0, 2, `Monthly Visit Plan - ${book.rep}`, { fill: fill(GREEN), font: font(18, { bold: true, rgb: 'FFFFFF' }), alignment: { vertical: 'center' } })
  put(1, 2, `${book.month.slice(0, 7)}  |  PM  |  target ${s.target} a day (max ${s.dayCap})  |  ${book.status.toUpperCase()}`, { fill: fill(GREEN), font: font(11, { rgb: 'FFFFFF' }), alignment: { vertical: 'center' } })
  for (let c = 0; c <= last; c++) put(3, c, '', { fill: fill(STRIP) })
  put(3, 0, `Coverage by ${s.midDay ?? '-'}: ${pct(k.covMid)}   |   Coverage end: ${pct(k.covEnd)}   |   PCF ${pct(k.pcf)}   |   Ach CR ${pct(k.achCr)}   |   Expected KPI ${pct(k.kpi)}   |   ${k.planned} visits planned`, { fill: fill(STRIP), font: font(11, { bold: true }) })
  HEADERS.forEach((h, c) => put(5, c, h, { fill: fill(GREEN), font: font(11, { bold: true, rgb: 'FFFFFF' }), alignment: { horizontal: 'center', vertical: 'center' } }))

  const dayInfo = new Map(s.days.map((d) => [d.day, d]))
  const days = [...new Set(book.rows.map((r) => r.day))].sort()
  let r = 6
  days.forEach((day, di) => {
    const list = book.rows.filter((x) => x.day === day).sort((a, b) => a.seq - b.seq)
    const info = dayInfo.get(day)
    const tint = di % 2 === 1 ? fill('F2F7F4') : undefined
    list.forEach((row, i) => {
      const d = book.doctors.get(row.doctor_id)
      const base = (extra: object = {}) => ({ font: font(10), ...(tint ? { fill: tint } : {}), border: { top: i === 0 ? { style: 'medium', color: { rgb: '000000' } } : thin, bottom: thin, left: thin, right: thin }, alignment: { vertical: 'center' }, ...extra })
      put(r, 0, i === 0 ? day : '', base({ font: font(10, { bold: true }) }))
      put(r, 1, i === 0 ? dowName(isoDow(day)) : '', base())
      put(r, 2, i === 0 ? row.planned_time ?? '' : '', base({ alignment: { horizontal: 'center' }, font: font(10, { bold: true }) }))
      put(r, 3, i === 0 ? `${(info?.bricks ?? []).join(' + ')}  (${list.length})` : '', base())
      put(r, 4, row.seq, base({ alignment: { horizontal: 'center' } }))
      put(r, 5, d?.name ?? `Doctor #${row.doctor_id}`, base())
      put(r, 6, d?.account ?? '', base())
      put(r, 7, d?.brick ?? '', base())
      put(r, 8, `${row.visit_no}/${d?.freq ?? '?'}`, base({ alignment: { horizontal: 'center' } }))
      put(r, 9, row.note ?? '', base(row.note ? { fill: fill('FFF2CC') } : {}))
      r++
    })
  })
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r - 1, 5), c: last } })
  ws['!cols'] = WIDTHS.map((wch) => ({ wch }))
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 5, c: 0 }, e: { r: Math.max(r - 1, 5), c: last } }) }
  ws['!rows'] = [{ hpt: 22 }, { hpt: 22 }, { hpt: 22 }]
  ws['!merges'] = [{ s: { r: 0, c: 2 }, e: { r: 0, c: last } }, { s: { r: 1, c: 2 }, e: { r: 1, c: last } }, { s: { r: 3, c: 0 }, e: { r: 3, c: last } }]

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws as never, 'Plan')
  const rows: (string | number)[][] = [
    ['Targets', s.targetsMet ? 'MET: Coverage by mid-month, Coverage end and PCF all 90%+' : 'NOT all met (see below)'],
    [`Coverage by ${s.midDay ?? '-'} (first ${s.wave1Days} open days)`, pct(k.covMid)], ['Coverage end of month', pct(k.covEnd)], ['PCF', pct(k.pcf)],
    ['Ach Call Rate (not capped)', `${pct(k.achCr)} = ${k.planned + k.done} / (${s.target} x ${s.openDays} days)`], ['Expected Total KPI (PCF 50% + Coverage 35% + Ach CR 15%)', pct(k.kpi)],
    ['', ''], ['List doctors / visits (freq)', `${k.listDoctors} / ${k.freqSum}`], ['Visits done before this plan', k.done], ['Visits planned', k.planned],
    ['Open PM days', s.openDays], ['Closed days', s.closedDays.map((d) => `${d.day} (${d.reason})`).join(', ') || '-'],
    ['Day limit', `${s.dayCap} visits (120% of target ${s.target}, max 12, 13 only if done before)`], ['Month limit (120% x target x open days)', s.totalCap],
    ['Needed a day for PCF 90%', Number(s.neededPerDay.toFixed(1))], ['Doctors without visit history', s.noHistory], ['Doctors with history from another rep', s.otherHistory],
    ['', ''], ['Warnings', ''], ...s.warnings.map((w) => ['', w]),
    ['', ''], ['Not placed', `${s.unplaced.length} visits`], ...s.unplaced.map((u) => [`${u.name} (${u.brick ?? '-'}) visit ${u.visit_no}`, u.reason]),
  ]
  const sh = XLSX.utils.aoa_to_sheet(rows)
  sh['!cols'] = [{ wch: 46 }, { wch: 100 }]
  XLSX.utils.book_append_sheet(wb, sh, 'Summary')

  const raw = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
  const files = unzipSync(new Uint8Array(raw))
  let types = strFromU8(files['[Content_Types].xml'])
  files['xl/worksheets/sheet1.xml'] = strToU8(patchSheetXml(strFromU8(files['xl/worksheets/sheet1.xml']), logo !== null))
  if (logo) {
    files['xl/media/cira-logo.png'] = new Uint8Array(logo)
    if (!/Extension="png"/.test(types)) types = types.replace('<Override', '<Default Extension="png" ContentType="image/png"/><Override')
    const px = 9525
    const pic = `<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>${6 * px}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${3 * px}</xdr:rowOff></xdr:from><xdr:ext cx="${60 * px}" cy="${60 * px}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="CIRA logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${60 * px}" cy="${60 * px}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`
    files['xl/drawings/drawing1.xml'] = strToU8(`${HEAD}<xdr:wsDr ${NS}>${pic}</xdr:wsDr>`)
    files['xl/drawings/_rels/drawing1.xml.rels'] = strToU8(`${HEAD}<Relationships ${RELS}><Relationship Id="rId1" Type="${REL}/image" Target="../media/cira-logo.png"/></Relationships>`)
    files['xl/worksheets/_rels/sheet1.xml.rels'] = strToU8(`${HEAD}<Relationships ${RELS}><Relationship Id="rId1" Type="${REL}/drawing" Target="../drawings/drawing1.xml"/></Relationships>`)
    types = types.replace('</Types>', '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>')
    files['[Content_Types].xml'] = strToU8(types)
  }
  const blob = new Blob([zipSync(files) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `Monthly_Plan_${book.rep.replace(/\s+/g, '_')}_${book.month.slice(0, 7)}.xlsx`
  a.click()
  URL.revokeObjectURL(a.href)
}
