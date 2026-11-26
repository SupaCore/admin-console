import type { ReactNode } from 'react'

/** Named layout slots for dashboard shells. */
export type DashboardSlots = {
  sidebar?: ReactNode
  header?: ReactNode
  main?: ReactNode
}

export function pickSlot(slots: DashboardSlots, key: keyof DashboardSlots, fallback: ReactNode) {
  return slots[key] ?? fallback
}