import { lazy } from 'react'
import type { RouteObject } from 'react-router-dom'
import DashboardLayout from '../layouts/DashboardLayout'

const Overview = lazy(() => import('../pages/Overview'))
const Tenants = lazy(() => import('../pages/Tenants'))
const Operations = lazy(() => import('../pages/Operations'))
const Settings = lazy(() => import('../pages/Settings'))
const DesignSystem = lazy(() => import('../pages/DesignSystem'))
const NotFound = lazy(() => import('../pages/NotFound'))

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <DashboardLayout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'tenants', element: <Tenants /> },
      { path: 'operations', element: <Operations /> },
      { path: 'settings', element: <Settings /> },
      { path: '_ui', element: <DesignSystem /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]