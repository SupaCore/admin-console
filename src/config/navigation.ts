import type { IconType } from 'react-icons'
import {
  HiOutlineCog6Tooth,
  HiOutlineServerStack,
  HiOutlineSquares2X2,
  HiOutlineSwatch,
  HiOutlineUsers,
} from 'react-icons/hi2'

export type NavItem = {
  label: string
  href: string
  icon: IconType
  end?: boolean
}

export const primaryNav: NavItem[] = [
  { label: 'Overview', href: '/', icon: HiOutlineSquares2X2, end: true },
  { label: 'Tenants', href: '/tenants', icon: HiOutlineUsers },
  { label: 'Operations', href: '/operations', icon: HiOutlineServerStack },
  { label: 'Design system', href: '/_ui', icon: HiOutlineSwatch },
  { label: 'Settings', href: '/settings', icon: HiOutlineCog6Tooth },
]