import { useCallback, useEffect, useState } from 'react'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import {
  DataStateView,
  PageHeader,
  PaginationControls,
  SectionTabs,
  StatusBadge,
  stateForError,
  type DataState,
  FilterBar,
  FilterField,
  LedgerSection,
  LedgerTable,
  MetricCard,
  MetricsRow,
  Modal,
  SkeletonTable,
} from '../components/ui'
import RefreshBar from '../components/RefreshBar'
import {
  ackOncallEscalation,
  createOncallContact,
  fetchOncallContacts,
  fetchOncallEscalations,
  fetchOncallPolicies,
  newIdempotencyKey,
  putOncallPolicy,
  raiseOncallEscalation,
  updateOncallContact,
  type OncallChannel,
  type OncallContact,
  type OncallEscalation,
  type OncallPolicy,
  type OncallRole,
  type OncallSeverity,
  type PageInfo,
} from '../api'
import { RoleGate } from '../auth/session-context'
import { formatLagosTime } from '../lib/money'
import { useInstitutionNames, useInstitutionOptions } from './wave5-plain'
import { BreakdownDonut, ExportShareBar } from './waveC'
import { canonicalLabel } from '../lib/labels'

/** Role/channel/status in plain words (sms → SMS, ack_overdue → Ack overdue). */
function plainCode(value: string | null | undefined): string {
  const text = (value ?? '').trim()
  if (!text) return 'Not reported'
  if (text.toLowerCase() === 'sms') return 'SMS'
  if (text.toLowerCase() === 'ack_overdue') return 'Acknowledgement overdue'
  if (text.toLowerCase() === 'acknowledged') return 'Acknowledged'
  return canonicalLabel(/^[A-Z0-9_\s-]+$/.test(text) ? text.toLowerCase() : text)
}

/**
 * On-call (`/oncall`) — Wave 5.
 *
 * Who gets paged for each institution and severity, how fast they
 * must acknowledge, and what is currently escalating. Contacts can
 * be added, edited and disabled; a test escalation can be raised
 * to prove the chain. There is no global recipient: an institution
 * with no contacts escalates to nobody, and the backend records
 * that honestly.
 *
 * Delivery honesty: page attempts are recorded (`logged`) until
 * the notification send path is wired for paging — the banner
 * below stays until delivery is real.
 */

const SEVERITIES: OncallSeverity[] = ['P1', 'P2', 'P3']
const ROLES: OncallRole[] = ['primary', 'secondary', 'incident']
export function maskAddress(address: string): string {
  if (address.includes('@')) { const [u,d]=address.split('@'); return `${u.slice(0,2)}•••@${d}` }
  const digits=address.replace(/\D/g,''); return digits.length>4?`•••${digits.slice(-4)}`:'•••'
}
const CHANNELS: OncallChannel[] = ['email', 'sms', 'webhook']

function formatSeconds(seconds: number | undefined): string {
  if (seconds == null) return '—'
  if (seconds % 3600 === 0) return `${seconds / 3600}h`
  if (seconds % 60 === 0) return `${seconds / 60}m`
  return `${seconds}s`
}

function Picker({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: string[]
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      {label}
      <Select
        aria-label={label}
        selectedKey={value}
        onSelectionChange={(key) => onChange(key == null ? '' : String(key))}
      >
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox>
            {options.map((option) => (
              <ListBox.Item key={option} id={option} textValue={plainCode(option)}>
                {plainCode(option)}
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </label>
  )
}

type OncallTab = 'contacts' | 'policies' | 'escalations'

export default function Oncall() {
  const rawInstitutionName = useInstitutionNames()
  const institutionName = (id: string | null | undefined) => rawInstitutionName(id).replace(/ \(ref [^)]+\)$/, '')
  const institutionOptions = useInstitutionOptions()
  const [activeTab, setActiveTab] = useState<OncallTab>('contacts')
  const [institutionId, setInstitutionId] = useState('')
  const [appliedInstitution, setAppliedInstitution] = useState('')

  // Contacts.
  const [contacts, setContacts] = useState<OncallContact[]>([])
  const [contactSearch, setContactSearch] = useState('')
  const [contactPage, setContactPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [contactPageNumber, setContactPageNumber] = useState(1)
  const [contactPageSize, setContactPageSize] = useState(25)
  const [contactState, setContactState] = useState<DataState>({ status: 'loading' })
  const [contactsLoaded, setContactsLoaded] = useState(false)
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)

  const loadContacts = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setContactState({ status: 'loading' })
    setContactsLoaded(false)
    fetchOncallContacts(
      { institutionId: appliedInstitution || undefined },
      { page: contactPageNumber, pageSize: contactPageSize },
    )
      .then((result) => {
        setContacts(result.items)
        setContactPage(result.page)
        setContactsLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setContactState(
          result.items.length === 0
            ? {
                status: 'empty',
                title: 'No on-call contacts',
                description:
                  'An institution with no contacts escalates to nobody.',
              }
            : { status: 'empty', title: '', description: '' },
        )
      })
      .catch((error: unknown) => {
        setLoading(false)
        setContactState(stateForError(error))
      })
  }, [appliedInstitution, contactPageNumber, contactPageSize])

  useEffect(() => {
    loadContacts()
  }, [loadContacts])

  // Create contact form.
  const [formInstitution, setFormInstitution] = useState('')
  const [formSeverity, setFormSeverity] = useState<OncallSeverity>('P1')
  const [formRole, setFormRole] = useState<OncallRole>('primary')
  const [formChannel, setFormChannel] = useState<OncallChannel>('email')
  const [formAddress, setFormAddress] = useState('')
  const [formName, setFormName] = useState('')
  const [createState, setCreateState] = useState<DataState | null>(null)
  const [createResult, setCreateResult] = useState<string | null>(null)

  const submitCreate = () => {
    const institution = (formInstitution || appliedInstitution).trim()
    if (!institution || !formAddress.trim()) {
      setCreateState({ status: 'error', message: 'Institution and address are required.' })
      return
    }
    setCreateState({ status: 'loading' })
    createOncallContact(
      {
        institutionId: institution,
        severity: formSeverity,
        role: formRole,
        channel: formChannel,
        address: formAddress.trim(),
        displayName: formName.trim() || undefined,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setCreateResult(
          `Contact created: ${created.displayName || 'Name not reported'} — ${created.severity} ${plainCode(created.role)} by ${plainCode(created.channel)} for ${institutionName(created.institutionId)}.`,
        )
        setCreateState(null)
        setFormAddress('')
        setFormName('')
        loadContacts()
      })
      .catch((error: unknown) => setCreateState(stateForError(error)))
  }

  const toggleContact = (contact: OncallContact) => {
    updateOncallContact(contact.id, { enabled: !contact.enabled }, { idempotencyKey: newIdempotencyKey() })
      .then(() => loadContacts())
      .catch((error: unknown) => setContactState(stateForError(error)))
  }

  // Edit one contact (name, address, channel, role).
  const [editTarget, setEditTarget] = useState<OncallContact | null>(null)
  const [editForm, setEditForm] = useState({ displayName: '', address: '', channel: 'email' as OncallChannel, role: 'primary' as OncallRole })
  const [editState, setEditState] = useState<DataState | null>(null)
  const [editResult, setEditResult] = useState<string | null>(null)

  const startEdit = (contact: OncallContact) => {
    setEditTarget(contact)
    setEditForm({
      displayName: contact.displayName ?? '',
      address: contact.address,
      channel: contact.channel,
      role: contact.role,
    })
    setEditState(null)
  }

  const submitEdit = () => {
    if (!editTarget) return
    if (!editForm.address.trim()) {
      setEditState({ status: 'error', message: 'An address is required.' })
      return
    }
    setEditState({ status: 'loading' })
    updateOncallContact(
      editTarget.id,
      {
        displayName: editForm.displayName.trim() || undefined,
        address: editForm.address.trim(),
        channel: editForm.channel,
        role: editForm.role,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((saved) => {
        setEditResult(`Contact updated: ${saved.displayName || maskAddress(saved.address)} (${saved.severity} ${plainCode(saved.role)}).`)
        setEditState(null)
        setEditTarget(null)
        loadContacts()
      })
      .catch((error: unknown) => setEditState(stateForError(error)))
  }

  // Test escalation raise.
  const [testSeverity, setTestSeverity] = useState<OncallSeverity>('P3')
  const [testTitle, setTestTitle] = useState('Test page — please acknowledge')
  const [testState, setTestState] = useState<DataState | null>(null)
  const [testResult, setTestResult] = useState<string | null>(null)

  const submitTest = () => {
    if (!appliedInstitution) {
      setTestState({ status: 'error', message: 'Choose an institution above first — a test page needs a real contact chain.' })
      return
    }
    if (!testTitle.trim()) {
      setTestState({ status: 'error', message: 'A title is required.' })
      return
    }
    setTestState({ status: 'loading' })
    raiseOncallEscalation(
      { institutionId: appliedInstitution, severity: testSeverity, title: testTitle.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((raised) => {
        setTestResult(
          `Test escalation raised for ${institutionName(appliedInstitution)} (${raised.severity}, ${plainCode(raised.status)}).`,
        )
        setTestState(null)
        loadEscalations()
      })
      .catch((error: unknown) => setTestState(stateForError(error)))
  }

  // Policies.
  const [policies, setPolicies] = useState<OncallPolicy[]>([])
  const [policyState, setPolicyState] = useState<DataState>({ status: 'loading' })
  const [policiesLoaded, setPoliciesLoaded] = useState(false)
  const [policySeverity, setPolicySeverity] = useState<OncallSeverity>('P1')
  const [policyAckMinutes, setPolicyAckMinutes] = useState('')
  const [policyEscalationMinutes, setPolicyEscalationMinutes] = useState('')
  const [policyNextBusinessDay, setPolicyNextBusinessDay] = useState(false)
  const [policySaveState, setPolicySaveState] = useState<DataState | null>(null)
  const [policyResult, setPolicyResult] = useState<string | null>(null)

  const loadPolicies = useCallback(() => {
    setPolicyState({ status: 'loading' })
    setPoliciesLoaded(false)
    fetchOncallPolicies(appliedInstitution || undefined)
      .then((rows) => {
        setPolicies(rows)
        setPoliciesLoaded(true)
        setPolicyState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => setPolicyState(stateForError(error)))
  }, [appliedInstitution])

  useEffect(() => {
    loadPolicies()
  }, [loadPolicies])

  const submitPolicy = () => {
    const ack = Number(policyAckMinutes)
    const escalation = Number(policyEscalationMinutes)
    if (!Number.isFinite(ack) || ack <= 0 || (!policyNextBusinessDay && (!Number.isFinite(escalation) || escalation <= ack))) {
      setPolicySaveState({
        status: 'error',
        message: 'Ack minutes must be positive and escalation minutes greater than ack (or next business day).',
      })
      return
    }
    setPolicySaveState({ status: 'loading' })
    putOncallPolicy(
      policySeverity,
      {
        institutionId: appliedInstitution || undefined,
        ackSeconds: Math.round(ack * 60),
        escalationSeconds: policyNextBusinessDay ? undefined : Math.round(escalation * 60),
        escalationNextBusinessDay: policyNextBusinessDay,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((saved) => {
        setPolicyResult(
          `${saved.severity} policy saved (${appliedInstitution ? institutionName(appliedInstitution) : 'platform-wide'}): acknowledge in ${formatSeconds(saved.ackSeconds)}, escalate ${
            saved.escalationNextBusinessDay ? 'next business day' : formatSeconds(saved.escalationSeconds)
          }.`,
        )
        setPolicySaveState(null)
        loadPolicies()
      })
      .catch((error: unknown) => setPolicySaveState(stateForError(error)))
  }

  // Escalations.
  const [escalations, setEscalations] = useState<OncallEscalation[]>([])
  const [escalationState, setEscalationState] = useState<DataState>({ status: 'loading' })
  const [escalationsLoaded, setEscalationsLoaded] = useState(false)
  const [ackResult, setAckResult] = useState<string | null>(null)

  const loadEscalations = useCallback(() => {
    setEscalationState({ status: 'loading' })
    setEscalationsLoaded(false)
    fetchOncallEscalations({ institutionId: appliedInstitution || undefined }, { page: 1, pageSize: 25 })
      .then((result) => {
        setEscalations(result.items)
        setEscalationsLoaded(true)
        setEscalationState(
          result.items.length === 0
            ? { status: 'empty', title: 'No escalations', description: 'No alert escalations recorded yet.' }
            : { status: 'empty', title: '', description: '' },
        )
      })
      .catch((error: unknown) => setEscalationState(stateForError(error)))
  }, [appliedInstitution])

  useEffect(() => {
    loadEscalations()
  }, [loadEscalations])

  const ack = (escalation: OncallEscalation) => {
    ackOncallEscalation(escalation.id, { idempotencyKey: newIdempotencyKey() })
      .then((acked) => {
        setAckResult(`Escalation acknowledged${acked.ackLate ? ' (late)' : ''}.`)
        loadEscalations()
      })
      .catch((error: unknown) => setEscalationState(stateForError(error)))
  }

  const refreshAll = () => {
    loadContacts()
    loadPolicies()
    loadEscalations()
  }

  const visibleContacts = contacts.filter((row) => !contactSearch.trim() || [row.displayName, institutionName(row.institutionId), row.severity, row.role, row.channel, row.address].filter(Boolean).join(' ').toLowerCase().includes(contactSearch.trim().toLowerCase()))
  return (
    <>
      <PageHeader
        title="On-call"
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={refreshAll} />

      <p role="status" className="mb-4 rounded-[var(--radius-panel)] border border-warning/40 bg-canvas-elevated px-4 py-3 text-sm text-fg">Email paging is configured and works. SMS is not configured (held until incorporation) — SMS contacts will not be paged. Webhook is not configured.</p>
      <MetricsRow>
        <MetricCard label="Contacts" value={contacts.length} hint="On this page" />
        <MetricCard label="Enabled contacts" value={contacts.filter((c) => c.enabled).length} hint="On this page" />
        <MetricCard label="Timer policies" value={policies.length} hint={appliedInstitution ? institutionName(appliedInstitution) : 'Platform-wide'} />
        <MetricCard label="Escalations waiting" value={escalations.filter((e) => e.status !== 'acknowledged').length} hint="On this page · not yet acknowledged" />
      </MetricsRow>

      {visibleContacts.length > 0 || escalations.length > 0 ? (
      <div className="mb-4 grid items-start gap-4 grid-12 lg:grid-12-3">
        {visibleContacts.length > 0 ? <BreakdownDonut title="Contacts shown by severity" rows={visibleContacts} labelOf={(c) => c.severity} centreLabel="shown" /> : null}
        {visibleContacts.length > 0 ? <BreakdownDonut title="Contacts shown by channel" rows={visibleContacts} labelOf={(c) => plainCode(c.channel) === 'SMS' ? 'SMS channel' : plainCode(c.channel)} centreLabel="shown" /> : null}
        {escalations.length > 0 ? <BreakdownDonut title="Escalations by status" rows={escalations} labelOf={(e) => plainCode(e.status)} centreLabel="escalations" /> : null}
      </div>
      ) : null}
      {(() => { const byAddr=new Map<string,Set<string>>(); contacts.filter(c=>c.enabled).forEach(c=>{const s=byAddr.get(c.address)??new Set(); s.add(c.role); byAddr.set(c.address,s)}); const solo=[...byAddr.values()].filter(s=>s.size>1).length; const roles=new Set(contacts.filter(c=>c.enabled).map(c=>c.role)); const missing=ROLES.filter(r=>!roles.has(r)); return contacts.length && (solo||missing.length)?<p role="alert" className="mb-4 rounded-[var(--radius-panel)] border border-warning/40 px-4 py-3 text-sm">Coverage warning:{solo?` ${solo} contact${solo===1?'':'s'} hold multiple tiers.`:''}{missing.length?` No enabled ${missing.map((r)=>plainCode(r)).join(' / ')} contact on this page.`:''}</p>:null })()}
      <LedgerSection>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-64 flex-col gap-1 text-sm text-fg-muted">
            Institution (blank = all)
            {institutionOptions.length > 0 ? (
              <Select
                aria-label="Institution filter"
                selectedKey={institutionId || null}
                onSelectionChange={(key) => setInstitutionId(key == null ? '' : String(key))}
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    {institutionOptions.map((option) => (
                      <ListBox.Item key={option.id} id={option.id} textValue={option.label}>
                        {option.label}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            ) : (
              <Input
                aria-label="Institution ID filter"
                value={institutionId}
                onChange={(e) => setInstitutionId(e.target.value)}
                placeholder="Institution reference"
              />
            )}
          </label>
          <Button
            variant="primary"
            size="sm"
            onPress={() => {
              setContactPageNumber(1)
              setAppliedInstitution(institutionId.trim())
            }}
          >
            Apply institution
          </Button>
        </div>
      </LedgerSection>

      <SectionTabs
        tabs={[
          { id: 'contacts', label: 'Contacts' },
          { id: 'policies', label: 'Policies' },
          { id: 'escalations', label: 'Escalations' },
        ]}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as OncallTab)}
      />

      {activeTab === 'contacts' ? (
      <LedgerSection title={<>Escalation contacts</>}>
<div className="flex flex-col gap-3">
          <FilterBar>
            <FilterField label="Search contacts by name">
              <Input aria-label="Search contacts" placeholder="Name, institution, channel or address" value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} />
            </FilterField>
          </FilterBar>
          {contactState.status === 'loading' && !contactsLoaded ? (
            <SkeletonTable cols={8} />
          ) : contacts.length === 0 ? (
            <DataStateView state={contactState} onRetry={loadContacts} />
          ) : (
            <>
              <ExportShareBar filename="oncall-contacts.csv" headers={['contact','institution','severity','role','channel','address','enabled']} rows={visibleContacts.map((c) => [c.displayName ?? 'Name not reported', institutionName(c.institutionId), c.severity, plainCode(c.role), plainCode(c.channel), maskAddress(c.address), c.enabled ? 'yes' : 'no'])} />
              <LedgerTable label="On-call contacts">
                  <thead>
                    <tr>
                      <th scope="col">Contact</th>
                    <th scope="col">Institution</th>
                    <th scope="col">Severity</th>
                    <th scope="col">Role</th>
                    <th scope="col">Channel</th>
                    <th scope="col">Address</th>
                    <th scope="col">Enabled</th>
                    <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleContacts.length === 0 ? (
                      <tr><td colSpan={8} className="py-6 text-center text-sm text-fg-muted">
                        No contacts match your search.{' '}
                        <button type="button" className="font-semibold text-accent underline" onClick={() => setContactSearch('')}>Clear search</button>
                      </td></tr>
                    ) : null}
                    {visibleContacts.map((row) => (
                      <tr key={row.id}>
                        <td>
                          {row.displayName || 'Name not reported'}
                        </td>
                        <td>{institutionName(row.institutionId)}</td>
                        <td>{row.severity}</td>
                        <td>{plainCode(row.role)}</td>
                        <td>{plainCode(row.channel)}</td>
                        <td title="Masked — edit (admin) to view/change">{maskAddress(row.address)}</td>
                        <td><StatusBadge status={row.enabled ? 'active' : 'inactive'}>{row.enabled ? 'Enabled' : 'Disabled'}</StatusBadge></td>
                        <td>
                          <RoleGate action="mutate">
                          <div className="flex gap-2">
                            <Button variant="secondary" size="sm" onPress={() => startEdit(row)}>
                              Edit
                            </Button>
                            <Button variant="secondary" size="sm" onPress={() => toggleContact(row)}>
                              {row.enabled ? 'Disable' : 'Enable'}
                            </Button>
                          </div>
                          </RoleGate>
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </LedgerTable>
              <PaginationControls
                page={contactPage}
                onPageChange={setContactPageNumber}
                onPageSizeChange={(size) => {
                  setContactPageSize(size)
                  setContactPageNumber(1)
                }}
              />
            </>
          )}

          {editTarget ? (
            <Modal open title="Edit contact" eyebrow={institutionName(editTarget.institutionId)} onClose={() => setEditTarget(null)}>
            <div className="flex flex-col gap-3">
              <p className="text-sm">
                {institutionName(editTarget.institutionId)} · {editTarget.severity}. Institution and
                severity cannot change.
              </p>
              <div className="grid gap-3 grid-12 md:grid-12-4">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Display name
                  <Input aria-label="Edit contact display name" value={editForm.displayName} onChange={(e) => setEditForm({ ...editForm, displayName: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Address *
                  <Input aria-label="Edit contact address" value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} />
                </label>
                <Picker label="Edit contact channel" value={editForm.channel} options={CHANNELS} onChange={(v) => setEditForm({ ...editForm, channel: v as OncallChannel })} />
                <Picker label="Edit contact role" value={editForm.role} options={ROLES} onChange={(v) => setEditForm({ ...editForm, role: v as OncallRole })} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm" isDisabled={!editForm.address.trim()} onPress={submitEdit}>
                  Save contact
                </Button>
                {!editForm.address.trim() ? <span className="text-sm text-fg-muted">An address is required.</span> : null}
                <Button variant="secondary" size="sm" onPress={() => setEditTarget(null)}>
                  Cancel
                </Button>
              </div>
              {editState ? <DataStateView state={editState} /> : null}
            </div>
            </Modal>
          ) : null}
          {editResult ? <p className="text-sm text-fg">{editResult}</p> : null}

          <RoleGate action="mutate">
          <div className="flex flex-col gap-3 border-t border-line pt-3">
<p className="text-sm font-medium">Add a contact</p>
            <div className="grid gap-3 grid-12 md:grid-12-3">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Institution (by name) *
                {institutionOptions.length > 0 ? (
                  <Select
                    aria-label="Contact institution"
                    selectedKey={formInstitution || null}
                    onSelectionChange={(key) => setFormInstitution(key == null ? '' : String(key))}
                  >
                    <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
                    <Select.Popover>
                      <ListBox>
                        {institutionOptions.map((option) => (
                          <ListBox.Item key={option.id} id={option.id} textValue={option.label}>{option.label}</ListBox.Item>
                        ))}
                      </ListBox>
                    </Select.Popover>
                  </Select>
                ) : (
                  <Input
                    aria-label="Contact institution ID"
                    value={formInstitution}
                    onChange={(e) => setFormInstitution(e.target.value)}
                    placeholder="Institution reference"
                  />
                )}
              </label>
              <Picker
                label="Contact severity"
                value={formSeverity}
                options={SEVERITIES}
                onChange={(v) => setFormSeverity(v as OncallSeverity)}
              />
              <Picker
                label="Contact role"
                value={formRole}
                options={ROLES}
                onChange={(v) => setFormRole(v as OncallRole)}
              />
              <Picker
                label="Contact channel"
                value={formChannel}
                options={CHANNELS}
                onChange={(v) => setFormChannel(v as OncallChannel)}
              />
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Address *
                <Input
                  aria-label="Contact address"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="email, +E.164 phone, or https webhook"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Display name (optional)
                <Input
                  aria-label="Contact display name"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Primary on-call"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                isDisabled={!(formInstitution || appliedInstitution).trim() || !formAddress.trim()}
                onPress={submitCreate}
              >
                Create contact
              </Button>
              {!(formInstitution || appliedInstitution).trim() || !formAddress.trim() ? (
                <span className="text-sm text-fg-muted">Choose an institution and enter an address first.</span>
              ) : null}
            </div>
            {createState ? <DataStateView state={createState} /> : null}
            {createResult ? <p className="text-sm text-fg">{createResult}</p> : null}
          </div>
          </RoleGate>
        </div>
      </LedgerSection>
      ) : null}

      {activeTab === 'policies' ? (
      <LedgerSection title={<>Timer policies{appliedInstitution ? ` — ${institutionName(appliedInstitution)}` : ' — platform-wide'}</>}>
<div className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
Defaults: P1 acknowledge 5 min, escalate 10 min · P2 15/30 min · P3 4 hours, then next business day.
          </p>
          {policyState.status === 'loading' || !policiesLoaded ? (
            <DataStateView state={policyState} onRetry={loadPolicies} />
          ) : (
            <LedgerTable label="On-call timer policies">
                <thead>
                  <tr>
                    <th scope="col">Severity</th>
                  <th scope="col">Acknowledge within</th>
                  <th scope="col">Escalate after</th>
                  <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {policies.map((row) => (
                    <tr key={row.severity}>
                      <td>{row.severity}</td>
                      <td>{formatSeconds(row.ackSeconds)}</td>
                      <td>
                        {row.escalationNextBusinessDay
                          ? 'next business day'
                          : formatSeconds(row.escalationSeconds)}
                      </td>
                      <td>{plainCode(row.source)}</td>
                    </tr>
                  ))}
                </tbody>
            </LedgerTable>
          )}
          <RoleGate action="mutate">
          <div className="flex flex-col gap-3 border-t border-line pt-3">
<p className="text-sm font-medium">Save a policy for {appliedInstitution ? institutionName(appliedInstitution) : 'the platform'}</p>
            <div className="grid gap-3 grid-12 md:grid-12-4">
              <Picker
                label="Policy severity"
                value={policySeverity}
                options={SEVERITIES}
                onChange={(v) => setPolicySeverity(v as OncallSeverity)}
              />
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Ack minutes *
                <Input
                  aria-label="Policy ack minutes"
                  placeholder="e.g. 5"
                  value={policyAckMinutes}
                  onChange={(e) => setPolicyAckMinutes(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Escalation minutes *
                <Input
                  aria-label="Policy escalation minutes"
                  placeholder="e.g. 10"
                  value={policyEscalationMinutes}
                  onChange={(e) => setPolicyEscalationMinutes(e.target.value)}
                  disabled={policyNextBusinessDay}
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-fg-muted">
                <input
                  type="checkbox"
                  aria-label="Escalate next business day"
                  checked={policyNextBusinessDay}
                  onChange={(e) => setPolicyNextBusinessDay(e.target.checked)}
                />
                Escalate next business day
              </label>
            </div>
            <div>
              <Button
                variant="primary"
                size="sm"
                isDisabled={
                  !policyAckMinutes.trim() ||
                  Number(policyAckMinutes) <= 0 ||
                  (!policyNextBusinessDay &&
                    (!policyEscalationMinutes.trim() ||
                      Number(policyEscalationMinutes) <= Number(policyAckMinutes)))
                }
                onPress={submitPolicy}
              >
                Save policy
              </Button>
            </div>
            {policySaveState ? <DataStateView state={policySaveState} /> : null}
            {policyResult ? <p className="text-sm text-fg">{policyResult}</p> : null}
          </div>
          </RoleGate>
        </div>
      </LedgerSection>
      ) : null}

      {activeTab === 'escalations' ? (
      <LedgerSection title={<>Escalations</>}>
<div className="flex flex-col gap-3">
          {escalationState.status === 'loading' || !escalationsLoaded ? (
            <DataStateView state={escalationState} onRetry={loadEscalations} />
          ) : escalations.length === 0 ? (
            <DataStateView state={escalationState} onRetry={loadEscalations} />
          ) : (
            <LedgerTable label="On-call escalations">
                <thead>
                  <tr>
                    <th scope="col">Alert</th>
                  <th scope="col">Severity</th>
                  <th scope="col">Status</th>
                  <th scope="col">Raised</th>
                  <th scope="col">Ack deadline</th>
                  <th scope="col">Escalation deadline</th>
                  <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {escalations.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {row.title}{' '}
                      </td>
                      <td>{row.severity}</td>
                      <td>
                        <StatusBadge status={row.status === 'acknowledged' ? 'resolved' : row.status === 'ack_overdue' ? 'critical' : 'open'}>
                          {plainCode(row.status)}
                          {row.ackLate ? ' (late)' : ''}
                        </StatusBadge>
                      </td>
                      <td>{formatLagosTime(row.raisedAt) ?? '—'}</td>
                      <td>{formatLagosTime(row.ackDeadline) ?? '—'}</td>
                      <td>{formatLagosTime(row.escalationDeadline) ?? '—'}</td>
                      <td>
                        {row.status !== 'acknowledged' ? (
                          <RoleGate action="operate">
                            <Button variant="secondary" size="sm" onPress={() => ack(row)}>
                              Acknowledge
                            </Button>
                          </RoleGate>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
            </LedgerTable>
          )}
          {ackResult ? <p className="text-sm text-fg">{ackResult}</p> : null}
          <RoleGate action="operate">
          <div className="flex flex-col gap-3 border-t border-line pt-3">
<p className="text-sm font-medium">Test escalation{appliedInstitution ? ` — ${institutionName(appliedInstitution)}` : ''}</p>
            <div className="grid gap-3 grid-12 md:grid-12-3">
              <Picker label="Test severity" value={testSeverity} options={SEVERITIES} onChange={(v) => setTestSeverity(v as OncallSeverity)} />
              <label className="flex flex-col gap-1 text-sm text-fg-muted md:col-span-8">
                Title
                <Input aria-label="Test escalation title" value={testTitle} onChange={(e) => setTestTitle(e.target.value)} />
              </label>
            </div>
            <div>
              <Button variant="primary" size="sm" isDisabled={!appliedInstitution || !testTitle.trim()} onPress={submitTest}>
                Raise test escalation
              </Button>
            </div>
            {testState ? <DataStateView state={testState} /> : null}
            {testResult ? <p className="text-sm text-fg">{testResult}</p> : null}
          </div>
          </RoleGate>
        </div>
      </LedgerSection>
      ) : null}
    </>
  )
}
