import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router-dom'
import { PaginationControls } from '../components/ui/PaginationControls'
import { ListBox, Select } from '../components/ui/Select'
import { StatusBadge, statusVariantFor } from '../components/ui/StatusBadge'
import { GlobalSearch } from '../components/layout/GlobalSearch'
import { unavailableItems } from '../pages/wave5-plain'
import { plainStatus } from '../pages/wave3-helpers'

describe('remaining defects 22 Dec (frontend)', () => {
  it('per-page selector shows the actual value, never name unavailable', () => {
    render(
      <PaginationControls
        page={{ page: 1, pageSize: 25, totalItems: 60, totalPages: 3 }}
        onPageChange={vi.fn()}
        onPageSizeChange={vi.fn()}
      />,
    )
    const trigger = screen.getByRole('button', { name: /Items per page/ })
    expect(trigger).toHaveTextContent('25 per page')
    expect(trigger).not.toHaveTextContent(/unavailable|Loading choice/)
  })

  it('readable selected key is shown at once instead of Loading choice', () => {
    render(
      <Select aria-label="Status filter" selectedKey="ACTIVE">
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox>
            <ListBox.Item id="OTHER" textValue="Other">
              Other
            </ListBox.Item>
          </ListBox>
        </Select.Popover>
      </Select>,
    )
    const trigger = screen.getByRole('button', { name: /Status filter/ })
    expect(trigger).toHaveTextContent('Active')
    expect(trigger).not.toHaveTextContent(/Loading choice|unavailable/)
  })

  it('not deployed in staging is coloured, not grey, plainly labelled', () => {
    expect(statusVariantFor('not-deployed')).toBe('info')
    expect(plainStatus('not-deployed')).toBe('Not deployed in staging')
    render(<StatusBadge status="not-deployed" />)
    expect(screen.getByText('Not deployed in staging')).toBeInTheDocument()
  })

  it('unavailable-source text carries no backend wording', () => {
    const items = unavailableItems(['mtls: no backend source'])
    expect(items.join(' ')).not.toMatch(/backend/i)
  })

  it('global search clears after navigation by link', async () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <GlobalSearch roles={['admin']} />
        <Link to="/treasury">Go treasury</Link>
      </MemoryRouter>,
    )
    const input = screen.getByRole('combobox')
    await userEvent.type(input, 'treas')
    expect(input).toHaveValue('treas')
    await userEvent.click(screen.getByText('Go treasury'))
    expect(screen.getByRole('combobox')).toHaveValue('')
  })
})

import { fetchReport } from '../api/admin'
import { fetchFeeSchedulesPage } from '../api/a2a3'
import { installFetchMock, jsonResponse } from '../test-helpers'

describe('backend PR #323 consumption', () => {
  it('report warnings: data.warnings only, meta.unavailable not duplicated', async () => {
    const fetchMock = installFetchMock()
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { period: '2026-12', warnings: ['ledger mismatch'] },
        meta: { unavailable: ['ledger mismatch', 'other'] },
      }),
    )
    const report = await fetchReport({ period: '2026-12' })
    expect(report.warnings).toEqual(['ledger mismatch'])
    expect(report.unavailable).toEqual(['ledger mismatch'])
    vi.unstubAllGlobals()
  })

  it('fees empty state + emptyLabel read from envelope summary', async () => {
    const fetchMock = installFetchMock()
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: [],
        meta: { summary: { state: 'empty', emptyLabel: 'No fees yet for this institution.' } },
      }),
    )
    const page = await fetchFeeSchedulesPage('inst-1')
    expect(page.items).toEqual([])
    expect(page.state).toBe('empty')
    expect(page.emptyLabel).toBe('No fees yet for this institution.')
    vi.unstubAllGlobals()
  })
})
