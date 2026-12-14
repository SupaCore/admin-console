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
  HiOutlineUsers,
} from 'react-icons/hi2'

/**
 * Primary navigation, grouped for the collapsible sidebar.
 * Plain-language labels only — no backend or phase jargon, and no
 * Design System entry (removed in the Wave 1 shell redesign).
 * Detail routes are reached from list pages, not the sidebar.
 */
export type NavItem = {
  label: string
  href: string
  icon: IconType
  end?: boolean
  section: string
}

export const primaryNav: NavItem[] = [
  { label: 'Overview', href: '/', icon: HiOutlineSquares2X2, end: true, section: 'Core' },
  { label: 'Settlements', href: '/settlements', icon: HiOutlineArrowsRightLeft, section: 'Core' },
  { label: 'Ledger', href: '/ledger', icon: HiOutlineScale, section: 'Core' },
  { label: 'Ledger corrections', href: '/ledger/corrections', icon: HiOutlineDocumentText, section: 'Core' },
  { label: 'Rails', href: '/rails', icon: HiOutlineServerStack, section: 'Money movement' },
  { label: 'Corridors', href: '/corridors', icon: HiOutlineMap, section: 'Money movement' },
  { label: 'Network', href: '/network', icon: HiOutlineGlobeAlt, section: 'Money movement' },
  { label: 'Reconciliation', href: '/reconciliation', icon: HiOutlineCircleStack, section: 'Money movement' },
  { label: 'Reconciliation runs', href: '/reconciliation/runs', icon: HiOutlineArrowPath, section: 'Money movement' },
  { label: 'Treasury', href: '/treasury', icon: HiOutlineBanknotes, section: 'Money movement' },
  { label: 'Reserves', href: '/treasury/reserves', icon: HiOutlineShieldCheck, section: 'Money movement' },
  { label: 'Fees & routing', href: '/pricing', icon: HiOutlineCurrencyDollar, section: 'Fees, policies & risk' },
  { label: 'Policies & risk', href: '/policy', icon: HiOutlineClipboardDocumentList, section: 'Fees, policies & risk' },
  { label: 'Institutions', href: '/institutions', icon: HiOutlineBuildingLibrary, section: 'Oversight' },
  { label: 'Assets', href: '/assets', icon: HiOutlineCircleStack, section: 'Oversight' },
  { label: 'Compliance', href: '/compliance', icon: HiOutlineShieldCheck, section: 'Oversight' },
  { label: 'Approvals', href: '/approvals', icon: HiOutlineCheckCircle, section: 'Oversight' },
  { label: 'Alerts', href: '/alerts', icon: HiOutlineBellAlert, section: 'Oversight' },
  { label: 'On-call', href: '/oncall', icon: HiOutlinePhoneArrowUpRight, section: 'Oversight' },
  { label: 'Audit log', href: '/audit', icon: HiOutlineDocumentText, section: 'Oversight' },
  { label: 'Users & roles', href: '/users', icon: HiOutlineUsers, section: 'Platform' },
  { label: 'Keys & certificates', href: '/security/keys', icon: HiOutlineKey, section: 'Platform' },
  { label: 'Health', href: '/health', icon: HiOutlineHeart, section: 'Platform' },
  { label: 'Reports', href: '/reports', icon: HiOutlineDocumentText, section: 'Platform' },
  { label: 'Events', href: '/events', icon: HiOutlineServerStack, section: 'Platform' },
  { label: 'Configuration', href: '/config', icon: HiOutlineBolt, section: 'Platform' },
  { label: 'Settings', href: '/settings', icon: HiOutlineCog6Tooth, section: 'Console' },
]

/** Nav grouped by section, in sidebar order. */
export function groupedNav(items: NavItem[]): Array<{ section: string; items: NavItem[] }> {
  const groups: Array<{ section: string; items: NavItem[] }> = []
  for (const item of items) {
    const group = groups.find((g) => g.section === item.section)
    if (group) group.items.push(item)
    else groups.push({ section: item.section, items: [item] })
  }
  return groups
}

/** Header context (detail routes included). Page h1 remains authoritative. */
export const routeTitles: Record<string, string> = {
  '/': 'Overview',
  '/settlements': 'Settlements',
  '/settlements/:id': 'Settlement detail',
  '/ledger': 'Ledger',
  '/ledger/journals/:id': 'Journal detail',
  '/ledger/corrections': 'Ledger corrections',
  '/rails': 'Rails',
  '/rails/:rail': 'Rail detail',
  '/reconciliation': 'Reconciliation',
  '/reconciliation/runs': 'Reconciliation runs',
  '/treasury': 'Treasury',
  '/treasury/reserves': 'Reserves',
  '/pricing': 'Fees & routing',
  '/policy': 'Policies & risk',
  '/compliance': 'Compliance',
  '/institutions': 'Institutions',
  '/assets': 'Assets',
  '/users': 'Users & roles',
  '/approvals': 'Approvals',
  '/audit': 'Audit log',
  '/alerts': 'Alerts',
  '/oncall': 'On-call',
  '/health': 'Health',
  '/reports': 'Reports',
  '/config': 'Configuration',
  '/security/keys': 'Keys & certificates',
  '/events': 'Events',
  '/network': 'Network',
  '/corridors': 'Corridors',
  '/settings': 'Settings',
}
