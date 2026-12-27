import { Suspense, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { sectionById, pickTab, visibleTabs, type ReportSection } from '../features/reports/sections'
import { SectionHeader } from '../components/app/SectionHeader'
import { ErrorBoundary } from '../components/app/ErrorBoundary'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/overlay'
import { useDateRange } from '../context/DateRangeContext'
import { PeriodBanner } from '../components/app/PeriodBanner'
import { periodLabel } from '../lib/dateRange'
import { fetchLineNames } from '../lib/api/reports'
import { useAsync } from '../features/dashboard/useAsync'
import { PageSkeleton } from '../components/app/PageSkeleton'
import { lazyPage } from '../lib/lazyPage'
import { useAuth } from '../context/AuthContext'
import type { ReportFilters } from '../features/reports/reportMath'

// Each report tab is its own file, downloaded when it is first opened.
const SpecialityRoiTab = lazyPage(() => import('../features/roi/SpecialityRoiTab').then((m) => ({ default: m.SpecialityRoiTab })))
const VisitsStatisticsTab = lazyPage(() => import('../features/reports/VisitsStatisticsTab').then((m) => ({ default: m.VisitsStatisticsTab })))
const CallRateTab = lazyPage(() => import('../features/reports/CallRateTab').then((m) => ({ default: m.CallRateTab })))
const EmployeePerformanceTab = lazyPage(() => import('../features/reports/EmployeePerformanceTab').then((m) => ({ default: m.EmployeePerformanceTab })))
const LeavesTab = lazyPage(() => import('../features/reports/AbsenceTab').then((m) => ({ default: m.LeavesTab })))
const MissingTab = lazyPage(() => import('../features/reports/AbsenceTab').then((m) => ({ default: m.MissingTab })))
const ManagersTab = lazyPage(() => import('../features/reports/ManagersTab').then((m) => ({ default: m.ManagersTab })))
const KpiRepTab = lazyPage(() => import('../features/reports/KpiRepTab').then((m) => ({ default: m.KpiRepTab })))
const CapacityTab = lazyPage(() => import('../features/reports/CapacityTab').then((m) => ({ default: m.CapacityTab })))
const SpecialityMixTab = lazyPage(() => import('../features/reports/SpecialityMixTab').then((m) => ({ default: m.SpecialityMixTab })))
const JointDaysTab = lazyPage(() => import('../features/reports/JointDaysTab').then((m) => ({ default: m.JointDaysTab })))
const ManagerCoverageTab = lazyPage(() => import('../features/reports/ManagerCoverageTab').then((m) => ({ default: m.ManagerCoverageTab })))
const CoachingTab = lazyPage(() => import('../features/reports/CoachingTab').then((m) => ({ default: m.CoachingTab })))
const CoachingFtTab = lazyPage(() => import('../features/reports/CoachingFtTab').then((m) => ({ default: m.CoachingFtTab })))
const SalesTab = lazyPage(() => import('../features/reports/SalesTab').then((m) => ({ default: m.SalesTab })))
const SalesByEmployeeTab = lazyPage(() => import('../features/reports/SalesByEmployeeTab').then((m) => ({ default: m.SalesByEmployeeTab })))
const SuspiciousTab = lazyPage(() => import('../features/reports/SuspiciousTab').then((m) => ({ default: m.SuspiciousTab })))

export default function Reports({ section }: { section: ReportSection }) {
  const { month, from, to, isFullMonth } = useDateRange()
  const { role } = useAuth()
  const [params] = useSearchParams()
  const def = sectionById(section)
  const [tab, setTab] = useState(() => pickTab(section, params.get('tab'), role === 'admin'))
  const [filters, setFilters] = useState<ReportFilters>({ lineId: null, manager: '', search: '' })
  const lines = useAsync('lines:names', fetchLineNames)
  const shared = { month, lines: lines.data ?? [], filters, onFilters: setFilters }

  return (
    <div className={`sec-${section}`}>
      <div className="print:hidden">
        <SectionHeader section={section} title={def.title} subtitle={def.subtitle} period={isFullMonth ? month.slice(0, 7) : periodLabel(from, to)} />
      </div>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4 print:hidden">
          {visibleTabs(section, role === 'admin').map((t) => <TabsTrigger key={t.value} value={t.value}>{t.label}</TabsTrigger>)}
        </TabsList>
        <Suspense fallback={<PageSkeleton />}>
        <TabsContent value="employee-performance"><ErrorBoundary label="employee-performance report" resetKey={tab}><PeriodBanner className="mb-3" /><EmployeePerformanceTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="call-rate"><ErrorBoundary label="call-rate report" resetKey={tab}><PeriodBanner monthly className="mb-3" /><CallRateTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="visits-statistics"><ErrorBoundary label="visits-statistics report" resetKey={tab}><PeriodBanner className="mb-3" /><VisitsStatisticsTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="kpi-rep"><ErrorBoundary label="kpi-rep report" resetKey={tab}><KpiRepTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="leaves"><ErrorBoundary label="leaves report" resetKey={tab}><LeavesTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="missing"><ErrorBoundary label="missing report" resetKey={tab}><MissingTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="managers"><ErrorBoundary label="managers report" resetKey={tab}><PeriodBanner className="mb-3" /><ManagersTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="capacity"><ErrorBoundary label="capacity report" resetKey={tab}><PeriodBanner monthly className="mb-3" /><CapacityTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="speciality-mix"><ErrorBoundary label="speciality-mix report" resetKey={tab}><PeriodBanner monthly className="mb-3" /><SpecialityMixTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="joint-days"><ErrorBoundary label="joint-days report" resetKey={tab}><JointDaysTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="manager-coverage"><ErrorBoundary label="manager-coverage report" resetKey={tab}><PeriodBanner monthly own className="mb-3" /><ManagerCoverageTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="coaching"><ErrorBoundary label="coaching report" resetKey={tab}><PeriodBanner monthly own className="mb-3" /><CoachingTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="coaching-ft"><ErrorBoundary label="coaching-ft report" resetKey={tab}><CoachingFtTab {...shared} /></ErrorBoundary></TabsContent>
        <TabsContent value="sales"><ErrorBoundary label="sales report" resetKey={tab}><SalesTab {...shared} /></ErrorBoundary></TabsContent>
        {role === 'admin' && <TabsContent value="sales-by-employee"><ErrorBoundary label="sales-by-employee report" resetKey={tab}><SalesByEmployeeTab lines={lines.data ?? []} /></ErrorBoundary></TabsContent>}
        <TabsContent value="speciality-roi"><ErrorBoundary label="speciality-roi report" resetKey={tab}><SpecialityRoiTab /></ErrorBoundary></TabsContent>
        {role === 'admin' && <TabsContent value="suspicious"><ErrorBoundary label="suspicious-cases report" resetKey={tab}><SuspiciousTab /></ErrorBoundary></TabsContent>}
        </Suspense>
      </Tabs>
    </div>
  )
}
