import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, configure, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

configure({ asyncUtilTimeout: 10000 })

import Settings from './Settings'
import Compliance from './Compliance'
import ComplianceCaseDetail from './ComplianceCaseDetail'
import Network from './Network'
import { ThemeProvider } from '../theme/ThemeProvider'
import { ADMIN_ENDPOINTS, integrationCategory } from '../api'
import { categoryDisplayLabel } from './wave5-plain'
import {
  TEST_SESSION_USER,
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderAt,
  renderWithRouter,
} from '../test-helpers'

/**
 * Verifier contract fixes (22 Dec 2026):
 * 1. Settings profile is a separate flat GET/PUT /settings/profile;
 *    `editable: false` renders read-only, and a preferences failure
 *    does not hide a working profile.
 * 2. Compliance cases are fetched as a list + detail, rendering the
 *    real BFF fields (`sourceLabel`, `subjectRef`, `assignee`,
 *    `slaDueAt`, `disposition`, notes/history) — the mocks below
 *    carry only fields the backend actually sends (no invented
 *    title/type/description/createdAt).
 * 3. Network prefers `categoryLabel`/`categoryName` over the raw
 *    `category` code for display, while the raw code stays the
 *    filter/edit value.
 */

const PAGE = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 }

describe('verifier contracts — endpoint paths', () => {
  it('profile and compliance cases have their own routes', () => {
    expect(ADMIN_ENDPOINTS.settingsProfile.path).toBe('/api/v1/admin/settings/profile')
    expect(ADMIN_ENDPOINTS.settings.path).toBe('/api/v1/admin/settings')
    expect(ADMIN_ENDPOINTS.complianceCases.path).toBe('/api/v1/admin/compliance/cases')
    expect(ADMIN_ENDPOINTS.complianceCaseDetail('case 1').path).toBe(
      '/api/v1/admin/compliance/cases/case%201',
    )
  })
})

describe('verifier contracts — Settings profile (separate flat GET/PUT)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    localStorage.removeItem('supacore-theme')
  })

  const PREFS = {
    theme: 'system', density: 'comfortable', landingSection: 'overview',
    defaultPageSize: 50, persisted: true, updatedAt: '2026-12-14T15:00:00Z',
  }
  const PROFILE = {
    firstName: 'Ada', lastName: 'Admin', email: 'ada@example.invalid',
    source: 'keycloak', editable: true, editableFields: ['firstName', 'lastName'],
  }

  it('loads profile from GET /settings/profile and saves flat editable fields to PUT /settings/profile only', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/admin/settings/profile') && init?.method === 'PUT') {
        return Promise.resolve(jsonResponse({ data: { ...PROFILE, ...JSON.parse(String(init.body)) } }))
      }
      if (url.includes('/admin/settings/profile')) {
        return Promise.resolve(jsonResponse({ data: PROFILE }))
      }
      if (url.includes('/admin/settings')) {
        return Promise.resolve(jsonResponse({ data: PREFS }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<ThemeProvider><Settings /></ThemeProvider>, '/settings')

    const first = await screen.findByLabelText('First name')
    await waitFor(() => expect(first).toHaveValue('Ada'))
    expect(screen.getByLabelText('Last name')).toHaveValue('Admin')
    expect(screen.getByText('ada@example.invalid')).toBeInTheDocument()
    expect(
      fetchMock.mock.calls.some(([u, i]) =>
        String(u).includes('/api/v1/admin/settings/profile') &&
        ((i as RequestInit)?.method ?? 'GET') === 'GET'),
    ).toBe(true)

    await user.clear(first)
    await user.type(first, 'Grace')
    await user.click(screen.getByRole('button', { name: 'Save profile' }))
    await waitFor(() => expect(screen.getByText('Profile saved.')).toBeInTheDocument())

    const puts = fetchMock.mock.calls.filter(
      ([, i]) => (i as RequestInit)?.method === 'PUT',
    )
    expect(puts).toHaveLength(1)
    expect(String(puts[0][0])).toContain('/api/v1/admin/settings/profile')
    // Flat editable fields only: no nested profile, no preferences, no email.
    expect(JSON.parse(String((puts[0][1] as RequestInit).body))).toEqual({
      firstName: 'Grace',
      lastName: 'Admin',
    })
    expect(
      new Headers((puts[0][1] as RequestInit).headers).get('Idempotency-Key'),
    ).toBeTruthy()
    expect(screen.getByLabelText('First name')).toHaveValue('Grace')
  })

  it('a profile failure does not hide working preferences, and profile save stays disabled', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/settings/profile')) {
        return Promise.resolve(errorResponse('profile unavailable', 'Profile service is down.', 503))
      }
      if (url.includes('/admin/settings')) {
        return Promise.resolve(jsonResponse({ data: PREFS }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<ThemeProvider><Settings /></ThemeProvider>, '/settings')
    await waitFor(() => expect(screen.getByText('Your preferences')).toBeInTheDocument())
    expect(await screen.findByText(/Profile service is down/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled()
    expect(screen.getByLabelText('First name')).toBeDisabled()
  })

  it('editable: false (sign-in claims) renders the profile read-only, never a save that would fail', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/settings/profile')) {
        return Promise.resolve(jsonResponse({
          data: {
            ...PROFILE, source: 'sign-in claims',
            editable: false, editableFields: [],
          },
        }))
      }
      if (url.includes('/admin/settings')) {
        return Promise.resolve(jsonResponse({ data: PREFS }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<ThemeProvider><Settings /></ThemeProvider>, '/settings')
    const first = await screen.findByLabelText('First name')
    await waitFor(() => expect(first).toHaveValue('Ada'))
    expect(first).toBeDisabled()
    expect(screen.getByLabelText('Last name')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save profile' })).toBeDisabled()
    expect(screen.getByText(/read-only here/)).toBeInTheDocument()
    expect(screen.getByText('ada@example.invalid')).toBeInTheDocument()
    // Preferences are unaffected by a read-only profile.
    expect(screen.getByText('Your preferences')).toBeInTheDocument()
    expect(
      fetchMock.mock.calls.some(([, i]) => (i as RequestInit)?.method === 'PUT'),
    ).toBe(false)
  })

  it('a preferences failure does not hide a working, editable profile', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/admin/settings/profile')) {
        return Promise.resolve(jsonResponse({ data: PROFILE }))
      }
      if (url.includes('/admin/settings')) {
        return Promise.resolve(errorResponse('settings unavailable', 'Preferences service is down.', 503))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<ThemeProvider><Settings /></ThemeProvider>, '/settings')
    const first = await screen.findByLabelText('First name')
    await waitFor(() => expect(first).toHaveValue('Ada'))
    expect(first).not.toBeDisabled()
    expect(screen.getByRole('button', { name: 'Save profile' })).not.toBeDisabled()
    expect(screen.getByText('ada@example.invalid')).toBeInTheDocument()
    expect(screen.getByText('Your preferences')).toBeInTheDocument()
    expect(await screen.findByText(/Preferences service is down/)).toBeInTheDocument()
  })
})

describe('verifier contracts — Compliance cases list/detail', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  // Only fields the Admin BFF actually sends (complianceCaseRow in
  // walk22.go): no title/type/description/createdAt/updatedAt.
  const CASE = {
    id: 'case_1',
    caseId: 'case_1',
    subjectRef: 'inst_b',
    institutionId: 'inst_b',
    institutionVerified: true,
    institutionName: 'Beta Bank',
    institutionShortName: 'Beta Bank',
    source: 'sanctions_match',
    sourceLabel: 'Sanctions match',
    alertRef: null,
    priority: 'high',
    priorityLabel: 'High',
    status: 'in_review',
    statusLabel: 'In review',
    isOpen: true,
    assignee: 'Officer One',
    openedBy: 'screening-engine',
    openedAt: '2026-12-03T09:00:00Z',
    slaDueAt: '2026-12-06T09:00:00Z',
    escalationLevel: 0,
    disposition: null,
    approvedBy: null,
    screeningRef: 'scr_1',
    screeningOutcome: 'match',
    notesCount: 1,
    attachmentsCount: 0,
    detailRoute: '/compliance/cases/case_1',
    actionsAvailable: [],
    actionsNote: 'View only in Admin — disposition, escalation and assignment are Compliance Console actions.',
  }
  const CASE_DETAIL = {
    ...CASE,
    disposition: 'escalate',
    dispositionBy: 'Officer Two',
    dispositionNote: 'Counterparty matched a sanctions entry.',
    notes: [
      { id: 'note_1', author: 'Officer One', body: 'Documents requested from the institution.', at: '2026-12-05T09:00:00Z' },
    ],
    attachments: [],
    history: [
      { at: '2026-12-03T09:00:00Z', actor: 'screening-engine', action: 'case.opened', from: null, to: 'open', reason: null },
      { at: '2026-12-04T09:00:00Z', actor: 'Officer One', action: 'case.assigned', from: 'open', to: 'in_review', reason: 'Picked up for review.' },
    ],
  }

  it('fetches the cases list and detail, rendering the real fields', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/compliance/cases/case_1')) {
        return Promise.resolve(jsonResponse({ data: CASE_DETAIL }))
      }
      if (url.includes('/compliance/cases')) {
        return Promise.resolve(jsonResponse({ data: [CASE], page: PAGE }))
      }
      if (url.includes('/compliance/summary')) {
        return Promise.resolve(jsonResponse({
          data: {
            institutionId: 'inst_b', screeningVolume: 10, sanctionsMatches: 1,
            kybFailures: 0, openCases: 1, holdsCount: 0,
            travelRuleStatus: { records: 0, vendors: [], latestAt: null },
          },
        }))
      }
      if (url.includes('/compliance/watchlist')) {
        return Promise.resolve(jsonResponse({ data: { listStatus: 'local', lastSyncAt: null } }))
      }
      if (url.includes('/admin/institutions')) {
        return Promise.resolve(jsonResponse({
          data: [{ id: 'inst_b', name: 'Beta Bank', status: 'ACTIVE', kybStatus: 'APPROVED' }],
        }))
      }
      if (url.includes('/compliance/approvals')) {
        return Promise.resolve(jsonResponse({ data: [] }))
      }
      return Promise.resolve(jsonResponse({ data: [], page: PAGE }))
    })
    renderWithRouter(
      <Compliance />,
      '/compliance?institutionId=inst_b',
      { ...TEST_SESSION_USER, institutionId: 'inst_b' },
    )

    // List row: sourceLabel + subject, status label, assignee,
    // slaDueAt (06 Dec) and openedAt (03 Dec) — all real fields.
    await waitFor(() => expect(screen.getByText('Sanctions match — Beta Bank')).toBeInTheDocument())
    expect(screen.getAllByText('Sanctions match').length).toBeGreaterThan(0)
    expect(screen.getByText('In review')).toBeInTheDocument()
    expect(screen.getByText('Officer One')).toBeInTheDocument()
    expect(screen.getAllByText(/03 Dec 2026/).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/06 Dec 2026/).length).toBeGreaterThan(0)

    const listCall = fetchMock.mock.calls
      .map(([u]) => String(u))
      .find((u) => u.includes('/api/v1/admin/compliance/cases?'))
    expect(listCall).toBeTruthy()
    expect(listCall).toContain('institutionId=inst_b')

    // Detail: View navigates to the dedicated nested detail page
    // (23 Dec defect 1 — no modal); disposition, notes and history
    // only exist on the detail response fetched by id there.
    expect(
      screen.getByRole('link', { name: 'View case Sanctions match — Beta Bank' }),
    ).toHaveAttribute('href', '/compliance/cases/case_1?institutionId=inst_b')
    cleanup()
    renderAt(
      <ComplianceCaseDetail />,
      '/compliance/cases/:caseId',
      '/compliance/cases/case_1?institutionId=inst_b',
      { ...TEST_SESSION_USER, institutionId: 'inst_b' },
    )
    await waitFor(() => expect(screen.getByText('escalate')).toBeInTheDocument())
    expect(screen.getByText('Officer Two')).toBeInTheDocument()
    expect(screen.getByText('Counterparty matched a sanctions entry.')).toBeInTheDocument()
    expect(screen.getByText('Documents requested from the institution.')).toBeInTheDocument()
    expect(screen.getByText(/case\.assigned/)).toBeInTheDocument()
    expect(screen.getByText(/Picked up for review/)).toBeInTheDocument()
    expect(screen.getAllByText(/Officer One/).length).toBeGreaterThan(1)
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('/api/v1/admin/compliance/cases/case_1')),
    ).toBe(true)
  })

  it('does not fetch cases until an institution is chosen', async () => {
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/compliance/watchlist')) {
        return Promise.resolve(jsonResponse({ data: { listStatus: 'local', lastSyncAt: null } }))
      }
      return Promise.resolve(jsonResponse({ data: [] }))
    })
    renderWithRouter(<Compliance />, '/compliance')
    await waitFor(() => expect(screen.getByText('Choose an institution')).toBeInTheDocument())
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('/compliance/cases')),
    ).toBe(false)
  })
})

describe('verifier contracts — Network category name/label preference', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('helper precedence: categoryLabel, then categoryName, then raw category', () => {
    expect(integrationCategory({ category: 'banking', categoryName: 'Banking rails', categoryLabel: 'Banking & rails' })).toBe('Banking & rails')
    expect(integrationCategory({ category: 'a', categoryName: 'Banking rails' })).toBe('Banking rails')
    expect(integrationCategory({ category: 'banking' })).toBe('banking')
    expect(categoryDisplayLabel({ category: 'banking', categoryName: 'Banking rails', categoryLabel: 'Banking & rails' })).toBe('Banking & rails')
    expect(categoryDisplayLabel({ category: 'a', categoryName: 'Banking rails' })).toBe('Banking rails')
    expect(categoryDisplayLabel({ category: 'fx' })).toBe('Foreign exchange')
    expect(categoryDisplayLabel({ category: 'a' })).toBe('Category not recorded')
  })

  it('table and detail show categoryLabel/categoryName, never the raw code over them', async () => {
    const user = userEvent.setup()
    const labelled = {
      integrationId: 'bank-rail', name: 'Bank Rail', category: 'banking',
      categoryName: 'Banking rails', categoryLabel: 'Banking & rails',
      networkOrRail: 'BankRail', type: 'api', environment: 'sandbox',
      health: 'unknown', activationStatus: 'planned',
      supportedCurrencies: ['NGN'], supportedCorridors: [], supportedJurisdictions: ['NG'],
      supportedAssets: [], complianceRequirements: [], version: '1',
    }
    const namedOnly = {
      ...labelled,
      integrationId: 'fx-desk', name: 'FX Desk', category: 'a',
      categoryName: 'Foreign exchange desk', categoryLabel: undefined,
    }
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('/network/summary')) {
        return Promise.resolve(jsonResponse({
          data: { countsByStatus: { planned: 2 }, countsByCategory: { banking: 1 }, corridors: 0, corridorsByStatus: {}, institutions: 1 },
        }))
      }
      if (url.includes('/integrations/bank-rail/health')) {
        return Promise.resolve(jsonResponse({ data: { integrationId: 'bank-rail', getStatus: 'stored-only' } }))
      }
      if (url.includes('/integrations/bank-rail/capabilities')) {
        return Promise.resolve(jsonResponse({ data: { retry: true } }))
      }
      if (url.includes('/integrations/bank-rail')) {
        return Promise.resolve(jsonResponse({ data: labelled }))
      }
      if (url.includes('/admin/integrations')) {
        return Promise.resolve(jsonResponse({
          data: [labelled, namedOnly],
          page: { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 },
        }))
      }
      return Promise.resolve(jsonResponse({ data: {} }))
    })
    renderWithRouter(<Network />, '/network')
    await waitFor(() => expect(screen.getAllByText('Bank Rail').length).toBeGreaterThan(0))
    // Label verbatim in the table; name-only row shows its name, not "Category not recorded".
    expect(screen.getAllByText('Banking & rails').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Foreign exchange desk').length).toBeGreaterThan(0)
    expect(screen.queryByText('Category not recorded')).not.toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'View detail' })[0])
    await waitFor(() => expect(screen.getByText('Edit integration')).toBeInTheDocument())
    // Detail shows the label; the edit field keeps the raw code to send back.
    expect(screen.getAllByText('Banking & rails').length).toBeGreaterThan(1)
    expect(screen.getByLabelText('Category (needs second admin)')).toHaveValue('banking')
  })
})
