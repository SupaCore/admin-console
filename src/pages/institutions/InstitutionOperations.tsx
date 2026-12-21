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
import {
  INSTITUTION_TYPES,
  JURISDICTIONS,
  institutionTypeLabel,
  jurisdictionLabel,
} from '../institutionShared'

/**
 * Create institution — Wave B. Form modal with a jurisdiction
 * picker (country codes, not free text), institution type and
 * contact fields, inline validation, and a major-unit opening
 * limit converted behind the scenes. Filed for checker
 * approval. KYB/KYC and onboarding live on their own page
 * (`/kyb`), not here.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function InstitutionOperations({ onChanged }: { onChanged: () => void }) {
  const { toast, showPending, showSuccess, showError, dismiss } = usePendingToast()
  const [searchParams] = useSearchParams()
  const [open, setOpen] = useState(() => searchParams.get('create') === '1')
  const [step, setStep] = useState(1)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [legalName, setLegalName] = useState('')
  const [jurisdiction, setJurisdiction] = useState('')
  const [institutionType, setInstitutionType] = useState('')
  const [contactName, setContactName] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [registrationNumber, setRegistrationNumber] = useState('')
  const [reason, setReason] = useState('')
  const [limitCurrency, setLimitCurrency] = useState<string>('USD')
  const [limitMajor, setLimitMajor] = useState('')
  const [touched, setTouched] = useState<Record<string, boolean>>({})

  const touch = (field: string) => setTouched((prev) => ({ ...prev, [field]: true }))

  const errors = {
    name: !name.trim() ? 'Institution name is required.' : null,
    legalName: !legalName.trim() ? 'Legal name is required.' : null,
    jurisdiction: !jurisdiction ? 'Select a jurisdiction.' : null,
    institutionType: !institutionType ? 'Select an institution type.' : null,
    contactName: !contactName.trim() ? 'Contact name is required.' : null,
    contactEmail: !contactEmail.trim()
      ? 'Contact email is required.'
      : !EMAIL_PATTERN.test(contactEmail.trim())
        ? 'Enter a valid contact email.'
        : null,
    reason: !reason.trim() ? 'A reason is required.' : null,
  }
  const step1Valid =
    !errors.name &&
    !errors.legalName &&
    !errors.jurisdiction &&
    !errors.institutionType &&
    !errors.contactName &&
    !errors.contactEmail
  const limitParsed = limitMajor.trim() === '' ? null : parseMajorToMinor(limitMajor, limitCurrency)
  const step2Valid = !errors.reason && (!limitParsed || limitParsed.ok)
  const continueDisabled = step === 1 ? !step1Valid : step === 2 ? !step2Valid : false

  const reset = () => {
    setStep(1)
    setName('')
    setLegalName('')
    setJurisdiction('')
    setInstitutionType('')
    setContactName('')
    setContactEmail('')
    setRegistrationNumber('')
    setReason('')
    setLimitMajor('')
    setTouched({})
  }

  const submit = () => {
    if (!step1Valid || !step2Valid) {
      showError('Complete the required fields before filing.')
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
        jurisdiction,
        institutionType,
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        registrationNumber: registrationNumber.trim() || undefined,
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
    reset()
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
        onClose={() => { setOpen(false); reset() }}
        footer={
          <>
            <button type="button" className={drawerButtonClass()} onClick={() => { setOpen(false); reset() }}>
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
                disabled={continueDisabled}
                onClick={() => setStep(step + 1)}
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
            <TextField
              label="Institution name"
              value={name}
              onChange={setName}
              placeholder="e.g. Demo Bank"
              required
              error={touched.name ? errors.name : null}
              onBlur={() => touch('name')}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Legal name"
                value={legalName}
                onChange={setLegalName}
                placeholder="e.g. Demo Bank Ltd"
                required
                error={touched.legalName ? errors.legalName : null}
                onBlur={() => touch('legalName')}
              />
              <SelectField
                label="Jurisdiction"
                value={jurisdiction}
                onChange={setJurisdiction}
                required
                error={touched.jurisdiction ? errors.jurisdiction : null}
                onBlur={() => touch('jurisdiction')}
                options={[
                  { value: '', label: 'Select jurisdiction' },
                  ...JURISDICTIONS,
                ]}
              />
              <SelectField
                label="Institution type"
                value={institutionType}
                onChange={setInstitutionType}
                required
                error={touched.institutionType ? errors.institutionType : null}
                onBlur={() => touch('institutionType')}
                options={[
                  { value: '', label: 'Select institution type' },
                  ...INSTITUTION_TYPES,
                ]}
              />
              <TextField
                label="Registration number"
                value={registrationNumber}
                onChange={setRegistrationNumber}
                placeholder="Company registration number"
              />
              <TextField
                label="Contact name"
                value={contactName}
                onChange={setContactName}
                placeholder="e.g. Adaeze Okafor"
                required
                error={touched.contactName ? errors.contactName : null}
                onBlur={() => touch('contactName')}
              />
              <TextField
                label="Contact email"
                value={contactEmail}
                onChange={setContactEmail}
                placeholder="e.g. ops@demobank.example"
                type="email"
                required
                error={
                  touched.contactEmail || contactEmail.trim()
                    ? errors.contactEmail
                    : null
                }
                onBlur={() => touch('contactEmail')}
              />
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
              required
              error={touched.reason ? errors.reason : null}
              onBlur={() => touch('reason')}
            />
          </div>
        ) : (
          <LedgerDl
            rows={[
              { term: 'Institution', value: name.trim() || '—' },
              { term: 'Legal name', value: legalName.trim() || '—' },
              { term: 'Jurisdiction', value: jurisdictionLabel(jurisdiction) },
              { term: 'Institution type', value: institutionTypeLabel(institutionType) },
              { term: 'Contact name', value: contactName.trim() || '—' },
              { term: 'Contact email', value: contactEmail.trim() || '—' },
              { term: 'Registration number', value: registrationNumber.trim() || '—' },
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
