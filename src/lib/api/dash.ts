import { rpc } from './core'
import type { CompanyData } from '../../features/dashboard/companyMath'

/** Every building block of one year for the company Dashboard in ONE call (129_company_dashboard.sql, admin only). `year` null = the latest year with sales. */
export async function fetchCompanyYear(year: number | null, signal?: AbortSignal): Promise<CompanyData> {
  const d = await rpc<CompanyData | null>('dash_company', { p_year: year }, signal)
  if (!d) throw new Error('Only an admin can open the company dashboard.')
  return d
}
