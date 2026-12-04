import { useState } from 'react'
import { Button, Card, Input, ListBox, Select } from '@heroui/react'
import { DataStateView, type DataState } from '../components/ui'
import { createChangeRequest, newIdempotencyKey, type ChangeRequestKind } from '../api'

/**
 * Change-request form (E57) — shared by A13 Pricing and A14 Policy.
 *
 * Request-change ONLY (D-09): submitting this form creates a pending
 * change request (maker). The live rule is UNCHANGED by the call. A
 * second, different approver must approve it (E22, dual control) before
 * anything is applied. Admin must never silently edit a live rule from
 * the browser — `PUT /risk/limits` (E62) and `POST /fees/schedules`
 * (E63) are never called from this console in v1.
 */
export default function ChangeRequestForm({
  kinds,
  defaultKind,
  onSubmitted,
}: {
  kinds: ChangeRequestKind[]
  defaultKind: ChangeRequestKind
  onSubmitted: () => void
}) {
  const [kind, setKind] = useState<ChangeRequestKind>(defaultKind)
  const [targetId, setTargetId] = useState('')
  const [proposedJson, setProposedJson] = useState('')
  const [reason, setReason] = useState('')
  const [effectiveDate, setEffectiveDate] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [formState, setFormState] = useState<DataState | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [requestKey] = useState(() => newIdempotencyKey())

  const submit = () => {
    if (!targetId.trim() || !reason.trim() || !proposedJson.trim()) {
      setFormState({
        status: 'error',
        message: 'Target, proposed change and reason are all required. The requester, reason and proposed values are recorded with the request.',
      })
      return
    }
    let proposedChange: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(proposedJson)
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('not an object')
      }
      proposedChange = parsed as Record<string, unknown>
    } catch {
      setFormState({ status: 'error', message: 'Proposed change must be a JSON object, e.g. {"feeBps": 25}.' })
      return
    }
    setFormState({ status: 'loading' })
    createChangeRequest(
      {
        kind,
        targetId,
        proposedChange,
        reason,
        effectiveDate: effectiveDate || undefined,
      },
      { idempotencyKey: requestKey },
    )
      .then((created) => {
        setResult(`Change request ${created.id} submitted — status ${created.status}. The live rule is unchanged until a second approver approves it.`)
        setFormState(null)
        setConfirm(false)
        onSubmitted()
      })
      .catch((error: unknown) => {
        setFormState({ status: 'error', message: error instanceof Error ? error.message : 'The change request could not be submitted.' })
      })
  }

  return (
    <Card className="mb-4 border border-line bg-canvas-elevated">
      <Card.Header>
        <Card.Title>Request a rule change</Card.Title>
      </Card.Header>
      <Card.Content className="flex flex-col gap-3">
        <p className="text-sm text-fg-muted">
          Request-change only: this creates a pending request with the
          previous and proposed values, the requester, a reason and an
          effective date. The live rule does not change until a different
          approver approves it.
        </p>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Kind
            <Select
              aria-label="Change request kind"
              selectedKey={kind}
              onSelectionChange={(key) => {
                if (key != null) setKind(String(key) as ChangeRequestKind)
              }}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {kinds.map((k) => (
                    <ListBox.Item key={k} id={k}>
                      {k}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Target ID (rule / schedule / limit)
            <Input aria-label="Change request target" value={targetId} onChange={(e) => setTargetId(e.target.value)} placeholder="e.g. fee_schedule_1" />
          </label>
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Proposed change (JSON object)
            <Input aria-label="Proposed change JSON" value={proposedJson} onChange={(e) => setProposedJson(e.target.value)} placeholder='{"feeBps": 25}' />
          </label>
          <label className="flex flex-col gap-1 text-sm text-fg-muted">
            Effective date (optional)
            <Input aria-label="Effective date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} placeholder="2026-12-15" />
          </label>
        </div>
        <label className="flex flex-col gap-1 text-sm text-fg-muted">
          Reason
          <Input aria-label="Change request reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why should this rule change?" />
        </label>
        {confirm ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm">
              Confirm change request: {kind} — {targetId}. One Idempotency-Key
              is generated for this action ({requestKey}) and reused if the
              submission is retried.
            </p>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" onPress={submit}>Confirm request</Button>
              <Button variant="secondary" size="sm" onPress={() => setConfirm(false)}>Back</Button>
            </div>
          </div>
        ) : (
          <div>
            <Button variant="primary" size="sm" onPress={() => setConfirm(true)}>Review &amp; request change</Button>
          </div>
        )}
        {formState ? <DataStateView state={formState} /> : null}
        {result ? <p className="text-sm text-fg">{result}</p> : null}
      </Card.Content>
    </Card>
  )
}
