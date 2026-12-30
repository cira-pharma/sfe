/**
 * A rep's own pull (SQL 139): picks what belongs to one person out of the CRM reports. Runs inside the crm-pull Edge Function, so only
 * explicit .ts imports and no DOM. Pure functions, unit-tested.
 */
import { parseRawLeavesFile, type RawLeaveRow } from '../absence/rawLeavesParse.ts'
import { parseGpsFile, type GpsRow } from './gpsParse.ts'
import { cleanText, parseRawVisitsFile, type RawVisitRow } from './rawVisitsParse.ts'

/** The same rule as norm_name() in the database. */
export const normPerson = (s: string): string => s.toLowerCase().replace(/^\s*-\s*/, '').replace(/\(\s*\)\s*$/, '').replace(/[\s.\-_]+/g, ' ').trim()

const captionOf = (html: string) => cleanText(/<caption[^>]*>([\s\S]*?)(?:<\/caption>|$)/i.exec(html)?.[1] ?? html.slice(0, 5000))

/** The CRM employee id of the person; an error when the name is missing or there twice. */
export function employeeId(list: { id: number; name: string }[], name: string): number {
  const ids = [...new Set(list.filter((e) => normPerson(e.name) === normPerson(name)).map((e) => e.id))]
  if (ids.length === 0) throw new Error('Your name is not in the CRM employee list. Contact SFE Team.')
  if (ids.length > 1) throw new Error('Your name is in the CRM employee list twice. Contact SFE Team.')
  return ids[0]
}

/** Clinic, hospital and pharmacy visits owned by the person. Throws when the answer is not a visits report or is all about somebody else. */
export function ownVisits(html: string, name: string): RawVisitRow[] {
  if (!/Actual\s+Visits\s+Report/i.test(captionOf(html))) throw new Error('The CRM did not answer with the visits report.')
  const rows = [...parseRawVisitsFile('visits', html, 'Visits').rows, ...parseRawVisitsFile('visits', html, 'Pharmacies Visits').rows]
  const own = rows.filter((r) => normPerson(r.owner) === normPerson(name))
  if (rows.length > 0 && own.length === 0) throw new Error('The CRM answered with the visits of another person.')
  return own
}

/** GPS of the given visits only; empty when the report can't be read (the visits load without it). */
export function ownGps(html: string, visits: RawVisitRow[]): GpsRow[] {
  const ids = new Set(visits.map((v) => String(v.crm_id)))
  return parseGpsFile('gps', html).rows.filter((g) => ids.has(g.crm_id))
}

/** The person's leaves. Throws when the answer is not the vacations report, so that the leaves already loaded stay. */
export function ownLeaves(html: string, name: string): RawLeaveRow[] {
  const f = parseRawLeavesFile('leaves', html)
  if (f.fatal) throw new Error('The CRM did not answer with the vacations report.')
  const own = f.rows.filter((r) => normPerson(r.employee) === normPerson(name))
  if (f.rows.length > 0 && own.length === 0) throw new Error('The CRM answered with the leaves of another person.')
  return own
}
