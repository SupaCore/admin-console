import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SecurityKeys from './SecurityKeys'
import {
  errorResponse,
  installFetchMock,
  jsonResponse,
  renderWithRouter,
} from '../test-helpers'

const PAGE = { page: 1, pageSize: 25, totalItems: 2, totalPages: 1 }

const KEYS = [
  {
    keyId: 'key_ta_1',
    kind: 'federation-trust-anchor',
    subject: 'Federation trust anchor 1',
    owner: 'Issuer A', fingerprint: 'abcdef0123456789abcdef0123456789', createdAt: '2026-01-01T08:00:00Z',
    status: 'ACTIVE',
    severity: 'warning',
    expiresAt: '2027-01-03T08:00:00Z',
    lastRotatedAt: '2026-06-01T08:00:00Z',
    rotationState: 'current',
  },
  {
    keyId: 'key_wh_1',
    kind: 'webhook-subscription-secret',
    subject: 'key_wh_1',
    owner: 'Platform-wide', algorithm: 'hmac-sha256', createdAt: '2026-02-01T08:00:00Z',
    status: 'ACTIVE',
    severity: 'critical',
    expiresAt: '2026-12-11T08:00:00Z',
    lastRotatedAt: null,
    rotationState: 'rotation-due',
  },
]

describe('Keys & certificates (A23, E107/E108)', () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchMock = installFetchMock()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('lists keys with status, severity and expiry; no secret value is rendered', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: KEYS, page: PAGE }))
    renderWithRouter(<SecurityKeys />, '/security/keys')
    await waitFor(() => expect(screen.getAllByText('key_ta_1').length).toBeGreaterThan(0))
    expect(screen.getAllByText('key_wh_1').length).toBeGreaterThan(0)
    expect(screen.getByText('Federation Trust Anchor')).toBeInTheDocument()
    expect(screen.getByText('Warning')).toBeInTheDocument()
    expect(screen.getByText('Critical')).toBeInTheDocument()
    // Severity meaning (N-04) is stated on the page.
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()
    // No secret material anywhere on the page (PEM blocks, private keys).
    // The page's own prose says secrets are never shown — that wording is
    // documentation, not a leak, so it is not part of this assertion.
    expect(document.body.textContent).not.toMatch(/-----BEGIN|private key/i)
  })

  it('shows the empty state when no keys match', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: [], page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 0 } }))
    renderWithRouter(<SecurityKeys />, '/security/keys')
    await waitFor(() => expect(screen.getByText('No keys or certificates')).toBeInTheDocument())
  })

  it('rotate-request creates a pending approval (E108, 202)', async () => {
    const user = userEvent.setup()
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes('/rotate-request') && init?.method === 'POST') {
        return Promise.resolve(
          jsonResponse(
            {
              data: {
                approvalId: 'ap_key_1',
                action: 'key.rotate-request',
                targetType: 'key',
                targetId: 'key_wh_1',
                makerId: 'super_carol',
                status: 'PENDING',
                reason: 'Expiring in 7 days.',
                createdAt: '2026-12-04T08:00:00Z',
                expiresAt: '2026-12-05T08:00:00Z',
                requiredSignoffs: 1,
                decisions: [],
              },
            },
            202,
          ),
        )
      }
      return Promise.resolve(jsonResponse({ data: KEYS, page: PAGE }))
    })
    renderWithRouter(<SecurityKeys />, '/security/keys')
    await waitFor(() => expect(screen.getAllByText('key_wh_1').length).toBeGreaterThan(0))
    await user.click(screen.getAllByRole('button', { name: 'Request rotation' })[1])
    // Single change event, not per-keystroke typing (see Events.test.tsx).
    fireEvent.change(screen.getByLabelText('Rotation reason'), { target: { value: 'Expiring in 7 days.' } })
    // The rotate card renders BEFORE the keys table in DOM order, so the
    // card's submit is the FIRST "Request rotation" button, not the last.
    const submitButtons = screen.getAllByRole('button', { name: 'Request rotation' })
    await user.click(submitButtons[0])
    await waitFor(() =>
      expect(screen.getByText(/Rotation requested for .*\(approval ap_key_1\)\. It is waiting for approval/)).toBeInTheDocument(),
    )
    expect(screen.getByText(/records a rotation request only/)).toBeInTheDocument()
    const rotateCalls = fetchMock.mock.calls.filter(([u, i]) => (u as string).includes('/rotate-request') && (i as RequestInit).method === 'POST')
    expect(rotateCalls).toHaveLength(1)
    expect(new Headers((rotateCalls[0][1] as RequestInit).headers).get('Idempotency-Key')).toBeTruthy()
  })

  it('owner null shows short ownerId ref; underscore status and kind are canonical', async () => {
    const ownerId = '3ebc7f73-1234-4abc-9def-0123456789ab'
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [
          {
            keyId: 'key_wh_2', kind: 'webhook_subscription_secret', subject: 'Hook key',
            owner: null, ownerId, status: 'ROTATION_DUE', severity: 'warning',
            expiresAt: '2027-01-03T08:00:00Z', rotationState: 'rotation-due',
          },
          {
            keyId: 'key_ta_2', kind: 'mtls-certificate', subject: 'Cert',
            owner: 'Issuer B', ownerId: 'other-id', status: 'ACTIVE', severity: 'warning',
            expiresAt: '2027-01-03T08:00:00Z', rotationState: 'current',
          },
        ],
        page: PAGE,
      }),
    )
    renderWithRouter(<SecurityKeys />, '/security/keys')
    await waitFor(() => expect(screen.getByText('Hook key')).toBeInTheDocument())
    expect(screen.getByText('3ebc7f73…')).toBeInTheDocument()
    expect(screen.queryByText(ownerId)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy full owner reference' })).toBeInTheDocument()
    expect(screen.getByText('Issuer B')).toBeInTheDocument()
    expect(screen.getByText('Rotation Due')).toBeInTheDocument()
    expect(screen.queryByText('Rotation_due')).not.toBeInTheDocument()
    expect(screen.getByText('Webhook Subscription Secret')).toBeInTheDocument()
    expect(screen.getByText('mTLS Certificate')).toBeInTheDocument()
  })

  it('shows the 403 state for a non-admin role', async () => {
    fetchMock.mockResolvedValue(errorResponse('insufficient role', 'Admin Console requires the admin role', 403))
    renderWithRouter(<SecurityKeys />, '/security/keys')
    await waitFor(() => expect(screen.getByText('Access denied')).toBeInTheDocument())
  })

  it('unhealthy/rotation/copy cells keep a no-break width and source wording stays plain', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      data: [{
        keyId: 'key_wh_9', kind: 'webhook-subscription-secret', subject: 'Hook secret',
        owner: 'Platform-wide', status: 'unhealthy', severity: 'unhealthy',
        expiresAt: '2027-01-03T08:00:00Z', lastRotatedAt: null, rotationState: 'rotation-due',
      }],
      page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
      meta: { unavailable: ['mtls'] },
    }))
    renderWithRouter(<SecurityKeys />, '/security/keys')
    await waitFor(() => expect(screen.getByText('Hook secret')).toBeInTheDocument())
    expect(screen.getAllByText('Unhealthy').length).toBeGreaterThan(0)
    for (const badge of screen.getAllByText('Unhealthy')) {
      expect(badge.closest('td')?.className).toContain('min-w-[7rem]')
    }
    expect(screen.getByText('Due').closest('td')?.className).toContain('min-w-[7rem]')
    expect(screen.getByRole('button', { name: 'Request rotation' }).closest('td')?.className).toContain('min-w-[6.5rem]')
    expect(screen.getByRole('button', { name: 'Copy full key reference' }).closest('td')?.className).toContain('min-w-[8.25rem]')
    expect(screen.getByText('Partial')).toBeInTheDocument()
    expect(screen.queryByText(/Some sources unavailable/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Secret health check failing/)).not.toBeInTheDocument()
  })

})

describe('Keys sticky action + plain slugs (re-walk fix)', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => { fetchMock = installFetchMock() })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

  it('Rotate column is pinned right and slugs/algorithm read plainly', async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      data: [{
        keyId: 'key_1', kind: 'federation-trust-anchor', subject: 'Anchor key',
        owner: null, ownerName: null, source: 'federation-registry', algorithm: 'rs256',
        status: 'ACTIVE', severity: 'warning', expiresAt: '2027-01-03T08:00:00Z',
        rotationState: 'rotation_due', rotationStateLabel: 'rotation_due',
      }],
      page: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1 },
    }))
    renderWithRouter(<SecurityKeys />, '/security/keys')
    await waitFor(() => expect(screen.getByText('Anchor key')).toBeInTheDocument())
    const header = screen.getByRole('columnheader', { name: 'Rotate' })
    expect(header.className).toContain('sticky')
    expect(header.className).toContain('right-0')
    expect(header.className).toContain('z-30')
    const button = screen.getByRole('button', { name: 'Request rotation' })
    const cell = button.closest('td') as HTMLElement
    expect(cell.className).toContain('sticky')
    expect(cell.className).toContain('right-0')
    expect(cell.className).toContain('bg-canvas-elevated')
    expect(screen.getByText('Federation Trust Anchor')).toBeInTheDocument()
    expect(screen.getByText('Federation Registry')).toBeInTheDocument()
    expect(screen.getByText('RS256')).toBeInTheDocument()
    expect(screen.queryByText(/federation-registry|rotation_due/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Kind filter')).toHaveAttribute('placeholder', 'e.g. Trust anchor')
    // Desktop fit at 1024px (verifier blocker 3): the 240px
    // sidebar plus main's 64px padding leave a ~720px (45rem)
    // content column. Six stacked columns (owner under the key,
    // rotation under status/severity) whose minimums sum to
    // 41.5rem (664px) fit inside it — with room for the scroll
    // region's border/vertical scrollbar and min-content — so
    // the table does not overflow sideways and the pinned Rotate
    // column cannot sit on top of the rotation state. The old
    // eight columns summed to 60rem (960px) and only fit above
    // ~1264px viewport.
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual([
      'Key / certificate', 'Fingerprint / algorithm',
      'Valid from · Created', 'Status · Severity · Rotation',
      'Expires', 'Rotate',
    ])
    const rotationHeader = screen.getByRole('columnheader', { name: 'Status · Severity · Rotation' })
    expect(rotationHeader.className).not.toContain('sticky')
    // Rotate no longer forces a wide nowrap column: the button
    // wraps inside its 6.5rem column.
    expect(cell.className).not.toContain('whitespace-nowrap')
    expect(button.className).toContain('whitespace-normal')
    const row = button.closest('tr') as HTMLElement
    const minSum = [...row.querySelectorAll('td')].reduce((sum, td) => {
      const match = /min-w-\[([\d.]+)rem\]/.exec(td.className)
      return sum + (match ? Number(match[1]) : 0)
    }, 0)
    expect(minSum).toBeLessThanOrEqual(42)
    expect(screen.getByText(/Last rotated not reported|Never rotated/)).toBeInTheDocument()
  })
})
