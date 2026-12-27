/** Manager positions: one per district of a line. The position keeps its boxes when the manager leaves (no DOM, unit-tested). */

export interface DistrictManagerRow { line_id: number; district: string; manager_id: number | null; pos_id?: number }
export interface BoxDistrictRow { box_id: number; district: string }

interface PositionInput {
  lines: { id: number; name: string }[]
  boxes: { id: number; line_id: number; name: string }[]
  managers: { id: number; name: string }[]
  boxDistrict: BoxDistrictRow[]
  districtManager: DistrictManagerRow[]
  managerBox: { box_id: number; valid_to: string | null }[]
}

export interface ManagerPosition {
  key: string
  lineId: number
  district: string
  /** "Delta East CIRA 2" */
  name: string
  /** The manager's name, or "Vacant Delta East CIRA 2". */
  title: string
  managerId: number | null
  managerName: string | null
  boxes: { id: number; name: string }[]
  /** Vacant positions: the last day any of the boxes had a manager (null = never, or a box is still covered by somebody else). */
  lastCovered: string | null
}

const natural = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' })
/** A vacant position has a negative manager id in the reports (v_org_month, supabase/138). Its name starts with "Vacant". */
export const isVacantName = (name: string | null | undefined): boolean => /^vacant\b/i.test(name ?? '')

/** Negative manager id -> "Vacant Delta East CIRA 2"; null for a person's id. */
export function vacantPositionName(id: number, d: Pick<PositionInput, 'lines' | 'districtManager'>): string | null {
  const p = id < 0 ? d.districtManager.find((x) => x.pos_id === -id) : undefined
  return p ? `Vacant ${p.district} ${d.lines.find((l) => l.id === p.line_id)?.name ?? ''}`.trim() : null
}

export const positionKey = (lineId: number, district: string) => `${lineId}|${district}`

/** Vacant positions first, then by line and district. Districts without boxes are left out. */
export function buildPositions(d: PositionInput): ManagerPosition[] {
  const districtOf = new Map(d.boxDistrict.map((x) => [x.box_id, x.district]))
  const lineName = new Map(d.lines.map((l) => [l.id, l.name]))
  const managerName = new Map(d.managers.map((m) => [m.id, m.name]))
  const holder = new Map(d.districtManager.map((x) => [positionKey(x.line_id, x.district), x.manager_id]))

  const groups = new Map<string, ManagerPosition>()
  for (const b of d.boxes) {
    const district = districtOf.get(b.id)
    if (!district) continue
    const key = positionKey(b.line_id, district)
    let p = groups.get(key)
    if (!p) {
      const name = `${district} ${lineName.get(b.line_id) ?? ''}`.trim()
      const id = holder.get(key) ?? null
      const who = id === null ? null : managerName.get(id) ?? null
      p = { key, lineId: b.line_id, district, name, title: who ?? `Vacant ${name}`, managerId: who === null ? null : id, managerName: who, boxes: [], lastCovered: null }
      groups.set(key, p)
    }
    p.boxes.push({ id: b.id, name: b.name })
  }

  for (const p of groups.values()) {
    p.boxes.sort((a, b) => natural(a.name, b.name))
    if (p.managerId !== null) continue
    const ids = new Set(p.boxes.map((b) => b.id))
    const spans = d.managerBox.filter((mb) => ids.has(mb.box_id))
    if (spans.length && spans.every((s) => s.valid_to !== null)) p.lastCovered = spans.map((s) => s.valid_to as string).sort().at(-1) ?? null
  }
  return [...groups.values()].sort((a, b) =>
    Number(a.managerId !== null) - Number(b.managerId !== null) || natural(lineName.get(a.lineId) ?? '', lineName.get(b.lineId) ?? '') || natural(a.district, b.district))
}

/** The day after `iso` (yyyy-mm-dd). */
export function nextDay(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10)
}
