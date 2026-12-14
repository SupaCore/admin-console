import { useMemo, useState } from 'react'
import { Button, Card, Table } from '@heroui/react'
import { StatusBadge } from '../../components/ui'
import {
  NamePicker,
  PendingToast,
  SelectField,
  TextField,
  usePendingToast,
} from '../../components/forms'
import {
  ONBOARDING_STEPS,
  approveKyb,
  completeOnboardingStep,
  createOnboardingCase,
  decideOnboardingCase,
  fileInstitutionCreate,
  isApiError,
  newIdempotencyKey,
  onboardingCaseId,
  submitOnboardingCase,
  type InstitutionSummary,
  type OnboardingCase,
} from '../../api'
import { useSessionUser } from '../../auth/session-context'
import { formatLagosTime } from '../../lib/money'

/**
 * Institution operations (Wave 1): create filing, KYB queue,
 * onboarding queue.
 *
 * - Create is a dual-control filing (`institution.create` approval):
 *   nothing exists until a second admin approves in Approvals.
 * - KYB approval calls the Wave 0 BFF surface with an expiry (default
 *   365 days, the ratified screening validity); admin or compliance.
 * - Onboarding create/submit/decide/step-complete use the Wave 0
 *   /admin/onboarding surface (backend 12eeb175).
 * Every submit shows a pending toast immediately, then the outcome.
 */

function errorMessage(error: unknown, fallback: string): string {
  if (isApiError(error)) {
    if (error.kind === 'forbidden') {
      return 'Your session does not hold the role for this action. Nothing changed.'
    }
    if (error.kind === 'not-found') {
      return 'Not found — the record may have moved or been decided already. Nothing changed.'
    }
    return error.message || fallback
  }
  return fallback
}

function defaultKybExpiry(): string {
  const date = new Date()
  date.setDate(date.getDate() + 365)
  return date.toISOString().slice(0, 10)
}

export function InstitutionOperations({
  institutions,
  onboarding,
  onboardingUnavailable,
  onChanged,
}: {
  institutions: InstitutionSummary[]
  onboarding: OnboardingCase[]
  onboardingUnavailable: boolean
  onChanged: () => void
}) {
  const user = useSessionUser()
  const actor = user?.name || user?.sub || ''
  const { toast, showPending, showSuccess, showError, dismiss } = usePendingToast()
  const [busy, setBusy] = useState(false)
  const [now] = useState(() => Date.now())

  // Create filing
  const [name, setName] = useState('')
  const [legalName, setLegalName] = useState('')
  const [jurisdiction, setJurisdiction] = useState('')
  const [createReason, setCreateReason] = useState('')

  // KYB queue
  const [kybInstitutionId, setKybInstitutionId] = useState('')
  const [kybExpiry, setKybExpiry] = useState(defaultKybExpiry)

  // Onboarding queue
  const [onboardingInstitutionId, setOnboardingInstitutionId] = useState('')
  const [decisionReason, setDecisionReason] = useState('')
  const [step, setStep] = useState<string>(ONBOARDING_STEPS[0])
  const [evidence, setEvidence] = useState('')

  const institutionOptions = institutions.map((row) => ({
    id: row.institutionId ?? row.id,
    label: row.name ?? row.id,
    detail: `KYB: ${row.kybStatus ?? 'unknown'}${row.status ? ` · ${row.status}` : ''}`,
  }))
  const institutionName = (id: string | undefined) => {
    if (!id) return '—'
    return institutions.find((row) => (row.institutionId ?? row.id) === id)?.name ?? id
  }

  const kybQueue = useMemo(
    () =>
      institutions.filter((row) => {
        const status = (row.kybStatus ?? '').toLowerCase()
        const expired = row.kybExpiresAt
          ? new Date(row.kybExpiresAt).getTime() < now
          : false
        return status !== 'approved' || expired
      }),
    [institutions],
  )

  const run = (pending: string, action: () => Promise<unknown>, success: string) => {
    setBusy(true)
    showPending(pending)
    action()
      .then(() => {
        showSuccess(success)
        onChanged()
      })
      .catch((error: unknown) => showError(errorMessage(error, 'The action failed. Nothing changed.')))
      .finally(() => setBusy(false))
  }

  const submitCreate = () => {
    if (!name.trim() || !legalName.trim() || !jurisdiction.trim() || !createReason.trim()) {
      showError('Name, legal name, jurisdiction and reason are all required.')
      return
    }
    run(
      `Filing institution ${name.trim()} for checker approval…`,
      () =>
        fileInstitutionCreate(
          {
            name: name.trim(),
            legalName: legalName.trim(),
            jurisdiction: jurisdiction.trim().toUpperCase(),
            reason: createReason.trim(),
          },
          { idempotencyKey: newIdempotencyKey() },
        ),
      `Institution ${name.trim()} filed. A second admin must approve it in Approvals before it exists.`,
    )
    setName('')
    setLegalName('')
    setCreateReason('')
  }

  const submitKyb = () => {
    if (!kybInstitutionId) {
      showError('Pick an institution from the KYB queue first.')
      return
    }
    const expiresAt = kybExpiry ? `${kybExpiry}T00:00:00Z` : null
    run(
      `Approving KYB for ${institutionName(kybInstitutionId)}…`,
      () => approveKyb(kybInstitutionId, expiresAt, { idempotencyKey: newIdempotencyKey() }),
      `KYB approved for ${institutionName(kybInstitutionId)}${kybExpiry ? ` until ${kybExpiry}` : ''}.`,
    )
  }

  const decide = (record: OnboardingCase, decision: 'approve' | 'reject' | 'request-changes') => {
    const id = onboardingCaseId(record)
    if (!id) return
    if (!actor) {
      showError('No signed-in actor on this session — sign in again before deciding.')
      return
    }
    if (decision !== 'approve' && !decisionReason.trim()) {
      showError('A reason is required to reject or request changes.')
      return
    }
    run(
      `${decision === 'approve' ? 'Approving' : decision === 'reject' ? 'Rejecting' : 'Requesting changes on'} onboarding for ${institutionName(record.institutionId)}…`,
      () =>
        decideOnboardingCase(
          id,
          decision,
          { actor, reason: decisionReason.trim() },
          { idempotencyKey: newIdempotencyKey() },
        ),
      `Onboarding for ${institutionName(record.institutionId)}: ${decision} recorded.`,
    )
  }

  return (
    <>
      <PendingToast toast={toast} onDismiss={dismiss} />

      <Card className="mt-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Create institution</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          <p className="text-sm text-fg-muted">
            Filing only: a second admin must approve in Approvals before the institution exists.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <TextField label="Institution name" value={name} onChange={setName} placeholder="e.g. Demo Bank" />
            <TextField label="Legal name" value={legalName} onChange={setLegalName} placeholder="e.g. Demo Bank Ltd" />
            <TextField label="Jurisdiction" value={jurisdiction} onChange={setJurisdiction} placeholder="e.g. NG" />
            <TextField
              label="Reason"
              value={createReason}
              onChange={setCreateReason}
              placeholder="Why is this institution being created? (audit trail)"
            />
          </div>
          <div>
            <Button variant="primary" size="sm" isDisabled={busy} onPress={submitCreate}>
              File institution creation
            </Button>
          </div>
        </Card.Content>
      </Card>

      <Card className="mt-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>KYB queue</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          {kybQueue.length === 0 ? (
            <p className="text-sm text-fg-muted">
              No institutions are waiting on KYB. Every listed institution is approved and in date.
            </p>
          ) : (
            <Table aria-label="KYB queue">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Institution</Table.Column>
                  <Table.Column>KYB status</Table.Column>
                  <Table.Column>KYB expiry</Table.Column>
                </Table.Header>
                <Table.Body>
                  {kybQueue.map((row) => (
                    <Table.Row key={row.institutionId ?? row.id}>
                      <Table.Cell>{row.name ?? row.id}</Table.Cell>
                      <Table.Cell>
                        {row.kybStatus ? <StatusBadge status={row.kybStatus} /> : 'unknown'}
                      </Table.Cell>
                      <Table.Cell>{formatLagosTime(row.kybExpiresAt) ?? '—'}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <NamePicker
              label="Institution for KYB approval"
              options={institutionOptions}
              value={kybInstitutionId}
              onChange={setKybInstitutionId}
            />
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-fg-muted">KYB expiry date</span>
              <input
                aria-label="KYB expiry date"
                type="date"
                className="rounded-md border border-line bg-canvas-elevated px-3 py-2 text-fg"
                value={kybExpiry}
                onChange={(event) => setKybExpiry(event.target.value)}
              />
              <span className="text-xs text-fg-muted">Defaults to 365 days, the ratified validity.</span>
            </label>
          </div>
          <div>
            <Button variant="primary" size="sm" isDisabled={busy} onPress={submitKyb}>
              Approve KYB
            </Button>
          </div>
        </Card.Content>
      </Card>

      <Card className="mt-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Onboarding queue</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-4">
          {onboardingUnavailable ? (
            <p className="text-sm text-fg-muted">
              Onboarding unavailable — the onboarding list could not be loaded.
            </p>
          ) : onboarding.length === 0 ? (
            <p className="text-sm text-fg-muted">No onboarding cases yet. Start one below.</p>
          ) : (
            <Table aria-label="Onboarding cases">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Institution</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Updated</Table.Column>
                  <Table.Column>Actions</Table.Column>
                </Table.Header>
                <Table.Body>
                  {onboarding.map((record) => {
                    const id = onboardingCaseId(record)
                    const status = (record.status ?? '').toUpperCase()
                    return (
                      <Table.Row key={id}>
                        <Table.Cell>{institutionName(record.institutionId)}</Table.Cell>
                        <Table.Cell>
                          {record.status ? <StatusBadge status={record.status} /> : '—'}
                        </Table.Cell>
                        <Table.Cell>{formatLagosTime(record.updatedAt) ?? '—'}</Table.Cell>
                        <Table.Cell>
                          <div className="flex flex-wrap gap-2">
                            {status === 'DRAFT' || status === 'CHANGES_REQUESTED' ? (
                              <Button
                                variant="secondary"
                                size="sm"
                                isDisabled={busy}
                                onPress={() =>
                                  run(
                                    `Submitting onboarding for ${institutionName(record.institutionId)}…`,
                                    () =>
                                      submitOnboardingCase(id, {
                                        idempotencyKey: newIdempotencyKey(),
                                      }),
                                    `Onboarding submitted for ${institutionName(record.institutionId)}.`,
                                  )
                                }
                              >
                                Submit
                              </Button>
                            ) : null}
                            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => decide(record, 'approve')}>
                              Approve
                            </Button>
                            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => decide(record, 'request-changes')}>
                              Request changes
                            </Button>
                            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => decide(record, 'reject')}>
                              Reject
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              isDisabled={busy}
                              onPress={() => {
                                if (!actor || !evidence.trim()) {
                                  showError('Evidence is required to complete a step.')
                                  return
                                }
                                run(
                                  `Completing ${step} step for ${institutionName(record.institutionId)}…`,
                                  () =>
                                    completeOnboardingStep(
                                      id,
                                      step,
                                      { completedBy: actor, evidence: evidence.trim() },
                                      { idempotencyKey: newIdempotencyKey() },
                                    ),
                                  `${step} step completed for ${institutionName(record.institutionId)}.`,
                                )
                              }}
                            >
                              Complete step
                            </Button>
                          </div>
                        </Table.Cell>
                      </Table.Row>
                    )
                  })}
                </Table.Body>
              </Table.Content>
            </Table>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            <NamePicker
              label="Institution for new onboarding case"
              options={institutionOptions}
              value={onboardingInstitutionId}
              onChange={setOnboardingInstitutionId}
            />
            <TextField
              label="Decision reason"
              value={decisionReason}
              onChange={setDecisionReason}
              placeholder="Required to reject or request changes"
            />
            <SelectField
              label="Onboarding step"
              value={step}
              onChange={setStep}
              options={ONBOARDING_STEPS.map((value) => ({ value, label: value }))}
            />
            <TextField
              label="Step evidence"
              value={evidence}
              onChange={setEvidence}
              placeholder="Evidence reference for completing the step"
            />
          </div>
          <div>
            <Button
              variant="primary"
              size="sm"
              isDisabled={busy}
              onPress={() => {
                if (!onboardingInstitutionId) {
                  showError('Pick an institution for the new onboarding case first.')
                  return
                }
                run(
                  `Starting onboarding for ${institutionName(onboardingInstitutionId)}…`,
                  () =>
                    createOnboardingCase(onboardingInstitutionId, {
                      idempotencyKey: newIdempotencyKey(),
                    }),
                  `Onboarding case started for ${institutionName(onboardingInstitutionId)}.`,
                )
              }}
            >
              Start onboarding case
            </Button>
          </div>
        </Card.Content>
      </Card>
    </>
  )
}
