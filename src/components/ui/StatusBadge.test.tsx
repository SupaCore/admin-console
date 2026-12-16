import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StatusBadge, statusLabel } from './StatusBadge'

describe('StatusBadge labels', () => {
  it('keeps KYB/KYC/XRPL acronyms upper-case', () => {
    expect(statusLabel('PENDING_KYB')).toBe('Pending KYB')
    expect(statusLabel('kyc_review')).toBe('KYC Review')
    expect(statusLabel('XRPL_SETTLED')).toBe('XRPL Settled')
    render(<StatusBadge status="PENDING_KYB" />)
    expect(screen.getByText('Pending KYB')).toBeInTheDocument()
    expect(screen.queryByText('Pending Kyb')).not.toBeInTheDocument()
  })
})
