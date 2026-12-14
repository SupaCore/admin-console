import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Input, ListBox, Select, Table } from '@heroui/react'
import {
  DataStateView,
  PageHeader,
  PaginationControls,
  SectionTabs,
  StatusBadge,
  stateForError,
  type DataState,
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
import { shortId, useInstitutionNames, useInstitutionOptions } from './wave5-plain'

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
              <ListBox.Item key={option} id={option}>
                {option}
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
  const institutionName = useInstitutionNames()
  const institutionOptions = useInstitutionOptions()
  const [activeTab, setActiveTab] = useState<OncallTab>('contacts')
  const [institutionId, setInstitutionId] = useState('')
  const [appliedInstitution, setAppliedInstitution] = useState('')

  // Contacts.
  const [contacts, setContacts] = useState<OncallContact[]>([])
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
                  'No contacts match. An institution with no contacts escalates to nobody — add primary, secondary and incident contacts below.',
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
      setCreateState({ status: 'error', message: 'Institution ID and address are required.' })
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
          `Contact ${created.id} created: ${created.severity} ${created.role} via ${created.channel} for ${created.institutionId}.`,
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
        setEditResult(`Contact updated: ${saved.displayName || saved.address} (${saved.severity} ${saved.role}).`)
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
          `Test escalation raised for ${institutionName(appliedInstitution)} (${raised.severity}, ${raised.status.replace(/_/g, ' ')}). Acknowledge it below to close the loop. Pages are recorded, not yet sent.`,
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
  const [policyAckMinutes, setPolicyAckMinutes] = useState('5')
  const [policyEscalationMinutes, setPolicyEscalationMinutes] = useState('10')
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
          `${saved.severity} policy saved (${appliedInstitution || 'platform-wide'}): ack ${formatSeconds(saved.ackSeconds)}, escalate ${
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
        setAckResult(`Escalation ${acked.id} acknowledged${acked.ackLate ? ' (late)' : ''}.`)
        loadEscalations()
      })
      .catch((error: unknown) => setEscalationState(stateForError(error)))
  }

  const refreshAll = () => {
    loadContacts()
    loadPolicies()
    loadEscalations()
  }

  return (
    <>
      <PageHeader
        title="On-call"
        description="Who gets paged for each institution, how fast they must acknowledge, and what is escalating now."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={refreshAll} />

      <Alert className="mb-4">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>Pages are recorded, not yet sent</Alert.Title>
          <Alert.Description>
            Escalations run on schedule and every attempt is recorded, but pages are not actually
            sent yet. Nobody is paged until delivery is wired — do not rely on this for live
            incidents until then.
          </Alert.Description>
        </Alert.Content>
      </Alert>

      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Content className="flex flex-wrap items-end gap-3">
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
                      <ListBox.Item key={option.id} id={option.id}>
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
                placeholder="Institution ID"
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
        </Card.Content>
      </Card>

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
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Escalation contacts</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          {contactState.status === 'loading' || !contactsLoaded ? (
            <DataStateView state={contactState} onRetry={loadContacts} />
          ) : contacts.length === 0 ? (
            <DataStateView state={contactState} onRetry={loadContacts} />
          ) : (
            <>
              <Table aria-label="On-call contacts">
                <Table.Content>
                  <Table.Header>
                    <Table.Column isRowHeader>Contact</Table.Column>
                    <Table.Column>Institution</Table.Column>
                    <Table.Column>Severity</Table.Column>
                    <Table.Column>Role</Table.Column>
                    <Table.Column>Channel</Table.Column>
                    <Table.Column>Address</Table.Column>
                    <Table.Column>Enabled</Table.Column>
                    <Table.Column>Action</Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {contacts.map((row) => (
                      <Table.Row key={row.id}>
                        <Table.Cell>
                          {row.displayName || <span className="font-mono">{row.id}</span>}
                        </Table.Cell>
                        <Table.Cell>{institutionName(row.institutionId)}</Table.Cell>
                        <Table.Cell>{row.severity}</Table.Cell>
                        <Table.Cell>{row.role}</Table.Cell>
                        <Table.Cell>{row.channel}</Table.Cell>
                        <Table.Cell>{row.address}</Table.Cell>
                        <Table.Cell><StatusBadge status={row.enabled ? 'active' : 'inactive'}>{row.enabled ? 'Enabled' : 'Disabled'}</StatusBadge></Table.Cell>
                        <Table.Cell>
                          <div className="flex gap-2">
                            <Button variant="secondary" size="sm" onPress={() => startEdit(row)}>
                              Edit
                            </Button>
                            <Button variant="secondary" size="sm" onPress={() => toggleContact(row)}>
                              {row.enabled ? 'Disable' : 'Enable'}
                            </Button>
                          </div>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table>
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
            <div className="flex flex-col gap-3 border-t border-line pt-3">
              <p className="text-sm">
                Edit contact for {institutionName(editTarget.institutionId)} ({editTarget.severity}).
                Institution and severity stay fixed — to move a contact, create the new one and
                disable the old.
              </p>
              <div className="grid gap-3 md:grid-cols-4">
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Display name
                  <Input aria-label="Edit contact display name" value={editForm.displayName} onChange={(e) => setEditForm({ ...editForm, displayName: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1 text-sm text-fg-muted">
                  Address
                  <Input aria-label="Edit contact address" value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} />
                </label>
                <Picker label="Edit contact channel" value={editForm.channel} options={CHANNELS} onChange={(v) => setEditForm({ ...editForm, channel: v as OncallChannel })} />
                <Picker label="Edit contact role" value={editForm.role} options={ROLES} onChange={(v) => setEditForm({ ...editForm, role: v as OncallRole })} />
              </div>
              <div className="flex gap-2">
                <Button variant="primary" size="sm" onPress={submitEdit}>
                  Save contact
                </Button>
                <Button variant="secondary" size="sm" onPress={() => setEditTarget(null)}>
                  Cancel
                </Button>
              </div>
              {editState ? <DataStateView state={editState} /> : null}
            </div>
          ) : null}
          {editResult ? <p className="text-sm text-fg">{editResult}</p> : null}

          <RoleGate action="mutate">
          <div className="flex flex-col gap-3 border-t border-line pt-3">
            <p className="text-sm text-fg-muted">
              Add a contact (admin only). Institution and severity are fixed once created — to move
              a contact, create the new one and disable the old.
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Institution ID
                <Input
                  aria-label="Contact institution ID"
                  value={formInstitution}
                  onChange={(e) => setFormInstitution(e.target.value)}
                  placeholder={appliedInstitution || 'institution id'}
                />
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
                Address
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
            <div>
              <Button variant="primary" size="sm" onPress={submitCreate}>
                Create contact
              </Button>
            </div>
            {createState ? <DataStateView state={createState} /> : null}
            {createResult ? <p className="text-sm text-fg">{createResult}</p> : null}
          </div>
          </RoleGate>
        </Card.Content>
      </Card>
      ) : null}

      {activeTab === 'policies' ? (
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Timer policies{appliedInstitution ? ` — ${institutionName(appliedInstitution)}` : ' — platform-wide'}</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <p className="text-sm text-fg-muted">
            The timers in force: an institution's own policy wins, then the platform policy, then
            the defaults (P1 acknowledge in 5 minutes, escalate at 10; P2 15/30; P3 4 hours, then
            next business day). Operational targets, not contractual SLAs.
          </p>
          {policyState.status === 'loading' || !policiesLoaded ? (
            <DataStateView state={policyState} onRetry={loadPolicies} />
          ) : (
            <Table aria-label="On-call timer policies">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Severity</Table.Column>
                  <Table.Column>Acknowledge within</Table.Column>
                  <Table.Column>Escalate after</Table.Column>
                  <Table.Column>Source</Table.Column>
                </Table.Header>
                <Table.Body>
                  {policies.map((row) => (
                    <Table.Row key={row.severity}>
                      <Table.Cell>{row.severity}</Table.Cell>
                      <Table.Cell>{formatSeconds(row.ackSeconds)}</Table.Cell>
                      <Table.Cell>
                        {row.escalationNextBusinessDay
                          ? 'next business day'
                          : formatSeconds(row.escalationSeconds)}
                      </Table.Cell>
                      <Table.Cell>{row.source}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          )}
          <div className="flex flex-col gap-3 border-t border-line pt-3">
            <p className="text-sm text-fg-muted">
              Save a policy (admin only) for {appliedInstitution ? institutionName(appliedInstitution) : 'the platform (all institutions)'}.
            </p>
            <div className="grid gap-3 md:grid-cols-4">
              <Picker
                label="Policy severity"
                value={policySeverity}
                options={SEVERITIES}
                onChange={(v) => setPolicySeverity(v as OncallSeverity)}
              />
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Ack minutes
                <Input
                  aria-label="Policy ack minutes"
                  value={policyAckMinutes}
                  onChange={(e) => setPolicyAckMinutes(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">
                Escalation minutes
                <Input
                  aria-label="Policy escalation minutes"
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
              <Button variant="primary" size="sm" onPress={submitPolicy}>
                Save policy
              </Button>
            </div>
            {policySaveState ? <DataStateView state={policySaveState} /> : null}
            {policyResult ? <p className="text-sm text-fg">{policyResult}</p> : null}
          </div>
        </Card.Content>
      </Card>
      ) : null}

      {activeTab === 'escalations' ? (
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Escalations</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          {escalationState.status === 'loading' || !escalationsLoaded ? (
            <DataStateView state={escalationState} onRetry={loadEscalations} />
          ) : escalations.length === 0 ? (
            <DataStateView state={escalationState} onRetry={loadEscalations} />
          ) : (
            <Table aria-label="On-call escalations">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Alert</Table.Column>
                  <Table.Column>Severity</Table.Column>
                  <Table.Column>Status</Table.Column>
                  <Table.Column>Raised</Table.Column>
                  <Table.Column>Ack deadline</Table.Column>
                  <Table.Column>Escalation deadline</Table.Column>
                  <Table.Column>Action</Table.Column>
                </Table.Header>
                <Table.Body>
                  {escalations.map((row) => (
                    <Table.Row key={row.id}>
                      <Table.Cell>
                        {row.title} <span className="font-mono text-fg-muted">({shortId(row.alertId)})</span>
                      </Table.Cell>
                      <Table.Cell>{row.severity}</Table.Cell>
                      <Table.Cell>
                        <StatusBadge status={row.status === 'acknowledged' ? 'resolved' : row.status === 'ack_overdue' ? 'critical' : 'open'}>
                          {row.status.replace(/_/g, ' ')}
                          {row.ackLate ? ' (late)' : ''}
                        </StatusBadge>
                      </Table.Cell>
                      <Table.Cell>{formatLagosTime(row.raisedAt) ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(row.ackDeadline) ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(row.escalationDeadline) ?? '—'}</Table.Cell>
                      <Table.Cell>
                        {row.status !== 'acknowledged' ? (
                          <Button variant="secondary" size="sm" onPress={() => ack(row)}>
                            Acknowledge
                          </Button>
                        ) : (
                          '—'
                        )}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          )}
          {ackResult ? <p className="text-sm text-fg">{ackResult}</p> : null}
          <div className="flex flex-col gap-3 border-t border-line pt-3">
            <p className="text-sm text-fg-muted">
              Raise a test escalation for {appliedInstitution ? institutionName(appliedInstitution) : 'the institution chosen above'} to
              prove the contact chain. Pages are recorded, not yet sent.
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              <Picker label="Test severity" value={testSeverity} options={SEVERITIES} onChange={(v) => setTestSeverity(v as OncallSeverity)} />
              <label className="flex flex-col gap-1 text-sm text-fg-muted md:col-span-2">
                Title
                <Input aria-label="Test escalation title" value={testTitle} onChange={(e) => setTestTitle(e.target.value)} />
              </label>
            </div>
            <div>
              <Button variant="primary" size="sm" onPress={submitTest}>
                Raise test escalation
              </Button>
            </div>
            {testState ? <DataStateView state={testState} /> : null}
            {testResult ? <p className="text-sm text-fg">{testResult}</p> : null}
          </div>
        </Card.Content>
      </Card>
      ) : null}
    </>
  )
}
