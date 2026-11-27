import { Suspense, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { AppHeader } from '../components/layout/AppHeader'
import { AppSidebar } from '../components/layout/AppSidebar'
import { LoadingPage } from '../components/ui'
import { routeTitles } from '../config/navigation'
import { cn } from '../lib/cn'

function titleForPathname(pathname: string): string {
  if (routeTitles[pathname]) return routeTitles[pathname]
  // Detail routes: /settlements/<id>, /ledger/journals/<id>, /rails/<rail>.
  if (pathname.startsWith('/settlements/')) return routeTitles['/settlements/:id']
  if (pathname.startsWith('/ledger/journals/')) return routeTitles['/ledger/journals/:id']
  if (pathname.startsWith('/rails/')) return routeTitles['/rails/:rail']
  return 'Dashboard'
}

export default function DashboardLayout() {
  const { pathname } = useLocation()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const title = titleForPathname(pathname)

  return (
    <div className="flex min-h-screen bg-canvas">
      <div className="hidden md:block">
        <AppSidebar />
      </div>
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-overlay"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 h-full shadow-[var(--shadow)]">
            <AppSidebar />
          </div>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader title={title} onMenuPress={() => setMobileNavOpen((v) => !v)} />
        <main className={cn('flex-1 overflow-auto p-4 md:p-8')}>
          <Suspense fallback={<LoadingPage />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}