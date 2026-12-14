/** Shared variant maps for layout and marketing-adjacent primitives. */
export const statusBadgeVariants = {
  neutral: 'bg-canvas-subtle text-fg-muted border-line',
  success: 'bg-success/10 text-success border-success/30',
  warning: 'bg-warning/10 text-warning border-warning/30',
  danger: 'bg-danger/10 text-danger-text border-danger/30',
  info: 'bg-info/10 text-info border-info/30',
  accent: 'bg-accent/10 text-accent-text border-accent/30',
} as const

export type StatusBadgeVariant = keyof typeof statusBadgeVariants