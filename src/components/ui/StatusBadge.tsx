import { cn } from '../../lib/cn'
import { statusBadgeVariants, type StatusBadgeVariant } from '../../lib/variants'
import { canonicalLabel, NOT_LIVE_LABEL, plainLabel } from '../../lib/labels'

/**
 * Semantic status pills (Wave 1): green success, amber pending or
 * warning, red failed or blocked, blue info, purple brand/planned.
 * The pill always carries text — meaning is never colour alone.
 *
 * A known state never falls through to neutral: the map covers
 * every status vocabulary the console actually receives
 * (settlements, KYB lifecycle, issuer queue, alerts/on-call,
 * audit outcomes, health, entitlements, reconciliation), and
 * keys are normalised first — " pending ", "rotation-due",
 * "KYB approved" and "pendingKyb" are the same states as their
 * snake-case forms, not unknown ones. Neutral is only for a
 * status this console genuinely does not know.
 */
const STATUS_MAP: Record<string, StatusBadgeVariant> = {
  confirmed: 'success',
  matched: 'success',
  variance: 'danger',
  runs_with_differences: 'danger',
  completed: 'success',
  success: 'success',
  succeeded: 'success',
  executed: 'success',
  delivered: 'success',
  fulfilled: 'success',
  minted: 'success',
  redeemed: 'success',
  up: 'success',
  ok: 'success',
  live: 'success',
  healthy: 'success',
  active: 'success',
  approved: 'success',
  kyb_approved: 'success',
  issuer_approved: 'success',
  entitled: 'success',
  production_access_granted: 'success',
  unlocked: 'success',
  production_keys_unlocked: 'success',
  onboarded: 'success',
  balanced: 'success',
  current: 'success',
  exists: 'success',
  vendor_live: 'success',
  unfrozen: 'success',
  waiting: 'warning',
  additional_info: 'warning',
  additional_info_required: 'warning',
  information_requested: 'warning',
  more_information_needed: 'warning',
  under_review: 'warning',
  in_review: 'warning',
  pending_review: 'warning',
  waiting_for_a_decision: 'warning',
  waiting_for_review: 'warning',
  waiting_for_approval: 'warning',
  pending_approval: 'warning',
  info_requested: 'warning',
  changes_requested: 'warning',
  edd: 'warning',
  edd_required: 'warning',
  enhanced_due_diligence: 'warning',
  extra_checks_needed_edd: 'warning',
  issuer_pending: 'warning',
  submitted: 'warning',
  created: 'warning',
  queued: 'warning',
  retrying: 'warning',
  in_progress: 'warning',
  held: 'warning',
  on_hold: 'warning',
  locked: 'warning',
  production_keys_locked: 'warning',
  expiring: 'warning',
  duplicate: 'warning',
  partial: 'warning',
  partially_completed: 'warning',
  returned: 'warning',
  unverified: 'warning',
  unavailable: 'warning',
  not_configured: 'warning',
  not_found: 'warning',
  approved_sync_failed: 'danger',
  resolved: 'success',
  accepted: 'info',
  claimed: 'info',
  explained: 'info',
  timing_difference: 'info',
  fee_difference: 'info',
  sent: 'info',
  notified: 'info',
  sandbox: 'info',
  testnet: 'info',
  uat: 'info',
  testing_uat: 'info',
  local: 'info',
  planned: 'accent',
  planned_not_activated: 'accent',
  not_activated: 'accent',
  under_development: 'accent',
  not_started: 'accent',
  not_onboarded: 'accent',
  none: 'accent',
  no_production_access_yet: 'accent',
  draft: 'accent',
  superseded: 'accent',
  suppressed: 'accent',
  empty: 'accent',
  configured: 'info',
  set_up_not_activated: 'info',
  connected: 'info',
  connected_not_activated: 'info',
  verified: 'info',
  checked_not_activated: 'info',
  deprecated: 'warning',
  retired: 'accent',
  pending: 'warning',
  awaiting: 'warning',
  warning: 'warning',
  major: 'warning',
  minor: 'info',
  p1: 'danger',
  p2: 'warning',
  p3: 'info',
  paused: 'warning',
  suspended: 'warning',
  degraded: 'warning',
  open: 'warning',
  high: 'warning',
  medium: 'warning',
  reversed: 'warning',
  failed: 'danger',
  critical: 'danger',
  danger: 'danger',
  down: 'danger',
  unhealthy: 'danger',
  blocked: 'danger',
  blocked_by_go_live_checks: 'danger',
  go_live_gated: 'danger',
  rejected: 'danger',
  revoked: 'danger',
  production_access_revoked: 'danger',
  expired: 'danger',
  overdue: 'danger',
  ack_overdue: 'danger',
  dead: 'danger',
  dead_letter: 'danger',
  dead_lettered: 'danger',
  firing: 'danger',
  escalated: 'danger',
  escalation: 'danger',
  denied: 'danger',
  error: 'danger',
  forbidden: 'danger',
  unauthorized: 'danger',
  service_unavailable: 'danger',
  disconnected: 'danger',
  disputed: 'danger',
  charged_back: 'danger',
  cancelled: 'accent',
  canceled: 'accent',
  unknown: 'warning',
  not_reported: 'warning',
  status_not_reported: 'warning',
  not_deployed: 'info',
  not_deployed_in_staging: 'info',
  inactive: 'info',
  low: 'info',
  closed: 'accent',
  registered: 'success',
  deregistered: 'danger',
  frozen: 'warning',
  disabled: 'danger',
  enabled: 'success',
  acknowledged: 'info',
  acked: 'info',
  rotation_due: 'warning',
  rotated: 'success',
  sufficient: 'success',
  posted: 'success',
  settled: 'success',
  processing: 'warning',
  initiated: 'warning',
  insufficient: 'danger',
  refunded: 'info',
  burned: 'accent',
  // Roles render through the same pill (Users): a known role is
  // information, not an unknown status.
  admin: 'info',
  operator: 'info',
  auditor: 'info',
  compliance: 'info',
  treasury: 'info',
  read_only: 'info',
  ops: 'info',
}

/**
 * One key for every spelling of a state: trim, split camelCase,
 * and fold spaces / hyphens / punctuation to underscores.
 * " pending ", "pending-kyb", "Pending KYB" and "pendingKyb"
 * all become "pending_kyb"-family keys instead of missing the
 * map and rendering neutral.
 */
function statusKey(status: string): string {
  return status
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function statusVariantFor(status: string): StatusBadgeVariant {
  const key = statusKey(status)
  if (!key) return 'neutral'
  const direct = STATUS_MAP[key]
  if (direct) return direct
  // Compound states take the colour of their deciding word,
  // wherever it sits: ISSUER_PENDING is pending, a *_FAILED
  // sync is failed even though it starts with "approved".
  const suffix = key.split('_').at(-1) ?? ''
  const bySuffix: Record<string, StatusBadgeVariant> = {
    pending: 'warning',
    approved: 'success',
    failed: 'danger',
    rejected: 'danger',
    revoked: 'danger',
    expired: 'danger',
    overdue: 'danger',
    due: 'warning',
    required: 'warning',
    requested: 'warning',
    review: 'warning',
    gated: 'danger',
    locked: 'warning',
    unlocked: 'success',
    suspended: 'warning',
    active: 'success',
  }
  if (bySuffix[suffix]) return bySuffix[suffix]
  const head = key.split('_')[0]
  if (head === 'in') return 'warning'
  return STATUS_MAP[head] ?? 'neutral'
}

/** Human status label: PENDING_KYB → "Pending KYB", never "Pending Kyb". */
const PLAIN_LIFECYCLE: Record<string, string> = {
  PLANNED: NOT_LIVE_LABEL,
  NOT_ACTIVATED: NOT_LIVE_LABEL,
  UNDER_DEVELOPMENT: NOT_LIVE_LABEL,
  KYB_APPROVED: 'KYB approved',
  PENDING_KYB: 'Pending KYB',
  CHANGES_REQUESTED: 'More information needed',
  INFO_REQUESTED: 'More information needed',
  ADDITIONAL_INFO: 'More information needed',
  ADDITIONAL_INFO_REQUIRED: 'More information needed',
  INFORMATION_REQUESTED: 'More information needed',
  EDD_REQUIRED: 'Extra checks needed (EDD)',
  ENHANCED_DUE_DILIGENCE: 'Extra checks needed (EDD)',
  APPROVED_SYNC_FAILED: 'KYB approved — sync failed',
  NOT_DEPLOYED: 'Not deployed in staging',
  NOT_STARTED: 'Not started',
  NOT_ONBOARDED: 'Not started',
  NOT_CONFIGURED: 'Not set up yet',
  ACK_OVERDUE: 'Acknowledgement overdue',
  DEAD: 'Dead-lettered',
  DEAD_LETTER: 'Dead-lettered',
  GO_LIVE_GATED: 'Blocked by go-live checks',
  OK: 'OK',
  UAT: 'Testing (UAT)',
}
export function statusLabel(status: string): string {
  const plain = PLAIN_LIFECYCLE[statusKey(status).toUpperCase()]
  if (plain) return plain
  if (status.trim().toLowerCase() === 'unknown') return 'Not reported'
  // Shouting snake-case (ROTATION_DUE, ACTIVE) is a status, not a
  // code: lower it first so canonical casing title-cases words
  // instead of keeping short all-caps words (Rotation DUE).
  // Acronyms/assets still resolve via canonicalLabel's maps.
  const text = status.trim()
  return canonicalLabel(/^[A-Z0-9_\s-]+$/.test(text) ? text.toLowerCase() : text)
}

/**
 * A raw backend token passed as children ("PENDING", "open",
 * "pending_review") gets the plain label; a plain phrase the
 * call site chose ("Waiting for a decision", "Read-only",
 * "25 waiting · all pending") is shown verbatim.
 */
function plainChildren(children: React.ReactNode): React.ReactNode {
  if (typeof children !== 'string') return children
  const text = children.trim()
  const raw =
    /^[A-Z0-9]+(?:[_-][A-Z0-9]+)*$/.test(text) ||
    /^[a-z0-9]+(?:[_-][a-z0-9]+)+$/.test(text) ||
    /^[a-z]+$/.test(text) ||
    /^[a-z]+(?:[A-Z][a-z]+)+$/.test(text)
  if (raw) return statusLabel(text)
  // An all-lowercase phrase is a raw label too, not a chosen
  // wording: sentence-case it (acronyms kept). A phrase with
  // capitals/digits/symbols was chosen by the call site: verbatim.
  return /^[a-z][a-z\s-]*$/.test(text) ? plainLabel(text) : children
}

export function StatusBadge({
  status,
  variant,
  className,
  children,
}: {
  status?: string
  variant?: StatusBadgeVariant
  className?: string
  children?: React.ReactNode
}) {
  const resolved =
    variant ??
    (status?.trim()
      ? statusVariantFor(status)
      : typeof children === 'string' && children.trim()
        ? statusVariantFor(children)
        : 'neutral')
  // Meaningful status only gets a pill (success / warning /
  // danger). Roles, categories, planned/sandbox and other
  // informational labels are plain text with a dot — no
  // decorative badge, label and count unchanged.
  const meaningful = resolved === 'success' || resolved === 'warning' || resolved === 'danger'
  return (
    <span
      className={cn(
        'inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap text-caption leading-tight',
        meaningful
          ? 'rounded-full border px-2 py-0.5 font-semibold'
          : 'font-medium',
        statusBadgeVariants[resolved],
        !meaningful && 'border-0',
        className,
      )}
    >
      <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
      {children !== undefined && children !== null
        ? plainChildren(children)
        : status?.trim()
          ? statusLabel(status)
          : 'Not reported'}
    </span>
  )
}
