import { Suspense } from 'react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { LogOut, ShieldAlert } from 'lucide-react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { MonthProvider } from './context/MonthContext'
import { DateRangeProvider } from './context/DateRangeContext'
import { missingEnv } from './lib/supabase'
import { lazyPage } from './lib/lazyPage'
import { ALL_NAV } from './lib/nav'
import Layout from './components/Layout'
import { Button } from './components/ui/button'
import { PageSkeleton } from './components/app/PageSkeleton'
import { EmptyState } from './components/app/states'
import Login from './pages/Login'
import Placeholder from './pages/Placeholder'
import { legacyReportsTarget } from './features/reports/sections'

const BUILT = new Set(['/', '/settings', '/org', '/personnel', '/targets', '/calendar', '/uploads', '/data-quality', '/reports/visits', '/reports/sales', '/reports/coaching', '/list-strategy', '/360', '/daily-reporting', '/monthly-plan', '/list-cleaning', '/account-lookup', '/prices', '/portal'])

/** /reports and /reports?tab=... (old links) -> the section that owns the tab. */
function LegacyReports() {
  const { search } = useLocation()
  return <Navigate to={legacyReportsTarget(search)} replace />
}

// Each page is its own file, downloaded when it is first opened.
const Dashboard = lazyPage(() => import('./pages/Dashboard'))
const Settings = lazyPage(() => import('./pages/Settings'))
const Org = lazyPage(() => import('./pages/Org'))
const Personnel = lazyPage(() => import('./pages/Personnel'))
const Targets = lazyPage(() => import('./pages/Targets'))
const Calendar = lazyPage(() => import('./pages/Calendar'))
const Uploads = lazyPage(() => import('./pages/Uploads'))
const DataQuality = lazyPage(() => import('./pages/DataQuality'))
const Reports = lazyPage(() => import('./pages/Reports'))
const ListStrategy = lazyPage(() => import('./pages/ListStrategy'))
const AccountLookup = lazyPage(() => import('./pages/AccountLookup'))
const ListCleaning = lazyPage(() => import('./pages/ListCleaning'))
const Profile = lazyPage(() => import('./pages/Profile'))
const DailyReporting = lazyPage(() => import('./pages/DailyReporting'))
const MonthlyPlan = lazyPage(() => import('./pages/MonthlyPlan'))
const Prices = lazyPage(() => import('./pages/Prices'))
const Portal = lazyPage(() => import('./pages/Portal'))
const Design = lazyPage(() => import('./pages/Design'))

function FullScreenCard({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md rounded-card border bg-card shadow-sm">{children}</div>
    </main>
  )
}

function LogoutButton() {
  const { signOut } = useAuth()
  return (
    <Button onClick={() => void signOut()}>
      <LogOut className="h-4 w-4" aria-hidden /> Log out
    </Button>
  )
}

function Guarded() {
  const { session, role, roleError, loading } = useAuth()
  if (loading)
    return (
      <div className="p-8">
        <PageSkeleton />
      </div>
    )
  if (!session) return <Navigate to="/login" replace />
  if (!role) {
    return (
      <FullScreenCard>
        <EmptyState
          icon={ShieldAlert}
          title="No role assigned"
          description={`Your account has no role yet — contact the admin.${roleError ? ` (${roleError})` : ''}`}
          action={<LogoutButton />}
        />
      </FullScreenCard>
    )
  }
  if (role !== 'admin') return <Navigate to="/portal" replace />
  return (
    <MonthProvider>
      <DateRangeProvider>
        <Layout />
      </DateRangeProvider>
    </MonthProvider>
  )
}

export default function App() {
  if (missingEnv.length > 0) {
    return (
      <FullScreenCard>
        <EmptyState
          icon={ShieldAlert}
          title="Missing configuration"
          description={`The app was built without: ${missingEnv.join(', ')}. Add them as GitHub repository Variables (or in .env.local) and rebuild.`}
        />
      </FullScreenCard>
    )
  }
  return (
    <HashRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/portal" element={<Suspense fallback={<div className="p-8"><PageSkeleton /></div>}><Portal /></Suspense>} />
          <Route element={<Guarded />}>
            <Route index element={<Dashboard />} />
            {ALL_NAV.filter((n) => !BUILT.has(n.to)).map((n) => (
              <Route key={n.to} path={n.to.slice(1)} element={<Placeholder item={n} />} />
            ))}
            <Route path="settings" element={<Settings />} />
            <Route path="org" element={<Org />} />
            <Route path="personnel" element={<Personnel />} />
            <Route path="targets" element={<Targets />} />
            <Route path="calendar" element={<Calendar />} />
            <Route path="uploads" element={<Uploads />} />
            <Route path="data-quality" element={<DataQuality />} />
            <Route path="reports" element={<LegacyReports />} />
            <Route path="reports/visits" element={<Reports key="visits" section="visits" />} />
            <Route path="reports/sales" element={<Reports key="sales" section="sales" />} />
            <Route path="reports/coaching" element={<Reports key="coaching" section="coaching" />} />
            <Route path="list-strategy" element={<ListStrategy />} />
            <Route path="list-cleaning" element={<ListCleaning />} />
            <Route path="account-lookup" element={<AccountLookup />} />
            <Route path="prices" element={<Prices />} />
            <Route path="360" element={<Profile />} />
            <Route path="daily-reporting" element={<DailyReporting />} />
            <Route path="monthly-plan" element={<MonthlyPlan />} />
            <Route path="design" element={<Design />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AuthProvider>
    </HashRouter>
  )
}
