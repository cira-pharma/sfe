import { fetchAll } from './core'

export interface VisitMonth {
  month: string
  rows: number
  unique_visits: number
  reps: number
  days: number
  first_day: string
  last_day: string
  unmatched: number
  not_in_list: number
  unlinked: number
}

export interface ProcessResult {
  rows: number
  unique_visits: number
  matched: number
  not_in_list: number
  unmatched: number
  /** Visits without a resolvable doctor link (may be absent in older results). */
  unlinked?: number
  no_territory: number
  rep_rows: number
  manager_rows: number
  /** Rows removed because they are dated after their owner's resign date. */
  resigned_removed?: number
}

export const fetchVisitMonths = () =>
  fetchAll<VisitMonth>('v_visits_months', 'month,rows,unique_visits,reps,days,first_day,last_day,unmatched,not_in_list,unlinked', ['month'])

/** One month of v_visits_months (null = no visits): a report needs only its own month, not the whole history. */
export const fetchVisitMonth = async (month: string): Promise<VisitMonth | null> =>
  (await fetchAll<VisitMonth>('v_visits_months', 'month,rows,unique_visits,reps,days,first_day,last_day,unmatched,not_in_list,unlinked', ['month'], (q) => q.eq('month', month)))[0] ?? null
