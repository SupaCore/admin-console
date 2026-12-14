import type { IconType } from 'react-icons'
import {
  HiOutlineArrowsRightLeft,
  HiOutlineArrowPath,
  HiOutlineBanknotes,
  HiOutlineBellAlert,
  HiOutlineBolt,
  HiOutlineBuildingLibrary,
  HiOutlineCheckCircle,
  HiOutlineCircleStack,
  HiOutlineClipboardDocumentList,
  HiOutlineCog6Tooth,
  HiOutlineCurrencyDollar,
  HiOutlineDocumentText,
  HiOutlineGlobeAlt,
  HiOutlineHeart,
  HiOutlineKey,
  HiOutlineMap,
  HiOutlinePhoneArrowUpRight,
  HiOutlineScale,
  HiOutlineServerStack,
  HiOutlineShieldCheck,
  HiOutlineSquares2X2,
  HiOutlineSwatch,
  HiOutlineUsers,
} from 'react-icons/hi2'

/**
 * Primary navigation — Admin sections A1–A26.
 * Detail routes are reached from list pages, not the sidebar.
 */
export type NavItem = {
  label: string
  href: string
  icon: IconType
  end?: boolean
  section?: string
}

export const primaryNav: NavItem[] = [
  { label: 'Overview', href: '/', icon: HiOutlineSquares2X2, end: true, section: 'Core' },
  { label: 'Settlements', href: '/settlements', icon: HiOutlineArrowsRightLeft, section: 'Core' },
  { label: 'Ledger', href: '/ledger', icon: HiOutlineScale, section: 'Core' },
  { label: 'Ledger corrections', href: '/ledger/corrections', icon: HiOutlineDocumentText, section: 'Core' },
  { label: 'Rails & corridors', href: '/rails', icon: HiOutlineServerStack, section: 'Money movement' },
  { label: 'Reconciliation', href: '/reconciliation', icon: HiOutlineCircleStack, section: 'Money movement' },
  { label: 'Reconciliation runs', href: '/reconciliation/runs', icon: HiOutlineArrowPath, section: 'Money movement' },
  { label: 'Treasury & liquidity', href: '/treasury', icon: HiOutlineBanknotes, section: 'Money movement' },
  { label: 'Reserves', href: '/treasury/reserves', icon: HiOutlineShieldCheck, section: 'Money movement' },
  { label: 'FX, fees & routing', href: '/pricing', icon: HiOutlineCurrencyDollar, section: 'Pricing & policy' },
  { label: 'Policy & limits', href: '/policy', icon: HiOutlineClipboardDocumentList, section: 'Pricing & policy' },
  { label: 'Compliance', href: '/compliance', icon: HiOutlineShieldCheck, section: 'Oversight' },
  { label: 'Institutions', href: '/institutions', icon: HiOutlineBuildingLibrary, section: 'Oversight' },
  { label: 'Assets', href: '/assets', icon: HiOutlineCircleStack, section: 'Oversight' },
  { label: 'Users & RBAC', href: '/users', icon: HiOutlineUsers, section: 'Oversight' },
  { label: 'Approvals', href: '/approvals', icon: HiOutlineCheckCircle, section: 'Oversight' },
  { label: 'Audit trail', href: '/audit', icon: HiOutlineDocumentText, section: 'Oversight' },
  { label: 'Alerts & incidents', href: '/alerts', icon: HiOutlineBellAlert, section: 'Oversight' },
  { label: 'On-call escalation', href: '/oncall', icon: HiOutlinePhoneArrowUpRight, section: 'Oversight' },
  { label: 'System health', href: '/health', icon: HiOutlineHeart, section: 'Platform' },
  { label: 'Reports', href: '/reports', icon: HiOutlineDocumentText, section: 'Platform' },
  { label: 'Config & kill-switch', href: '/config', icon: HiOutlineBolt, section: 'Platform' },
  { label: 'Keys & certificates', href: '/security/keys', icon: HiOutlineKey, section: 'Platform' },
  { label: 'Events & outbox', href: '/events', icon: HiOutlineServerStack, section: 'Platform' },
  { label: 'Network & integrations', href: '/network', icon: HiOutlineGlobeAlt, section: 'Network' },
  { label: 'Corridor registry', href: '/corridors', icon: HiOutlineMap, section: 'Network' },
  { label: 'Design system', href: '/_ui', icon: HiOutlineSwatch, section: 'Console' },
  { label: 'Settings', href: '/settings', icon: HiOutlineCog6Tooth, section: 'Console' },
]

/** Header breadcrumb context (detail routes included). Page h1 remains authoritative. */
export const routeTitles: Record<string, string> = {
  '/': 'Overview',
  '/settlements': 'Settlements',
  '/settlements/:id': 'Settlement detail',
  '/ledger': 'Ledger',
  '/ledger/journals/:id': 'Journal detail',
  '/ledger/corrections': 'Ledger corrections',
  '/rails': 'Rails & corridors',
  '/rails/:rail': 'Rail controls',
  '/reconciliation': 'Reconciliation',
  '/reconciliation/runs': 'Reconciliation runs',
  '/treasury': 'Treasury & liquidity',
  '/treasury/reserves': 'Reserves',
  '/pricing': 'FX, fees & routing',
  '/policy': 'Policy & limits',
  '/compliance': 'Compliance',
  '/institutions': 'Institutions',
  '/assets': 'Assets',
  '/users': 'Users & RBAC',
  '/approvals': 'Approvals',
  '/audit': 'Audit trail',
  '/alerts': 'Alerts & incidents',
  '/oncall': 'On-call escalation',
  '/health': 'System health',
  '/reports': 'Reports',
  '/config': 'Configuration',
  '/security/keys': 'Keys & certificates',
  '/events': 'Events & outbox',
  '/network': 'Network & integrations',
  '/corridors': 'Corridor registry',
  '/settings': 'Settings',
  '/_ui': 'Design system',
}
