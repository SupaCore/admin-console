/** Shared variant maps for layout and marketing-adjacent primitives. */
export const statusBadgeVariants = {
  // Text uses the *-text tokens, not the fill tokens: badge text
  // sits on a 10% tint of the fill over canvas / elevated / subtle
  // (table-row hover), where the light success/warning/info fills
  // themselves fall below 4.5:1. The *-text tokens pass on all
  // three surfaces in both themes (rewalk23-a contrast audit).
  neutral: 'bg-accent/10 text-accent-text border-accent/30',
  success: 'bg-success/10 text-success-text border-success/30',
  warning: 'bg-warning/10 text-warning-text border-warning/30',
  danger: 'bg-danger/10 text-danger-text border-danger/30',
  info: 'bg-info/10 text-info-text border-info/30',
  accent: 'bg-accent/10 text-accent-text border-accent/30',
} as const

export type StatusBadgeVariant = keyof typeof statusBadgeVariants
