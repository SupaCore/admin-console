import { readFileSync } from 'node:fs'
import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ListBox, Select } from '../components/ui/Select'
import { StatusBadge, statusLabel, statusVariantFor } from '../components/ui/StatusBadge'
import { compositeOver, contrastRatio, parseHex, toHex } from './contrast'
import { statusBadgeVariants } from './variants'

/**
 * Re-walk 23 Dec 2026, cluster A.
 * Defect 1 select labels, defect 2 statuses, defect 13 dark
 * contrast, defect 14 disabled contrast / reason.
 */

function Harness({
  label = 'Pick one',
  selectedKey,
  placeholder,
  children,
  items = [{ id: 'other', label: 'Other' }],
}: {
  label?: string
  selectedKey?: string | null
  placeholder?: string
  children?: React.ReactNode
  items?: Array<{ id: string; label: string }>
}) {
  return (
    <Select aria-label={label} selectedKey={selectedKey} placeholder={placeholder}>
      <Select.Trigger>
        {children ?? <Select.Value />}
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox>
          {items.map((item) => (
            <ListBox.Item key={item.id} id={item.id} textValue={item.label}>
              {item.label}
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  )
}

describe('defect 1 — select labels', () => {
  it('keeps the call-site placeholder instead of a generic label', () => {
    render(<Harness label="Asset" selectedKey={null} placeholder="Choose an asset" />)
    const trigger = screen.getByRole('button', { name: /Asset/ })
    expect(trigger).toHaveTextContent('Choose an asset')
    expect(trigger).not.toHaveTextContent('Select an option')
  })

  it('keeps the loading placeholder while options load', () => {
    render(<Harness label="Asset" selectedKey={null} placeholder="Loading assets…" items={[]} />)
    expect(screen.getByRole('button', { name: /Asset/ })).toHaveTextContent('Loading assets…')
  })

  it('shows the empty-key “all” label, not a generic label', () => {
    render(
      <Harness
        label="Status filter"
        selectedKey=""
        items={[
          { id: '', label: 'All statuses' },
          { id: 'open', label: 'Open' },
        ]}
      />,
    )
    expect(screen.getByRole('button', { name: /Status filter/ })).toHaveTextContent('All statuses')
  })

  it.each([
    ['pending_review', 'Pending Review'],
    ['active', 'Active'],
    ['ACTIVE', 'Active'],
    ['FAILED', 'Failed'],
    ['NG', 'NG'],
    ['PENDING_KYB', 'Pending KYB'],
    ['KYB_APPROVED', 'KYB Approved'],
    ['go-live-gated', 'Go Live Gated'],
    ['NG-US', 'NG-US'],
    ['TESTUSD', 'TESTUSD'],
    ['25', '25'],
  ])('plain-labels a readable selected key %s whose option has not landed', (key, label) => {
    render(<Harness label="Filter" selectedKey={key} />)
    const trigger = screen.getByRole('button', { name: /Filter/ })
    expect(trigger).toHaveTextContent(label)
    expect(trigger).not.toHaveTextContent(/Loading choice/)
  })

  it.each(['11111111-1111-4111-8111-111111111111', 'inst_9f3ka82mz', 'asset-8f42c91d77aa'])(
    'never shows an opaque selected id %s while its name loads',
    (key) => {
      render(<Harness label="Institution" selectedKey={key} />)
      const trigger = screen.getByRole('button', { name: /Institution/ })
      expect(trigger).not.toHaveTextContent(key)
      expect(trigger).toHaveTextContent('Loading choice…')
    },
  )

  it('plain-labels a raw option label instead of echoing the backend token', () => {
    render(
      <Harness
        label="Status filter"
        selectedKey="timing-difference"
        items={[{ id: 'timing-difference', label: 'timing-difference' }]}
      />,
    )
    expect(screen.getByRole('button', { name: /Status filter/ })).toHaveTextContent(
      'Timing Difference',
    )
  })

  it('preserves a proper selected name verbatim', () => {
    render(
      <Harness
        label="Institution"
        selectedKey="inst_a"
        items={[{ id: 'inst_a', label: 'Beta Bank' }]}
      />,
    )
    expect(screen.getByRole('button', { name: /Institution/ })).toHaveTextContent('Beta Bank')
  })

  it('sanitises a render-prop value that echoes the raw UUID, keeps a real label', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    const { rerender } = render(
      <Harness label="Institution" selectedKey={uuid}>
        <Select.Value>{({ selectedText }) => selectedText || uuid}</Select.Value>
      </Harness>,
    )
    const trigger = screen.getByRole('button', { name: /Institution/ })
    expect(trigger).not.toHaveTextContent(uuid)
    expect(trigger).toHaveTextContent('Loading choice…')

    rerender(
      <Harness label="Items per page" selectedKey="25">
        <Select.Value>{() => '25 per page'}</Select.Value>
      </Harness>,
    )
    expect(screen.getByRole('button', { name: /Items per page/ })).toHaveTextContent('25 per page')
  })

  it('restarts the loading window when the selection changes to an unloaded id', () => {
    vi.useFakeTimers()
    try {
      const uuid = '11111111-1111-4111-8111-111111111111'
      const { rerender } = render(<Harness label="Institution" selectedKey={null} />)
      act(() => vi.advanceTimersByTime(4000))
      rerender(<Harness label="Institution" selectedKey={uuid} />)
      const trigger = screen.getByRole('button', { name: /Institution/ })
      expect(trigger).toHaveTextContent('Loading choice…')
      act(() => vi.advanceTimersByTime(3000))
      expect(trigger).toHaveTextContent('Selected (ref 11111111…)')
      expect(trigger).not.toHaveTextContent(uuid)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('defect 2 — statuses are coloured and plainly labelled', () => {
  it.each([
    ['revoked', 'danger'],
    ['superseded', 'accent'],
    ['claimed', 'info'],
    ['held', 'warning'],
    ['succeeded', 'success'],
    ['dead', 'danger'],
    ['dead_letter', 'danger'],
    ['queued', 'warning'],
    ['draft', 'accent'],
    ['submitted', 'warning'],
    ['created', 'warning'],
    ['minted', 'success'],
    ['explained', 'info'],
    ['duplicate', 'warning'],
    ['entitled', 'success'],
    ['none', 'accent'],
    ['locked', 'warning'],
    ['unlocked', 'success'],
    ['ok', 'success'],
    ['unhealthy', 'danger'],
    ['denied', 'danger'],
    ['error', 'danger'],
    ['unavailable', 'warning'],
    ['not_configured', 'warning'],
    ['not_started', 'accent'],
    ['not_onboarded', 'accent'],
    ['balanced', 'success'],
    ['current', 'success'],
    ['expiring', 'warning'],
    ['overdue', 'danger'],
    ['ack_overdue', 'danger'],
    ['major', 'warning'],
    ['p1', 'danger'],
    ['p2', 'warning'],
    ['p3', 'info'],
    ['firing', 'danger'],
    ['suppressed', 'accent'],
    ['escalated', 'danger'],
    ['sent', 'info'],
    ['notified', 'info'],
    ['issuer_pending', 'warning'],
    ['issuer_approved', 'success'],
    ['additional_info', 'warning'],
    ['information_requested', 'warning'],
    ['enhanced_due_diligence', 'warning'],
    ['go_live_gated', 'danger'],
    ['uat', 'info'],
  ] as const)('known status %s is %s, never neutral', (status, variant) => {
    expect(statusVariantFor(status)).toBe(variant)
  })

  it.each([
    [' pending ', 'warning'],
    ['rotation-due', 'warning'],
    ['not-activated', 'accent'],
    ['under-development', 'accent'],
    ['kyb-approved', 'success'],
    ['approved-sync-failed', 'danger'],
    ['info-requested', 'warning'],
    ['changes-requested', 'warning'],
    ['Pending KYB', 'warning'],
    ['KYB approved', 'success'],
    ['Not deployed in staging', 'info'],
    ['More information needed', 'warning'],
    ['pendingKyb', 'warning'],
    ['inReview', 'warning'],
  ] as const)('normalises %s to %s', (status, variant) => {
    expect(statusVariantFor(status)).toBe(variant)
  })

  it.each([
    ['ack_overdue', 'Acknowledgement overdue'],
    ['dead_letter', 'Dead-lettered'],
    ['go-live-gated', 'Blocked by go-live checks'],
    ['ok', 'OK'],
    ['uat', 'Testing (UAT)'],
    ['additional_info', 'More information needed'],
    ['not_started', 'Not started'],
    ['pending_review', 'Pending Review'],
  ])('plain label for %s', (status, label) => {
    expect(statusLabel(status)).toBe(label)
  })

  it('plain-labels raw badge children, preserves plain children', () => {
    const { rerender } = render(<StatusBadge status="PENDING">PENDING</StatusBadge>)
    expect(screen.getByText('Pending')).toBeInTheDocument()
    rerender(<StatusBadge status="open">open</StatusBadge>)
    expect(screen.getByText('Open')).toBeInTheDocument()
    rerender(<StatusBadge status="pending">Waiting for a decision</StatusBadge>)
    expect(screen.getByText('Waiting for a decision')).toBeInTheDocument()
    rerender(<StatusBadge status="read-only">Read-only</StatusBadge>)
    expect(screen.getByText('Read-only')).toBeInTheDocument()
  })
})

const tokensCss = readFileSync('src/styles/tokens.css', 'utf8')
const indexCss = readFileSync('src/styles/index.css', 'utf8')

function block(selector: string): Map<string, string> {
  const clean = tokensCss.replace(/\/\*[\s\S]*?\*\//g, '')
  const m = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 's').exec(clean)
  if (!m) throw new Error(`no ${selector} block`)
  const out = new Map<string, string>()
  for (const decl of m[1].split(';')) {
    const kv = /^\s*(--[\w-]+)\s*:\s*(.+?)\s*$/.exec(decl)
    if (kv) out.set(kv[1], kv[2])
  }
  return out
}

const modes = [
  ['light', block(':root')],
  ['dark', block('.dark')],
] as const

function hex(mode: Map<string, string>, name: string): string {
  const value = mode.get(`--${name}`)
  if (!value || !value.startsWith('#')) throw new Error(`--${name} is not a hex token: ${value}`)
  return value
}

function ratio(fg: string, bg: string): number {
  return contrastRatio(parseHex(fg), parseHex(bg))
}

describe('defects 13/14 — dark + disabled contrast', () => {
  it.each(modes)('%s badge text passes 4.5:1 on its tint over every surface', (_name, mode) => {
    const pairs: Array<[string, string]> = [
      ['accent', 'accent-text'],
      ['success', 'success-text'],
      ['warning', 'warning-text'],
      ['danger', 'danger-text'],
      ['info', 'info-text'],
    ]
    for (const surface of ['canvas', 'canvas-elevated', 'canvas-subtle']) {
      for (const [bgToken, textToken] of pairs) {
        const tint = toHex(compositeOver(parseHex(hex(mode, bgToken)), 0.1, parseHex(hex(mode, surface))))
        const r = ratio(hex(mode, textToken), tint)
        expect(r, `${textToken} on ${bgToken}/10 over ${surface} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(4.5)
      }
    }
    expect(statusBadgeVariants.success).toContain('text-success-text')
    expect(statusBadgeVariants.warning).toContain('text-warning-text')
    expect(statusBadgeVariants.info).toContain('text-info-text')
  })

  it.each(modes)('%s primary hover, muted and rail text pass 4.5:1', (_name, mode) => {
    expect(ratio('#ffffff', hex(mode, 'accent-deep'))).toBeGreaterThanOrEqual(4.5)
    for (const surface of ['canvas', 'canvas-elevated', 'canvas-subtle', 'accent-soft']) {
      expect(ratio(hex(mode, 'fg-muted'), hex(mode, surface)), `fg-muted/${surface}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(ratio(hex(mode, 'rail-muted'), hex(mode, 'sidebar'))).toBeGreaterThanOrEqual(4.5)
    expect(ratio(hex(mode, 'rail-muted'), hex(mode, 'rail-2'))).toBeGreaterThanOrEqual(4.5)
  })

  it.each(modes)('%s maps HeroUI semantic tokens onto the console tokens', (_name, mode) => {
    expect(mode.get('--muted')).toBe('var(--fg-muted)')
    expect(mode.get('--foreground')).toBe('var(--fg)')
    expect(mode.get('--background')).toBe('var(--canvas)')
    expect(mode.get('--surface')).toBe('var(--canvas-elevated)')
    expect(mode.get('--field-background')).toBe('var(--canvas-elevated)')
    expect(mode.get('--field-foreground')).toBe('var(--fg)')
    expect(mode.get('--field-placeholder')).toBe('var(--fg-muted)')
    expect(mode.get('--field-border')).toBe('var(--line-strong)')
    expect(mode.get('--field-border-width')).toBe('1px')
    expect(mode.get('--accent-soft-foreground')).toBe('var(--accent-text)')
    expect(mode.get('--danger-soft-foreground')).toBe('var(--danger-text)')
    expect(mode.get('--success-soft-foreground')).toBe('var(--success-text)')
    expect(mode.get('--warning-soft-foreground')).toBe('var(--warning-text)')
    expect(mode.get('--disabled-opacity')).toBe('1')
    expect(mode.has('--overlay')).toBe(false)
  })

  it('disabled controls stay opaque, readable and hoverable for their reason', () => {
    // HeroUI/React Aria mark disabled with data-/aria-disabled on
    // plain buttons, links, select triggers and list items — not
    // only native :disabled or an explicit role="button".
    for (const selector of [
      "button[data-disabled='true']",
      "button[aria-disabled='true']",
      "a[aria-disabled='true']",
      ".select__trigger[data-disabled='true']",
      ".list-box-item[data-disabled='true']",
    ]) {
      expect(indexCss).toContain(selector)
    }
    const disabledRule = indexCss.slice(indexCss.indexOf('Disabled controls stay readable'))
    expect(disabledRule).toMatch(/opacity:\s*1\s*!important/)
    expect(disabledRule).toMatch(/pointer-events:\s*auto\s*!important/)
    expect(disabledRule).toMatch(/cursor:\s*not-allowed\s*!important/)
    expect(disabledRule).toContain('color: var(--fg-muted) !important')
  })

  it('placeholder text uses the passing muted token in both themes', () => {
    expect(indexCss).toMatch(/\.select__value\[data-placeholder='true'\][\s\S]*?color:\s*var\(--fg-muted\)/)
    expect(indexCss).toMatch(/\.input::placeholder[\s\S]*?color:\s*var\(--fg-muted\)/)
  })
})
