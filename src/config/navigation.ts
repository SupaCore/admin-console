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
  // Master-redesign grouped IA (founder-approved grouped sidebar +
  // search). Every item is a real existing route; planned surfaces
  // (Payments, Compliance cases, Developer Portal) are not listed as
  // working pages — they stay labelled Planned where they are named.
  { label: 'Overview', href: '/', icon: HiOutlineSquares2X2, end: true, section: 'Overview' },
  { label: 'Institutions', href: '/institutions', icon: HiOutlineBuildingLibrary, section: 'Institutions' },
  { label: 'KYB / KYC', href: '/kyb', icon: HiOutlineShieldCheck, section: 'Institutions' },
  { label: 'Users & roles', href: '/users', icon: HiOutlineUsers, section: 'Identity' },
  { label: 'Approvals', href: '/approvals', icon: HiOutlineCheckCircle, section: 'Identity' },
  { label: 'Developer go-live', href: '/developer-go-live', icon: HiOutlineKey, section: 'Identity' },
  { label: 'Keys & certificates', href: '/security/keys', icon: HiOutlineKey, section: 'Identity' },
  { label: 'Assets', href: '/assets', icon: HiOutlineCircleStack, section: 'Assets' },
  { label: 'Issuer execution queue', href: '/issuer-execution-queue', icon: HiOutlineArrowPath, section: 'Assets' },
  { label: 'Reserves', href: '/treasury/reserves', icon: HiOutlineShieldCheck, section: 'Assets' },
  { label: 'Settlements', href: '/settlements', icon: HiOutlineArrowsRightLeft, section: 'Settlement' },
  { label: 'Ledger', href: '/ledger', icon: HiOutlineScale, section: 'Settlement' },
  { label: 'Ledger corrections', href: '/ledger/corrections', icon: HiOutlineDocumentText, section: 'Settlement' },
  { label: 'Corridors', href: '/corridors', icon: HiOutlineMap, section: 'Settlement' },
  { label: 'Reconciliation', href: '/reconciliation', icon: HiOutlineCircleStack, section: 'Settlement' },
  { label: 'Reconciliation runs', href: '/reconciliation/runs', icon: HiOutlineArrowPath, section: 'Settlement' },
  { label: 'Treasury', href: '/treasury', icon: HiOutlineBanknotes, section: 'Liquidity / FX' },
  { label: 'Fees & routing', href: '/pricing', icon: HiOutlineCurrencyDollar, section: 'Liquidity / FX' },
  { label: 'Compliance', href: '/compliance', icon: HiOutlineShieldCheck, section: 'Compliance' },
  { label: 'Policies & risk', href: '/policy', icon: HiOutlineClipboardDocumentList, section: 'Compliance' },
  { label: 'Rails', href: '/rails', icon: HiOutlineServerStack, section: 'Infrastructure' },
  { label: 'Network', href: '/network', icon: HiOutlineGlobeAlt, section: 'Infrastructure' },
  { label: 'Alerts', href: '/alerts', icon: HiOutlineBellAlert, section: 'Infrastructure' },
  { label: 'On-call', href: '/oncall', icon: HiOutlinePhoneArrowUpRight, section: 'Infrastructure' },
  { label: 'Events', href: '/events', icon: HiOutlineServerStack, section: 'Infrastructure' },
  { label: 'Health', href: '/health', icon: HiOutlineHeart, section: 'Infrastructure' },
  { label: 'Audit log', href: '/audit', icon: HiOutlineDocumentText, section: 'Governance' },
  { label: 'Reports', href: '/reports', icon: HiOutlineDocumentText, section: 'Governance' },
  { label: 'Configuration', href: '/config', icon: HiOutlineBolt, section: 'System' },
  { label: 'Settings', href: '/settings', icon: HiOutlineCog6Tooth, section: 'System' },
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

/** The single active nav item for a route: longest href wins, so
 * /ledger/corrections lights Ledger corrections only (never Ledger
 * as well) and /reconciliation/runs lights Runs only. Sidebar and
 * top tabs share this so they can never disagree. */
export function activeNavItem(items: NavItem[], pathname: string): NavItem | undefined {
  return items
    .filter(
      (item) =>
        item.href === pathname ||
        (item.href !== '/' && pathname.startsWith(`${item.href}/`)),
    )
    .sort((a, b) => b.href.length - a.href.length)[0]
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
  '/institutions/:id': 'Institution',
  '/kyb': 'KYB / KYC',
  '/kyb/:institutionId': 'KYB / KYC submission',
  '/approvals/:id': 'Approval',
  '/assets': 'Assets',
  '/issuer-execution-queue': 'Issuer execution queue',
  '/users': 'Users & roles',
  '/approvals': 'Approvals',
  '/developer-go-live': 'Developer go-live',
  '/developer-go-live/:requestId': 'Go-live request',
  '/developer-go-live/revocation-approvals': 'Key revocation approvals',
  '/developer-go-live/revocation-approvals/:approvalId': 'Revocation approval',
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
