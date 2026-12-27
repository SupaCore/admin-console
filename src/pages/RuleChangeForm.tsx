import { useMemo, useState } from 'react'
import { Button, Input, ListBox, Select } from '@heroui/react'
import { DataStateView, DiffView, type DataState, LedgerSection, Modal } from '../components/ui'
import { MoneyInput } from '../components/forms/MoneyInput'
import { RoleGate } from '../auth/session-context'
import {
  createChangeRequest,
  newIdempotencyKey,
  type ChangeRequestKind,
  type FeeSchedule,
  type InstitutionSummary,
  type PolicyRule,
  type RiskLimit,
  type RoutingRule,
} from '../api'
import {
  formatMinor,
  majorTextFromMinor,
  parseMajorToMinor,
  parsePercentToBps,
  percentTextFromBps,
} from '../lib/money'
import { diffFields, type DiffField } from '../lib/diff'
import { InstitutionPicker } from './ruleSections'

/**
 * Structured rule-change forms (Wave 2): Policies, Fees, Routing, Risk.
 *
 * Plain fields only — no raw JSON, no minor units. Money is typed in
 * normal amounts (10.50) and converted behind the scenes, including
 * zero-decimal (JPY) and three-decimal (KWD) currencies. Review shows
 * a plain diff (Now → Proposed); a different checker must approve
 * before anything changes live. Filing never edits a live rule.
 */

export type RuleFormKind = 'policy' | 'fee' | 'routing' | 'limit'

const KIND_TITLES: Record<RuleFormKind, string> = {
  policy: 'Policy',
  fee: 'Fee',
  routing: 'Routing',
  limit: 'Risk limit',
}

const TARGET_TYPES: Record<RuleFormKind, string> = {
  policy: 'policy',
  fee: 'fee-schedule',
  routing: 'routing-rule',
  limit: 'institution',
}

type Props = {
  kinds: RuleFormKind[]
  defaultKind: RuleFormKind
  institutions?: InstitutionSummary[]
  institutionId?: string
  onInstitutionChange?: (id: string) => void
  fees?: FeeSchedule[]
  routing?: RoutingRule[]
  policies?: PolicyRule[]
  riskLimits?: RiskLimit[]
  onSubmitted: () => void
  /** Wave C: Policy/Fees file changes in a multi-step modal (Details → Review). */
  presentation?: 'section' | 'modal'
  triggerLabel?: string
}

function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string
  hint?: string
  required?: boolean
  children: React.ReactNode
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      <span>
        {label}
        {required ? <span aria-hidden className="text-danger-text"> *</span> : null}
      </span>
      {children}
      {hint ? <span className="text-xs">{hint}</span> : null}
    </label>
  )
}

function Choice({
  label,
  value,
  onChange,
  options,
  required,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  options: Array<{ id: string; label: string }>
  required?: boolean
}) {
  return (
    <Field label={label} required={required}>
      <Select
        aria-label={label}
        selectedKey={value}
        onSelectionChange={(key) => {
          if (key != null) onChange(String(key))
        }}
      >
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox>
            {(required && !options.some((o) => o.id === '')
              ? [{ id: '', label: 'Choose…' }, ...options]
              : options
            ).map((option) => (
              <ListBox.Item key={option.id} id={option.id} textValue={option.label}>
                {option.label}
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </Field>
  )
}

export default function RuleChangeForm(props: Props) {
  const [kind, setKind] = useState<RuleFormKind>(props.defaultKind)
  const [targetId, setTargetId] = useState('')
  const [reason, setReason] = useState('')
  const [effectiveDate, setEffectiveDate] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const [formState, setFormState] = useState<DataState | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [modalOpen, setModalOpen] = useState(false)

  // Shared / fee fields
  const [currency, setCurrency] = useState('')
  const [feeType, setFeeType] = useState('')
  const [ratePercent, setRatePercent] = useState('')
  const [minFee, setMinFee] = useState('')
  const [capFee, setCapFee] = useState('')
  const [tierThreshold, setTierThreshold] = useState('')
  const [tierRatePercent, setTierRatePercent] = useState('')
  const [corridor, setCorridor] = useState('')
  const [asset, setAsset] = useState('')
  // Policy fields
  const [policyStatus, setPolicyStatus] = useState('')
  const [scope, setScope] = useState('')
  const [maxAmount, setMaxAmount] = useState('')
  const [minAmount, setMinAmount] = useState('')
  // Routing fields
  const [routeName, setRouteName] = useState('')
  const [rail, setRail] = useState('')
  const [priority, setPriority] = useState('')
  const [conditionKind, setConditionKind] = useState('')
  const [conditionAmount, setConditionAmount] = useState('')
  const [routeAction, setRouteAction] = useState('')
  // Risk fields
  const [maxExposure, setMaxExposure] = useState('')

  const institutions = props.institutions ?? []
  const institutionId = props.institutionId ?? ''

  const current = useMemo<Record<string, unknown> | null>(() => {
    if (kind === 'fee') {
      const fee = (props.fees ?? []).find((f) => (f.id ?? f.scheduleId) === targetId)
      return fee ? { ...fee } : null
    }
    if (kind === 'routing') {
      const rule = (props.routing ?? []).find((r) => (r.ruleId ?? r.id ?? r.name) === targetId)
      return rule ? { ...rule } : null
    }
    if (kind === 'policy') {
      const policy = (props.policies ?? []).find(
        (p) => (p.id ?? p.policyId ?? p.ruleId ?? p.name) === targetId,
      )
      if (!policy) return null
      const limit = policy.limits?.[0]
      return {
        status: policy.status,
        currency: limit?.currency,
        maxAmountMinor: limit?.maxAmountMinor,
        minAmountMinor: limit?.minAmountMinor,
        scope: limit?.scope,
      }
    }
    const limit = (props.riskLimits ?? []).find(
      (l) => l.institutionId === (targetId || institutionId) && l.currency === currency,
    )
    return limit
      ? { currency: limit.currency, maxExposure: limit.maxExposure ?? limit.maxAmountMinor }
      : null
  }, [kind, targetId, currency, institutionId, props.fees, props.routing, props.policies, props.riskLimits])

  function build(): { proposed: Record<string, unknown>; fields: DiffField[] } | { error: string } {
    const cur = currency.trim().toUpperCase()
    if (!/^[A-Z]{3}$/.test(cur)) return { error: 'Enter a 3-letter currency, for example USD, NGN or JPY.' }
    const money = (label: string, text: string, required = false): number | undefined | { error: string } => {
      if (!text.trim()) return required ? { error: `${label} is required.` } : undefined
      const minor = parseMajorToMinor(text, cur)
      if (minor === null) {
        return {
          error: `${label}: enter a normal amount in ${cur}, for example ${cur === 'JPY' ? '500' : '10.50'}. Do not enter minor units.`,
        }
      }
      return minor
    }
    const moneyField = (key: string, label: string): DiffField => ({
      key,
      label,
      format: (v) => formatMinor(Number(v), cur) ?? String(v),
    })

    if (kind === 'fee') {
      if (!feeType) return { error: 'Choose a fee type.' }
      const rateBps = parsePercentToBps(ratePercent)
      if (rateBps === null) return { error: 'Fee rate: enter a percentage above zero, for example 0.25 for 0.25%.' }
      const min = money('Lowest fee', minFee)
      const cap = money('Highest fee', capFee)
      const tier = money('Tier starts above', tierThreshold)
      for (const v of [min, cap, tier]) if (v && typeof v === 'object') return v
      if (typeof cap === 'number' && typeof min === 'number' && cap < min) {
        return { error: 'Highest fee must be at least the lowest fee.' }
      }
      let tierRateBps: number | undefined
      if (tierThreshold.trim() || tierRatePercent.trim()) {
        if (!tierThreshold.trim() || !tierRatePercent.trim()) {
          return { error: 'Tier needs both the amount it starts above and the tier rate.' }
        }
        tierRateBps = parsePercentToBps(tierRatePercent) ?? undefined
        if (tierRateBps === undefined) return { error: 'Tier rate: enter a percentage above zero.' }
      }
      return {
        proposed: {
          institutionId: institutionId || undefined,
          feeType,
          rateBps,
          minFee: min,
          capFee: cap,
          tierThreshold: tier,
          tierRateBps,
          currency: cur,
          corridor: corridor.trim() || undefined,
          asset: asset.trim() || undefined,
        },
        fields: [
          { key: 'feeType', label: 'Fee type' },
          { key: 'rateBps', label: 'Fee rate', format: (v) => `${percentTextFromBps(Number(v))}%` },
          moneyField('minFee', 'Lowest fee'),
          moneyField('capFee', 'Highest fee'),
          moneyField('tierThreshold', 'Tier starts above'),
          { key: 'tierRateBps', label: 'Tier fee rate', format: (v) => `${percentTextFromBps(Number(v))}%` },
          { key: 'currency', label: 'Currency' },
          { key: 'corridor', label: 'Corridor' },
          { key: 'asset', label: 'Asset' },
        ],
      }
    }

    if (kind === 'limit') {
      const max = money('Highest exposure', maxExposure, true)
      if (max && typeof max === 'object') return max
      if (max === 0) return { error: 'Highest exposure must be above zero.' }
      return {
        proposed: { institutionId: targetId || institutionId, currency: cur, maxExposure: max },
        fields: [{ key: 'currency', label: 'Currency' }, moneyField('maxExposure', 'Highest exposure')],
      }
    }

    if (kind === 'policy') {
      if (!policyStatus) return { error: 'Choose the policy status.' }
      if (!scope) return { error: 'Choose what the policy applies to.' }
      const max = money('Highest amount', maxAmount)
      const min = money('Lowest amount', minAmount)
      for (const v of [max, min]) if (v && typeof v === 'object') return v
      if (typeof max === 'number' && typeof min === 'number' && max < min) {
        return { error: 'Highest amount must be at least the lowest amount.' }
      }
      return {
        proposed: {
          status: policyStatus,
          currency: cur,
          scope,
          maxAmountMinor: max,
          minAmountMinor: min,
          limits: [
            {
              scope,
              currency: cur,
              maxAmountMinor: max,
              minAmountMinor: min,
              corridor: corridor.trim() || undefined,
            },
          ],
        },
        fields: [
          { key: 'status', label: 'Status' },
          { key: 'scope', label: 'Applies to' },
          { key: 'currency', label: 'Currency' },
          moneyField('maxAmountMinor', 'Highest amount'),
          moneyField('minAmountMinor', 'Lowest amount'),
        ],
      }
    }

    // Routing
    if (!conditionKind) return { error: 'Choose when this route applies.' }
    if (!routeAction) return { error: 'Choose what happens on this route.' }
    const prio = Number(priority)
    if (!Number.isInteger(prio) || prio < 1) return { error: 'Priority must be a whole number from 1 (tried first).' }
    if (!rail.trim()) return { error: 'Rail / provider is required.' }
    let condition = 'Always'
    if (conditionKind !== 'always') {
      const amount = money('Condition amount', conditionAmount, true)
      if (amount && typeof amount === 'object') return amount
      condition = `${conditionKind === 'above' ? 'Amount above' : 'Amount below'} ${formatMinor(amount as number, cur)}`
    }
    const actionLabel =
      routeAction === 'use-rail'
        ? `Use ${rail.trim()}`
        : routeAction === 'fallback'
          ? `Fall back to ${rail.trim()}`
          : 'Pause this route'
    return {
      proposed: {
        name: routeName.trim() || undefined,
        corridor: corridor.trim() || undefined,
        rail: rail.trim(),
        priority: prio,
        condition,
        action: actionLabel,
        currency: cur,
      },
      fields: [
        { key: 'name', label: 'Route name' },
        { key: 'corridor', label: 'Corridor' },
        { key: 'rail', label: 'Rail / provider' },
        { key: 'priority', label: 'Priority (1 is tried first)' },
        { key: 'condition', label: 'When it applies' },
        { key: 'action', label: 'What happens' },
      ],
    }
  }

  const built = reviewing ? build() : null
  const diff =
    built && !('error' in built) ? diffFields(current, built.proposed, built.fields) : []

  function review() {
    setResult(null)
    const effectiveTarget = kind === 'limit' ? targetId || institutionId : targetId
    if (!effectiveTarget.trim()) {
      setFormState({
        status: 'error',
        message:
          kind === 'limit'
            ? 'Pick the institution this risk limit is for.'
            : `Pick or name the ${KIND_TITLES[kind].toLowerCase()} this change is for.`,
      })
      return
    }
    if (!reason.trim()) {
      setFormState({ status: 'error', message: 'Give a reason — the checker reads it before approving.' })
      return
    }
    const check = build()
    if ('error' in check) {
      setFormState({ status: 'error', message: check.error })
      return
    }
    const rows = diffFields(current, check.proposed, check.fields)
    if (current && rows.length === 0) {
      setFormState({ status: 'error', message: 'Nothing changes — the proposed values match what is live now.' })
      return
    }
    setFormState(null)
    setReviewing(true)
  }

  function submit() {
    const check = build()
    if ('error' in check) {
      setFormState({ status: 'error', message: check.error })
      setReviewing(false)
      return
    }
    const proposed = Object.fromEntries(
      Object.entries(check.proposed).filter(([, v]) => v !== undefined),
    )
    setSubmitting(true)
    setFormState({ status: 'loading' })
    createChangeRequest(
      {
        kind: kind as ChangeRequestKind,
        targetType: TARGET_TYPES[kind],
        targetId: kind === 'limit' ? targetId || institutionId : targetId,
        currentValue: current,
        proposedChange: proposed,
        reason: reason.trim(),
        effectiveDate: effectiveDate || undefined,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setResult(
          `Change filed (${created.id}) and waiting for a checker. Nothing has changed live yet — a different person must approve it first.`,
        )
        setFormState(null)
        setReviewing(false)
        props.onSubmitted()
      })
      .catch((error: unknown) => {
        setFormState({
          status: 'error',
          message: error instanceof Error ? error.message : 'The change could not be filed.',
        })
      })
      .finally(() => setSubmitting(false))
  }

  const targetOptions: Array<{ id: string; label: string }> =
    kind === 'fee'
      ? (props.fees ?? []).map((f) => ({
          id: String(f.id ?? f.scheduleId ?? ''),
          label: `${f.name ?? f.feeType ?? 'Fee'} · ${f.currency ?? ''} ${f.corridor ? `· ${f.corridor}` : ''}`,
        }))
      : kind === 'routing'
        ? (props.routing ?? []).map((r) => ({
            id: String(r.ruleId ?? r.id ?? r.name ?? ''),
            label: r.name ?? r.corridor ?? String(r.ruleId ?? r.id ?? 'Route'),
          }))
        : kind === 'policy'
          ? (props.policies ?? []).map((p) => ({
              id: String(p.id ?? p.policyId ?? p.ruleId ?? p.name),
              label: p.name,
            }))
          : []

  // No target is pre-selected: the operator chooses what to change.

  const validationError = (() => {
    const effectiveTarget = kind === 'limit' ? targetId || institutionId : targetId
    if (!effectiveTarget.trim())
      return kind === 'limit'
        ? 'Pick the institution this risk limit is for.'
        : `Pick or name the ${KIND_TITLES[kind].toLowerCase()} this change is for.`
    if (!reason.trim()) return 'Give a reason — the checker reads it before approving.'
    const check = build()
    return 'error' in check ? check.error : null
  })()

  const form = (
<div className="flex flex-col gap-3">
        <div className="grid gap-3 grid-12 md:grid-12-2">
          {props.kinds.length > 1 ? (
            <Choice
              label="What are you changing?"
              value={kind}
              onChange={(v) => {
                setKind(v as RuleFormKind)
                setTargetId('')
                setReviewing(false)
              }}
              options={props.kinds.map((k) => ({ id: k, label: KIND_TITLES[k] }))}
            />
          ) : null}

          {kind === 'limit' ? (
            <InstitutionPicker
              institutions={institutions}
              value={targetId || institutionId}
              onChange={(id) => {
                setTargetId(id)
                props.onInstitutionChange?.(id)
              }}
            />
          ) : targetOptions.length > 0 ? (
            <Choice
              label={kind === 'fee' ? 'Fee schedule' : kind === 'policy' ? 'Policy' : 'Route'} required
              value={targetId}
              onChange={(id) => {
                setTargetId(id)
                // Pre-fill from the live values so the diff is honest.
                if (kind === 'fee') {
                  const fee = (props.fees ?? []).find((f) => (f.id ?? f.scheduleId) === id)
                  if (fee) {
                    setCurrency(fee.currency ?? 'USD')
                    setFeeType(fee.feeType ?? 'settlement')
                    setRatePercent(percentTextFromBps(fee.rateBps))
                    setMinFee(majorTextFromMinor(fee.minFee, fee.currency ?? 'USD'))
                    setCapFee(majorTextFromMinor(fee.capFee, fee.currency ?? 'USD'))
                    setCorridor(fee.corridor ?? '')
                    setAsset(fee.asset ?? '')
                  }
                }
                if (kind === 'policy') {
                  const policy = (props.policies ?? []).find(
                    (p) => (p.id ?? p.policyId ?? p.ruleId ?? p.name) === id,
                  )
                  const limit = policy?.limits?.[0]
                  if (policy?.status) setPolicyStatus(policy.status.toLowerCase())
                  if (limit) {
                    setCurrency(limit.currency ?? 'USD')
                    setScope(limit.scope ?? 'institution')
                    setMaxAmount(majorTextFromMinor(limit.maxAmountMinor, limit.currency ?? 'USD'))
                    setMinAmount(majorTextFromMinor(limit.minAmountMinor, limit.currency ?? 'USD'))
                  }
                }
                if (kind === 'routing') {
                  const rule = (props.routing ?? []).find(
                    (r) => (r.ruleId ?? r.id ?? r.name) === id,
                  )
                  if (rule) {
                    setRouteName(rule.name ?? '')
                    setCorridor(rule.corridor ?? '')
                    setRail(rule.rail ?? rule.provider ?? '')
                    setPriority(String(rule.priority ?? 1))
                  }
                }
              }}
              options={targetOptions}
            />
          ) : (
            <Field
              required
              label={kind === 'fee' ? 'Fee schedule name or reference' : kind === 'policy' ? 'Policy name or reference' : 'Route name or reference'}
              hint="Nothing is listed yet, so name what this change is for."
            >
              <Input
                aria-label="Change target"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                placeholder={kind === 'fee' ? 'e.g. Standard settlement fee' : 'Name or reference'}
              />
            </Field>
          )}

          {(kind === 'fee' || kind === 'limit') && props.onInstitutionChange && kind !== 'limit' ? (
            <InstitutionPicker
              institutions={institutions}
              value={institutionId}
              onChange={props.onInstitutionChange}
            />
          ) : null}

          <Field label="Currency" required hint="3 letters, for example USD, NGN, JPY. Amounts below are normal amounts in this currency.">
            <Input aria-label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} placeholder="Currency code" />
          </Field>

          {kind === 'fee' ? (
            <>
              <Choice
                label="Fee type"
                required
                value={feeType}
                onChange={setFeeType}
                options={[
                  { id: 'settlement', label: 'Settlement' },
                  { id: 'payment', label: 'Payment' },
                  { id: 'fx', label: 'Exchange (FX)' },
                  { id: 'liquidity', label: 'Liquidity' },
                ]}
              />
              <Field label="Fee rate (%)" required hint="For example 0.25 means 0.25% of the amount.">
                <Input aria-label="Fee rate percent" value={ratePercent} onChange={(e) => setRatePercent(e.target.value)} placeholder="0.25" />
              </Field>
              <MoneyInput label="Lowest fee" ariaLabel="Lowest fee" value={minFee} currency={currency} onChange={setMinFee} />
              <MoneyInput label="Highest fee" ariaLabel="Highest fee" value={capFee} currency={currency} onChange={setCapFee} />
              <MoneyInput label="Tier starts above" ariaLabel="Tier starts above" value={tierThreshold} currency={currency} onChange={setTierThreshold} />
              <Field label="Tier fee rate (%)">
                <Input aria-label="Tier fee rate percent" value={tierRatePercent} onChange={(e) => setTierRatePercent(e.target.value)} placeholder="0.10" />
              </Field>
              <Field label="Corridor (optional)" hint="Leave blank to apply to every corridor.">
                <Input aria-label="Corridor" value={corridor} onChange={(e) => setCorridor(e.target.value)} placeholder="e.g. NG-USD" />
              </Field>
              <Field label="Asset (optional)" hint="Leave blank to apply to every asset.">
                <Input aria-label="Asset" value={asset} onChange={(e) => setAsset(e.target.value)} placeholder="Asset code" />
              </Field>
            </>
          ) : null}

          {kind === 'limit' ? (
            <MoneyInput label="Highest exposure" required ariaLabel="Highest exposure" value={maxExposure} currency={currency} onChange={setMaxExposure} />
          ) : null}

          {kind === 'policy' ? (
            <>
              <Choice
                label="Policy status"
                required
                value={policyStatus}
                onChange={setPolicyStatus}
                options={[
                  { id: 'active', label: 'Active' },
                  { id: 'paused', label: 'Paused' },
                  { id: 'archived', label: 'Archived' },
                ]}
              />
              <Choice
                label="Applies to"
                required
                value={scope}
                onChange={setScope}
                options={[
                  { id: 'institution', label: 'One institution' },
                  { id: 'corridor', label: 'One corridor' },
                  { id: 'currency', label: 'One currency' },
                  { id: 'platform', label: 'Whole platform' },
                ]}
              />
              <MoneyInput label="Highest amount" ariaLabel="Highest amount" value={maxAmount} currency={currency} onChange={setMaxAmount} />
              <MoneyInput label="Lowest amount" ariaLabel="Lowest amount" value={minAmount} currency={currency} onChange={setMinAmount} />
              <Field label="Corridor (optional)">
                <Input aria-label="Corridor" value={corridor} onChange={(e) => setCorridor(e.target.value)} placeholder="e.g. NG-USD" />
              </Field>
            </>
          ) : null}

          {kind === 'routing' ? (
            <>
              <Field label="Route name">
                <Input aria-label="Route name" value={routeName} onChange={(e) => setRouteName(e.target.value)} placeholder="NG to USD, main route" />
              </Field>
              <Field label="Corridor">
                <Input aria-label="Corridor" value={corridor} onChange={(e) => setCorridor(e.target.value)} placeholder="e.g. NG-USD" />
              </Field>
              <Field label="Rail / provider" required>
                <Input aria-label="Rail or provider" value={rail} onChange={(e) => setRail(e.target.value)} placeholder="Provider name" />
              </Field>
              <Field label="Priority" required hint="1 is tried first, then 2, and so on.">
                <Input aria-label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} placeholder="1" />
              </Field>
              <Choice
                label="When does this route apply?"
                required
                value={conditionKind}
                onChange={setConditionKind}
                options={[
                  { id: 'always', label: 'Always' },
                  { id: 'above', label: 'Amount above…' },
                  { id: 'below', label: 'Amount below…' },
                ]}
              />
              {conditionKind !== 'always' ? (
                <MoneyInput label="Condition amount" ariaLabel="Condition amount" value={conditionAmount} currency={currency} onChange={setConditionAmount} />
              ) : null}
              <Choice
                label="What happens?"
                required
                value={routeAction}
                onChange={setRouteAction}
                options={[
                  { id: 'use-rail', label: 'Use this rail' },
                  { id: 'fallback', label: 'Use as fallback' },
                  { id: 'pause', label: 'Pause this route' },
                ]}
              />
            </>
          ) : null}

          <Field label="Starts on (optional)" hint="Leave blank to start as soon as a checker approves.">
            <Input aria-label="Starts on" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
          </Field>
        </div>

        <Field label="Reason" required hint="The checker reads this before approving.">
          <Input aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why should this change?" />
        </Field>

        {reviewing ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Checker review — exactly what will change</p>
            {diff.length === 0 ? (
              <p className="text-sm text-fg-muted">
                This is a new filing, so there is no live value to compare against.
              </p>
            ) : (
              <DiffView rows={diff} />
            )}
            <p className="text-sm text-fg-muted">
              Reason: {reason}
              {effectiveDate ? ` · Starts ${effectiveDate}` : ' · Starts when approved'}
            </p>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" isDisabled={submitting} onPress={submit}>
                Send for checker approval
              </Button>
              <Button variant="secondary" size="sm" onPress={() => setReviewing(false)}>
                Back to editing
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              isDisabled={Boolean(validationError)}
              onPress={review}
            >
              Review what will change
            </Button>
            {validationError ? (
              <span className="text-sm text-fg-muted">{validationError}</span>
            ) : null}
          </div>
        )}
        {formState ? <DataStateView state={formState} /> : null}
        {result ? <p className="text-sm text-fg">{result}</p> : null}
      </div>
  )
  if (props.presentation === 'modal') {
    return (
      <RoleGate action="mutate">
        <div className="mb-4">
          <Button variant="primary" size="sm" onPress={() => setModalOpen(true)}>
            {props.triggerLabel ?? 'File a change'}
          </Button>
          {result && !modalOpen ? <p className="mt-2 text-sm text-fg">{result}</p> : null}
        </div>
        <Modal
          open={modalOpen}
          title="File a rule change"
          eyebrow={KIND_TITLES[kind]}
          steps={['Details', 'Review']}
          step={reviewing ? 2 : 1}
          onClose={() => setModalOpen(false)}
        >
          {form}
        </Modal>
      </RoleGate>
    )
  }
  return (
    <RoleGate action="mutate">
      <LedgerSection className="mb-4" title={<>File a rule change</>}>
        {form}
      </LedgerSection>
    </RoleGate>
  )
}
