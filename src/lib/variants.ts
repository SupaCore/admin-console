/** Shared variant maps for layout and marketing-adjacent primitives. */
export const statusBadgeVariants = {
  // Text uses the *-text tokens, not the fill tokens: badge text
  // sits on a 10% tint of the fill over canvas / elevated / subtle
  // (table-row hover), where the light success/warning/info fills
  // themselves fall below 4.5:1. The *-text tokens pass on all
  // three surfaces in both themes (rewalk23-a contrast audit).
  neutral: 'bg-transparent text-fg-muted border-line-strong',
  success: 'bg-transparent text-success-text border-success/40',
  warning: 'bg-transparent text-warning-text border-warning/40',
  danger: 'bg-transparent text-danger-text border-danger/40',
  info: 'bg-transparent text-info-text border-line-strong',
  accent: 'bg-transparent text-accent-text border-accent/40',
} as const

export type StatusBadgeVariant = keyof typeof statusBadgeVariants
