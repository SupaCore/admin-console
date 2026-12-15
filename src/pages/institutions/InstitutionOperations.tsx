import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LedgerDl, LedgerSection, Modal, drawerButtonClass } from '../../components/ui'
import {
  MoneyInput,
  PendingToast,
  SelectField,
  TextField,
  usePendingToast,
} from '../../components/forms'
import { DENOMINATION_CURRENCIES, minorToWireNumber, parseMajorToMinor } from '../../lib/moneyInput'
import { fileInstitutionCreate, isApiError, newIdempotencyKey } from '../../api'

/**
 * Create institution — Wave B. Form modal, major-unit opening
 * limit converted behind the scenes, filed for checker
 * approval. KYB/KYC and onboarding live on their own page
 * (`/kyb`), not here.
 */
export function InstitutionOperations({ onChanged }: { onChanged: () => void }) {
  const { toast, showPending, showSuccess, showError, dismiss } = usePendingToast()
  const [searchParams] = useSearchParams()
  const [open, setOpen] = useState(() => searchParams.get('create') === '1')
  const [step, setStep] = useState(1)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [legalName, setLegalName] = useState('')
  const [jurisdiction, setJurisdiction] = useState('')
  const [reason, setReason] = useState('')
  const [limitCurrency, setLimitCurrency] = useState<string>('USD')
  const [limitMajor, setLimitMajor] = useState('')

  const limitParsed = limitMajor.trim() === '' ? null : parseMajorToMinor(limitMajor, limitCurrency)

  const submit = () => {
    if (!name.trim() || !legalName.trim() || !jurisdiction.trim() || !reason.trim()) {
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
    setBusy(true)
    showPending(`Filing institution ${name.trim()} for checker approval…`)
    fileInstitutionCreate(
      {
        name: name.trim(),
        legalName: legalName.trim(),
        jurisdiction: jurisdiction.trim().toUpperCase(),
        reason: reason.trim(),
        openingLimit,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then(() => {
        showSuccess(
          `Institution ${name.trim()} filed. A second admin must approve it in Approvals before it exists.`,
        )
        onChanged()
      })
      .catch((error: unknown) =>
        showError(
          isApiError(error) && error.message
            ? error.message
            : 'The filing failed. Nothing changed.',
        ),
      )
      .finally(() => setBusy(false))
    setOpen(false)
    setStep(1)
    setName('')
    setLegalName('')
    setJurisdiction('')
    setReason('')
    setLimitMajor('')
  }

  return (
    <>
      <PendingToast toast={toast} onDismiss={dismiss} />
      <LedgerSection
        title="Create institution"
        actions={
          <button
            type="button"
            className={drawerButtonClass('primary')}
            onClick={() => {
              setStep(1)
              setOpen(true)
            }}
          >
            Create institution
          </button>
        }
      >
        <span />
      </LedgerSection>
      <Modal
        open={open}
        title="Create institution"
        eyebrow="Institutions"
        steps={['Institution', 'Opening limit', 'Review']}
        step={step}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className={drawerButtonClass()} onClick={() => setOpen(false)}>
              Cancel
            </button>
            {step > 1 ? (
              <button type="button" className={drawerButtonClass()} onClick={() => setStep(step - 1)}>
                Back
              </button>
            ) : null}
            {step < 3 ? (
              <button
                type="button"
                className={drawerButtonClass('primary')}
                onClick={() => {
                  if (step === 1 && (!name.trim() || !legalName.trim() || !jurisdiction.trim())) {
                    showError('Name, legal name and jurisdiction are required.')
                    return
                  }
                  if (step === 2 && limitParsed && !limitParsed.ok) {
                    showError(limitParsed.error)
                    return
                  }
                  if (step === 2 && !reason.trim()) {
                    showError('A reason is required.')
                    return
                  }
                  setStep(step + 1)
                }}
              >
                Continue
              </button>
            ) : (
              <button
                type="button"
                className={drawerButtonClass('primary')}
                disabled={busy}
                onClick={submit}
              >
                File institution creation
              </button>
            )}
          </>
        }
      >
        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <TextField label="Institution name" value={name} onChange={setName} placeholder="e.g. Demo Bank" />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Legal name" value={legalName} onChange={setLegalName} placeholder="e.g. Demo Bank Ltd" />
              <TextField label="Jurisdiction" value={jurisdiction} onChange={setJurisdiction} placeholder="e.g. NG" />
            </div>
          </div>
        ) : step === 2 ? (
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
            <TextField
              label="Reason"
              value={reason}
              onChange={setReason}
              placeholder="Why is this institution being created?"
            />
          </div>
        ) : (
          <LedgerDl
            rows={[
              { term: 'Institution', value: name.trim() || '—' },
              { term: 'Legal name', value: legalName.trim() || '—' },
              { term: 'Jurisdiction', value: jurisdiction.trim().toUpperCase() || '—' },
              {
                term: 'Opening limit',
                value:
                  limitParsed?.ok === true
                    ? `${limitCurrency} ${limitMajor.trim()}`
                    : 'Not set',
              },
              { term: 'Reason', value: reason.trim() || '—' },
            ]}
          />
        )}
      </Modal>
    </>
  )
}
