import { useCallback, useEffect, useState } from 'react'
import { PageHeader } from '../components/ui'
import { DataStateView, stateForError, type DataState } from '../components/ui'
import { ADMIN_ENDPOINTS, get } from '../api'
import { portalApp } from '../config/app'

/**
 * A1 Overview (`/`) — Phase A0 state.
 *
 * The page calls `GET /api/v1/admin/overview` (contract E01) through the
 * API client and renders the loading / empty / error / 403 / 404 /
 * service-unavailable states from `ApiState`. In Phase A0 the Admin BFF
 * does not exist (B-02), so the page honestly shows "unavailable — backend
 * not ready" and never a fabricated number: a number with no backend source
 * shows as unavailable, never a fake zero (roadmap A1).
 *
 * The previous bootstrap showed hard-coded chips ("Open incidents: 0",
 * "Deploy channel: sandbox"). Those were not data and are removed here.
 */
type OverviewData = {
  settlementsByStatus?: Record<string, number>
  valueByRail?: Array<{ rail: string; currency: string; amountMinor: number }>
  valueByCorridor?: Array<{ corridor: string; currency: string; amountMinor: number }>
  openBreaks?: { count: number; oldestAgeDays: number }
  failedEvents?: { count: number }
  railHealth?: { up: number; down: number; unknown: number }
}

export default function Overview() {
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [overview, setOverview] = useState<OverviewData | null>(null)

  const load = useCallback(() => {
    setState({ status: 'loading' })
    setOverview(null)
    get<OverviewData>(ADMIN_ENDPOINTS.overview.path)
      .then((data) => {
        setOverview(data)
        setState({
          status: 'empty',
          title: 'No overview data',
          description: 'The overview endpoint returned no figures.',
        })
      })
      .catch((error: unknown) => {
        setState(stateForError(error))
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <>
      <PageHeader title="Overview" description={portalApp.tagline} />
      {overview ? (
        <p className="text-sm text-fg-muted">
          Overview data loaded from the Admin BFF. (Phase A1 renders settlements by status, value by
          rail/corridor, open breaks, failed events and rail health from this response — every number
          linking to its list.)
        </p>
      ) : (
        <DataStateView state={state} onRetry={load} />
      )}
    </>
  )
}
