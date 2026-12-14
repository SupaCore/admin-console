import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@heroui/react'
import { LedgerDl, LedgerTable, Modal, StatusBadge, drawerButtonClass } from '../../components/ui'
import {
  MoneyInput,
  NamePicker,
  PendingToast,
  SelectField,
  TextField,
  usePendingToast,
} from '../../components/forms'
import { DENOMINATION_CURRENCIES, minorToWireNumber, parseMajorToMinor } from '../../lib/moneyInput'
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

  // Create filing (multi-step modal: Institution -> Opening limit -> Review)
  const [searchParams] = useSearchParams()
  const [createOpen, setCreateOpen] = useState(() => searchParams.get('create') === '1')
  const [createStep, setCreateStep] = useState(1)
  const [name, setName] = useState('')
  const [legalName, setLegalName] = useState('')
  const [jurisdiction, setJurisdiction] = useState('')
  const [createReason, setCreateReason] = useState('')
  const [limitCurrency, setLimitCurrency] = useState<string>('USD')
  const [limitMajor, setLimitMajor] = useState('')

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
    [institutions, now],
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

  const limitParsed = limitMajor.trim() === '' ? null : parseMajorToMinor(limitMajor, limitCurrency)
  const submitCreate = () => {
    if (!name.trim() || !legalName.trim() || !jurisdiction.trim() || !createReason.trim()) {
      showError('Name, legal name, jurisdiction and reason are all required.')
      return
    }
    let openingLimit: { currency: string; minor: number } | undefined
    if (limitParsed) {
      if (!limitParsed.ok) {
        showError(limitParsed.error)
        return
      }
      const minor = minorToWireNumber(limitParsed.minor)
      if (minor == null) {
        showError('That opening limit is too large to file exactly.')
        return
      }
      openingLimit = { currency: limitCurrency, minor }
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
            openingLimit,
          },
          { idempotencyKey: newIdempotencyKey() },
        ),
      `Institution ${name.trim()} filed. A second admin must approve it in Approvals before it exists.`,
    )
    setCreateOpen(false)
    setCreateStep(1)
    setName('')
    setLegalName('')
    setCreateReason('')
    setLimitMajor('')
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

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-strong py-3">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-[0.13em] text-fg">Create institution</h2>
          <p className="mt-0.5 text-sm text-fg-muted">
            Filing only: a second admin must approve in Approvals before the institution exists.
          </p>
        </div>
        <button
          type="button"
          className={drawerButtonClass('primary')}
          onClick={() => {
            setCreateStep(1)
            setCreateOpen(true)
          }}
        >
          Create institution
        </button>
      </div>
      <Modal
        open={createOpen}
        title="Create institution"
        eyebrow="Institutions"
        steps={['Institution', 'Opening limit', 'Review']}
        step={createStep}
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <button type="button" className={drawerButtonClass()} onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            {createStep > 1 ? (
              <button type="button" className={drawerButtonClass()} onClick={() => setCreateStep(createStep - 1)}>
                Back
              </button>
            ) : null}
            {createStep < 3 ? (
              <button
                type="button"
                className={drawerButtonClass('primary')}
                onClick={() => {
                  if (createStep === 1 && (!name.trim() || !legalName.trim() || !jurisdiction.trim())) {
                    showError('Name, legal name and jurisdiction are required.')
                    return
                  }
                  if (createStep === 2 && limitParsed && !limitParsed.ok) {
                    showError(limitParsed.error)
                    return
                  }
                  if (createStep === 2 && !createReason.trim()) {
                    showError('A reason is required — it is written to the audit trail.')
                    return
                  }
                  setCreateStep(createStep + 1)
                }}
              >
                Continue
              </button>
            ) : (
              <button type="button" className={drawerButtonClass('primary')} disabled={busy} onClick={submitCreate}>
                File institution creation
              </button>
            )}
          </>
        }
      >
        {createStep === 1 ? (
          <div className="flex flex-col gap-4">
            <TextField label="Institution name" value={name} onChange={setName} placeholder="e.g. Demo Bank" />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Legal name" value={legalName} onChange={setLegalName} placeholder="e.g. Demo Bank Ltd" />
              <TextField label="Jurisdiction" value={jurisdiction} onChange={setJurisdiction} placeholder="e.g. NG" />
            </div>
          </div>
        ) : createStep === 2 ? (
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
              <SelectField
                label="Limit currency"
                value={limitCurrency}
                onChange={setLimitCurrency}
                options={DENOMINATION_CURRENCIES.map((code) => ({ value: code, label: code }))}
              />
              <MoneyInput
                label="Opening limit (optional)"
                value={limitMajor}
                onChange={setLimitMajor}
                currency={limitCurrency}
              />
            </div>
            <p className="border border-line-strong border-l-[3px] border-l-accent px-3 py-2.5 text-sm text-fg-muted">
              Amounts are entered in major units and converted behind the scenes. The opening
              limit is recorded on the filing for the checker; limit enforcement is{' '}
              <b className="text-fg">Planned</b> — approval does not apply it today. KYB document
              upload is also Planned; verification runs through the KYB queue below.
            </p>
            <TextField
              label="Reason"
              value={createReason}
              onChange={setCreateReason}
              placeholder="Why is this institution being created? (audit trail)"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <LedgerDl
              rows={[
                { term: 'Institution', value: name.trim() || '—' },
                { term: 'Legal name', value: legalName.trim() || '—' },
                { term: 'Jurisdiction', value: jurisdiction.trim().toUpperCase() || '—' },
                {
                  term: 'Opening limit',
                  value:
                    limitParsed?.ok === true
                      ? `${limitCurrency} ${limitMajor.trim()} (= ${Number(limitParsed.minor).toLocaleString('en-US')} minor, Planned enforcement)`
                      : 'Not set',
                },
                { term: 'Reason', value: createReason.trim() || '—' },
                { term: 'Next', value: 'A second admin approves in Approvals — nothing exists until then.' },
              ]}
            />
          </div>
        )}
      </Modal>

      <section className="border-b border-line-strong py-4">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.13em] text-fg">KYB queue</h2>
        <div className="flex flex-col gap-4">
          {kybQueue.length === 0 ? (
            <p className="text-sm text-fg-muted">
              No institutions are waiting on KYB. Every listed institution is approved and in date.
            </p>
          ) : (
            <LedgerTable label="KYB queue">
              <thead><tr><th>Institution</th><th>KYB status</th><th>KYB expiry</th></tr></thead>
              <tbody>
                  {kybQueue.map((row) => (
                    <tr key={row.institutionId ?? row.id}>
                      <td>{row.name ?? row.id}</td>
                      <td>
                        {row.kybStatus ? <StatusBadge status={row.kybStatus} /> : 'unknown'}
                      </td>
                      <td>{formatLagosTime(row.kybExpiresAt) ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
            </LedgerTable>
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
        </div>
      </section>

      <section className="border-b border-line-strong py-4">
        <h2 className="mb-3 text-xs font-bold uppercase tracking-[0.13em] text-fg">Onboarding queue</h2>
        <div className="flex flex-col gap-4">
          {onboardingUnavailable ? (
            <p className="text-sm text-fg-muted">
              Onboarding unavailable — the onboarding list could not be loaded.
            </p>
          ) : onboarding.length === 0 ? (
            <p className="text-sm text-fg-muted">No onboarding cases yet. Start one below.</p>
          ) : (
            <LedgerTable label="Onboarding cases">
              <thead><tr><th>Institution</th><th>Status</th><th>Updated</th><th>Actions</th></tr></thead>
              <tbody>
                  {onboarding.map((record) => {
                    const id = onboardingCaseId(record)
                    const status = (record.status ?? '').toUpperCase()
                    return (
                      <tr key={id}>
                        <td>{institutionName(record.institutionId)}</td>
                        <td>
                          {record.status ? <StatusBadge status={record.status} /> : '—'}
                        </td>
                        <td>{formatLagosTime(record.updatedAt) ?? '—'}</td>
                        <td>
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
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
            </LedgerTable>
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
        </div>
      </section>
    </>
  )
}
