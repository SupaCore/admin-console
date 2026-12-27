import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Input, ListBox, Select } from '@heroui/react'
import {
  DataStateView,
  FilterBar,
  FilterField,
  LedgerSection,
  LedgerTable,
  Modal,
  PageHeader,
  PaginationControls,
  SkeletonTable,
  StatusBadge,
  drawerButtonClass,
  stateForError,
  type DataState,
} from '../components/ui'
import { NamePicker, TextField } from '../components/forms'
import { RoleGate, useSessionUser } from '../auth/session-context'
import RefreshBar from '../components/RefreshBar'
import {
  ADMIN_ROLES,
  disableUser,
  fetchRbacMatrix,
  fetchUserSessions,
  fetchUsers,
  inviteUser,
  newIdempotencyKey,
  requestRoleChange,
  resetUserMfa,
  revokeSession,
  type AdminUser,
  type ListSummary,
  type PageInfo,
  type RbacMatrix,
  type UserSession,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { groupCount, summaryCount } from '../lib/summaryCounts'
import { cleanText, isValidEmail, plainAction } from './wave5-plain'

/**
 * Users & roles (`/users`) — Wave B redesign. Name-first
 * reactive search with role/MFA filters, invite / disable /
 * MFA-reset / role change in form modals (all dual control; the
 * lifecycle filings fail closed 503 until the Keycloak Admin
 * service account is configured, and that message is shown
 * as-is), sessions inline per person, and the role matrix as a
 * table when the backend returns it.
 */
const INTERNAL = /^(offline_access|uma_authorization|default-roles.*|account|profile|email|openid)$/i
export const businessRoles = (roles?: string[]) => (roles ?? []).filter((r) => !INTERNAL.test(r.trim()))
const ROLE_LABEL: Record<string,string> = { admin:'Super Admin', ops:'Operations', operator:'Operations', treasury:'Treasury', compliance:'Compliance Officer', auditor:'Auditor', audit:'Auditor', 'read-only':'Read Only', issuer:'Issuer', developer:'Developer' }
export const roleLabel = (r:string) => ROLE_LABEL[r.toLowerCase()] ?? r.replace(/[-_]+/g,' ').replace(/\b\w/g,(c)=>c.toUpperCase())
const ROLE_PERMS: Record<string,string> = { 'Super Admin':'Full console access and dual-control filings.', 'Operations Admin':'Operations and administration.', 'Settlement Operator':'Settlement operations.', 'Treasury Operator':'Treasury operations.', 'Compliance Officer':'Compliance review and approval decisions.', Auditor:'Read-only audit access.', 'Read-only':'View only, no changes.' }

export default function Users() {
  const sessionUser = useSessionUser()
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<AdminUser[]>([])
  const [listSummary, setListSummary] = useState<ListSummary | undefined>(undefined)
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [mfaFilter, setMfaFilter] = useState('')

  const load = useCallback(() => {
    setLoading(true)
    if (!loaded) setState({ status: 'loading' })
    fetchUsers({ page: pageNumber, pageSize })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setListSummary(result.meta?.summary)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        if (result.items.length === 0) {
          setState({ status: 'empty', title: 'No users signed in', description: '' })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [pageNumber, pageSize, loaded])

  useEffect(() => {
    load()
  }, [load])

  const [matrix, setMatrix] = useState<RbacMatrix | null>(null)
  useEffect(() => {
    fetchRbacMatrix()
      .then(setMatrix)
      .catch(() => setMatrix(null))
  }, [])

  // Role change modal (dual control filing).
  const [roleOpen, setRoleOpen] = useState(false)
  const [roleUserId, setRoleUserId] = useState('')
  const [roleChoice, setRoleChoice] = useState('')
  const [roleReason, setRoleReason] = useState('')
  const [roleBusy, setRoleBusy] = useState(false)
  const [roleError, setRoleError] = useState<string | null>(null)
  const [roleResult, setRoleResult] = useState<string | null>(null)

  const submitRoleChange = () => {
    if (!roleUserId || !roleChoice || !roleReason.trim()) {
      setRoleError('Person, role and a reason are all required.')
      return
    }
    setRoleBusy(true)
    setRoleError(null)
    requestRoleChange(
      roleUserId,
      { roles: [roleChoice], reason: roleReason.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setRoleResult(
          `Role-change request created (approval ${created.approvalId}). A different person must approve it in Approvals; on approval all of the subject's live sessions are revoked.`,
        )
        setRoleOpen(false)
        setRoleChoice('')
        setRoleReason('')
      })
      .catch((error: unknown) => {
        const mapped = stateForError(error)
        setRoleError(
          mapped.status === 'error' || mapped.status === 'forbidden'
            ? (mapped.message ?? 'The request failed. Nothing changed.')
            : 'The request failed. Nothing changed.',
        )
      })
      .finally(() => setRoleBusy(false))
  }

  // Invite / disable / MFA reset (dual control filings).
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteReason, setInviteReason] = useState('')
  const [lifecycle, setLifecycle] = useState<null | 'disable' | 'mfa-reset'>(null)
  const [lifecycleUserId, setLifecycleUserId] = useState('')
  const [lifecycleReason, setLifecycleReason] = useState('')
  const [lifecycleBusy, setLifecycleBusy] = useState(false)
  const [lifecycleError, setLifecycleError] = useState<string | null>(null)
  const [lifecycleResult, setLifecycleResult] = useState<string | null>(null)

  const errorText = (error: unknown): string => {
    const mapped = stateForError(error)
    if (mapped.status === 'unavailable') return mapped.detail
    if (mapped.status === 'error' || mapped.status === 'forbidden' || mapped.status === 'not-found')
      return mapped.message ?? 'The request failed. Nothing changed.'
    return 'The request failed. Nothing changed.'
  }

  const inviteValid = isValidEmail(inviteEmail) && Boolean(inviteReason.trim())
  const [inviteTouched, setInviteTouched] = useState(false)
  const isSelf = (u: { id: string; subject?: string }) =>
    Boolean(sessionUser && (u.id === sessionUser.sub || u.subject === sessionUser.sub))
  const submitInvite = () => {
    if (!isValidEmail(inviteEmail)) {
      setLifecycleError('Enter a valid email address.')
      return
    }
    if (!inviteReason.trim()) {
      setLifecycleError('A reason is required.')
      return
    }
    setLifecycleBusy(true)
    setLifecycleError(null)
    inviteUser(
      { email: inviteEmail.trim(), roles: ['read-only'], reason: inviteReason.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setLifecycleResult(
          `Invite request created for ${inviteEmail.trim()} (approval ${created.approvalId}). A different admin must approve it in Approvals; only then is the account created and the set-password / set-up-MFA email sent.`,
        )
        setInviteOpen(false)
        setInviteEmail('')
        setInviteReason('')
      })
      .catch((error: unknown) => setLifecycleError(errorText(error)))
      .finally(() => setLifecycleBusy(false))
  }

  const lifecycleTarget = items.find((u) => u.id === lifecycleUserId)
  const submitLifecycle = () => {
    if (!lifecycle || !lifecycleUserId || !lifecycleReason.trim()) {
      setLifecycleError('Person and a reason are both required.')
      return
    }
    if (lifecycleTarget && isSelf(lifecycleTarget)) {
      setLifecycleError('You cannot file this against your own account — another admin must file it.')
      return
    }
    setLifecycleBusy(true)
    setLifecycleError(null)
    const file = lifecycle === 'disable' ? disableUser : resetUserMfa
    file(lifecycleUserId, { reason: lifecycleReason.trim() }, { idempotencyKey: newIdempotencyKey() })
      .then((created) => {
        const who = lifecycleTarget ? displayName(lifecycleTarget) : lifecycleUserId
        setLifecycleResult(
          lifecycle === 'disable'
            ? `Disable request created for ${who} (approval ${created.approvalId}). A different admin must approve it in Approvals; only then is the account disabled and logged out everywhere.`
            : `MFA reset request created for ${who} (approval ${created.approvalId}). A different admin must approve it in Approvals; only then must they set up MFA again at next login.`,
        )
        setLifecycle(null)
        setLifecycleReason('')
      })
      .catch((error: unknown) => setLifecycleError(errorText(error)))
      .finally(() => setLifecycleBusy(false))
  }

  // Sessions inline.
  const [sessionTarget, setSessionTarget] = useState<AdminUser | null>(null)
  const [sessions, setSessions] = useState<UserSession[]>([])
  const [sessionState, setSessionState] = useState<DataState | null>(null)
  const [sessionResult, setSessionResult] = useState<string | null>(null)

  const loadSessions = useCallback((user: AdminUser, clearResult = true) => {
    setSessionTarget(user)
    setSessionState({ status: 'loading' })
    if (clearResult) setSessionResult(null)
    fetchUserSessions(user.id)
      .then((result) => {
        setSessions(result.items)
        setSessionState(
          result.items.length === 0
            ? { status: 'empty', title: 'No live sessions', description: '' }
            : null,
        )
      })
      .catch((error: unknown) => setSessionState(stateForError(error)))
  }, [])

  const revoke = (sessionId: string) => {
    if (!sessionTarget) return
    revokeSession(sessionTarget.id, sessionId, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setSessionResult(`Session ${sessionId} revoked — it fails on its next gateway call.`)
        loadSessions(sessionTarget, false)
      })
      .catch((error: unknown) => setSessionState(stateForError(error)))
  }

  const roles = useMemo(
    () => [...new Set(items.flatMap((u) => businessRoles(u.roles)))].sort(),
    [items],
  )
  const filtered = useMemo(
    () =>
      items.filter((row) => {
        const q = query.trim().toLowerCase()
        if (q && !`${row.name ?? ''} ${row.email ?? ''} ${row.subject ?? ''} ${(row.roles ?? []).join(' ')}`.toLowerCase().includes(q))
          return false
        if (roleFilter && !businessRoles(row.roles).includes(roleFilter)) return false
        if (mfaFilter === 'yes' && row.mfa !== true) return false
        if (mfaFilter === 'no' && row.mfa !== false) return false
        return true
      }),
    [items, query, roleFilter, mfaFilter],
  )
  const hasData = loaded && items.length > 0
  const displayName = (u: AdminUser) => u.name || (sessionUser && u.id === sessionUser.sub ? sessionUser.name : '') || (u.subject && !/^[0-9a-f-]{36}$/i.test(u.subject) ? u.subject : 'Name not recorded')
  const selectedUser = items.find((u) => u.id === roleUserId)

  return (
    <>
      <PageHeader
        title="Users & roles"
        breadcrumbs={[{ label: 'Identity' }, { label: 'Users & roles' }]}
        actions={
          <span className="flex flex-wrap items-center gap-2">
          <RoleGate action="mutate" label="Invite user / disable account / reset MFA">
            <span className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onPress={() => { setLifecycleError(null); setInviteOpen(true) }}>Invite user</Button>
              <Button variant="secondary" size="sm" onPress={() => { setLifecycleError(null); setLifecycle('disable') }}>Disable account</Button>
              <Button variant="secondary" size="sm" onPress={() => { setLifecycleError(null); setLifecycle('mfa-reset') }}>Reset MFA</Button>
            </span>
          </RoleGate>
          <RoleGate action="mutate" label="Change role">
            <button
              type="button"
              className={drawerButtonClass('primary')}
              onClick={() => {
                setRoleError(null)
                setRoleOpen(true)
              }}
            >
              Change role
            </button>
          </RoleGate>
          </span>
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
      {lifecycleResult ? (
        <p className="mb-3 text-sm text-fg" role="status">
          {lifecycleResult}{' '}
          <Link className="font-semibold text-accent-text underline" to="/approvals">
            Open Approvals
          </Link>
        </p>
      ) : null}
      {roleResult ? (
        <p className="mb-3 text-sm text-fg" role="status">
          {roleResult}{' '}
          <Link className="font-semibold text-accent-text underline" to="/approvals">
            Open Approvals
          </Link>
        </p>
      ) : null}

      {state.status !== 'loading' && state.status !== 'empty' ? (
        <DataStateView state={state} onRetry={load} />
      ) : loading && !loaded ? (
        <SkeletonTable cols={6} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <>
          <FilterBar>
            <FilterField label="Search by name">
              <Input
                aria-label="Search people"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Name, email or role…"
              />
            </FilterField>
            <FilterField label="Role">
              <Select
                aria-label="Role filter"
                selectedKey={roleFilter}
                onSelectionChange={(key) => setRoleFilter(key == null ? '' : String(key))}
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="" id="">
                      All roles
                    </ListBox.Item>
                    {roles.map((role) => (
                      <ListBox.Item key={role} id={role}>
                        {roleLabel(role)}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </FilterField>
            <FilterField label="MFA">
              <Select
                aria-label="MFA filter"
                selectedKey={mfaFilter}
                onSelectionChange={(key) => setMfaFilter(key == null ? '' : String(key))}
              >
                <Select.Trigger>
                  <Select.Value />
                  <Select.Indicator />
                </Select.Trigger>
                <Select.Popover>
                  <ListBox>
                    <ListBox.Item key="" id="">
                      All
                    </ListBox.Item>
                    <ListBox.Item key="yes" id="yes">
                      MFA on
                    </ListBox.Item>
                    <ListBox.Item key="no" id="no">
                      MFA off
                    </ListBox.Item>
                  </ListBox>
                </Select.Popover>
              </Select>
            </FilterField>
          </FilterBar>
          <p className="py-2 text-sm text-fg" aria-live="polite">
            {`${summaryCount(listSummary, 'total') ?? page.totalItems} people`}
            {summaryCount(listSummary, 'withLiveSessions') !== undefined
              ? ` · ${summaryCount(listSummary, 'withLiveSessions')} with a live session`
              : ''}
            {groupCount(listSummary?.byStatus, 'disabled') !== undefined
              ? ` · ${groupCount(listSummary?.byStatus, 'disabled')} disabled`
              : ''}
            {listSummary?.directoryPartial
              ? ' · directory partial — some people may not appear'
              : ''}
            {query || roleFilter || mfaFilter
              ? ` · ${filtered.length} match the filters on this page`
              : ''}
          </p>
          {filtered.length === 0 ? (
            <p className="text-sm text-fg-muted">No one matches that search.</p>
          ) : (
            <LedgerTable label="Users">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Roles</th>
                  <th scope="col">Status</th>
                  <th scope="col">MFA</th>
                  <th scope="col">Last login</th>
                  <th scope="col">Last seen</th>
                  <th scope="col">Sessions</th>
                  {/* Pinned from sm up only, matching the cell
                      below: below sm a pinned Actions column sat
                      on top of Sessions/Last-seen and hid them,
                      and its header scrolled away from the pinned
                      cells. Narrow screens scroll sideways with
                      the table hint instead. */}
                  <th scope="col" className="sm:sticky sm:right-0 z-30 bg-canvas-subtle sm:shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td className="font-semibold text-fg">{displayName(row)}<span className="block text-xs font-normal text-fg-muted">{cleanText(row.email) ?? 'Email not reported'}</span></td>
                    <td>
                      {businessRoles(row.roles).length === 0 ? (
                        <span className="text-fg-muted">No role recorded</span>
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {businessRoles(row.roles).map((role) => (
                            <StatusBadge key={role} status={role}>{roleLabel(role)}</StatusBadge>
                          ))}
                        </span>
                      )}
                    </td>
                    <td>{row.enabled === false || /disabled|inactive/i.test(row.status ?? '') ? <StatusBadge status="disabled">Disabled</StatusBadge> : row.enabled === true || row.status ? <StatusBadge status={row.status ?? 'active'}>{row.status ? row.status.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Enabled'}</StatusBadge> : <span className="text-fg-muted">Status not reported</span>}</td>
                    <td>{row.mfa ? 'Yes' : row.mfa === false ? 'No' : 'Not reported'}</td>
                    <td>{formatLagosTime(row.lastLoginAt) ?? 'Not recorded'}</td>
                    <td>{formatLagosTime(row.lastSeenAt) ?? 'Not recorded'}</td>
                    <td>{row.liveSessionCount ?? 'Not reported'}</td>
                    <td className="sm:sticky sm:right-0 z-10 bg-canvas-elevated sm:shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.25)]">
                      <details className="relative inline-block text-left">
                        <summary aria-label={`Actions for ${displayName(row)}`} className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-[var(--radius-control)] border border-line bg-canvas-elevated text-lg leading-none text-fg hover:bg-canvas-subtle [&::-webkit-details-marker]:hidden">⋯</summary>
                        {/* Below sm the menu opens in flow, not as
                            an overlay: the absolute 12rem menu
                            covered the neighbouring columns (and
                            was clipped by the scroll region). */}
                        <span className="absolute right-0 z-30 mt-1 flex w-48 flex-col gap-1 glass-strong rounded-[var(--radius-panel)] border border-line p-2 shadow-[var(--shadow)] max-sm:static max-sm:shadow-none">
                        <Button variant="secondary" size="sm" onPress={() => loadSessions(row)}>
                          View sessions
                        </Button>
                        <RoleGate action="mutate">
                          {(() => {
                            const self = isSelf(row)
                            const alreadyDisabled = row.enabled === false || /disabled|inactive/i.test(row.status ?? '')
                            const noMfa = row.mfa === false
                            return (
                              <>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  isDisabled={alreadyDisabled}
                                  onPress={() => {
                                    setRoleUserId(row.id)
                                    setRoleError(null)
                                    setRoleOpen(true)
                                  }}
                                >
                                  Change role
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  isDisabled={self || alreadyDisabled}
                                  onPress={() => {
                                    setLifecycleUserId(row.id)
                                    setLifecycleError(null)
                                    setLifecycle('disable')
                                  }}
                                >
                                  Disable
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  isDisabled={self || alreadyDisabled || noMfa}
                                  onPress={() => {
                                    setLifecycleUserId(row.id)
                                    setLifecycleError(null)
                                    setLifecycle('mfa-reset')
                                  }}
                                >
                                  Reset MFA
                                </Button>
                                {self ? (
                                  <span className="block text-xs text-fg-muted">Your account — another admin must file disable / MFA reset.</span>
                                ) : alreadyDisabled ? (
                                  <span className="block text-xs text-fg-muted">Already disabled — disable, MFA reset and role change do not apply.</span>
                                ) : noMfa ? (
                                  <span className="block text-xs text-fg-muted">MFA is off — there is nothing to reset.</span>
                                ) : null}
                              </>
                            )
                          })()}
                        </RoleGate>
                        </span>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </LedgerTable>
          )}
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
          {listSummary?.directoryPartial ? (
            <p className="py-2 text-xs text-fg-muted" aria-live="polite">
              Directory partial — some people may not appear.
            </p>
          ) : null}
        </>
      )}

      {sessionTarget ? (
        <LedgerSection title={`Sessions for ${displayName(sessionTarget)}`}>
          {sessionState ? <DataStateView state={sessionState} /> : null}
          {sessionResult ? (
            <p className="mb-3 text-sm text-fg" role="status">
              {sessionResult}
            </p>
          ) : null}
          {sessions.length > 0 ? (
            <LedgerTable label={`Sessions for ${displayName(sessionTarget)}`}>
              <thead>
                <tr>
                  <th scope="col">Session</th>
                  <th scope="col">Roles</th>
                  <th scope="col">MFA</th>
                  <th scope="col">Created</th>
                  <th scope="col">Last seen</th>
                  <th scope="col">Expires</th>
                  <th scope="col">Revoke</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.sessionId}>
                    <td className="text-xs">{s.sessionId}</td>
                    <td>{businessRoles(s.roles).map(roleLabel).join(', ') || '—'}</td>
                    <td>{s.mfa ? 'Yes' : s.mfa === false ? 'No' : '—'}</td>
                    <td>{formatLagosTime(s.createdAt) ?? '—'}</td>
                    <td>{formatLagosTime(s.lastSeenAt) ?? '—'}</td>
                    <td>{formatLagosTime(s.expiresAt) ?? '—'}</td>
                    <td>
                      <RoleGate action="mutate">
                        <Button variant="secondary" size="sm" onPress={() => revoke(s.sessionId)}>
                          Revoke
                        </Button>
                      </RoleGate>
                    </td>
                  </tr>
                ))}
              </tbody>
            </LedgerTable>
          ) : null}
        </LedgerSection>
      ) : null}

      {matrix && matrix.actions && matrix.actions.length > 0 ? (
        <LedgerSection title="Who can do what">
          <LedgerTable label="Role matrix">
            <thead>
              <tr>
                <th scope="col">Action</th>
                {(matrix.roles ?? []).map((role) => (
                  <th scope="col" key={role}>
                    {roleLabel(role)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.actions.map((row) => (
                <tr key={row.action}>
                  <td>{plainAction(row.action)}</td>
                  {(matrix.roles ?? []).map((role) => (
                    <td key={role}>
                      {row.roles?.[role] === true
                        ? 'Yes'
                        : row.roles?.[role] === false
                          ? 'No'
                          : String(row.roles?.[role] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </LedgerTable>
        </LedgerSection>
      ) : null}

      <Modal
        open={roleOpen}
        title="Change role"
        eyebrow="Users & roles"
        onClose={() => setRoleOpen(false)}
        footer={
          <>
            <button type="button" className={drawerButtonClass()} onClick={() => setRoleOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={drawerButtonClass('primary')}
              disabled={roleBusy || !roleUserId || !roleChoice || !roleReason.trim()}
              onClick={submitRoleChange}
            >
              {roleBusy ? 'Filing…' : 'Request role change'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <NamePicker
            label="Person"
            required
            options={items.map((u) => ({ id: u.id, label: displayName(u) }))}
            value={roleUserId}
            onChange={setRoleUserId}
          />
          {selectedUser ? <p className="text-sm text-fg-muted">Current roles: {businessRoles(selectedUser.roles).map(roleLabel).join(', ') || 'none recorded'}</p> : null}
          {selectedUser && sessionUser && selectedUser.id === sessionUser.sub ? <p className="text-sm font-medium text-danger-text" role="alert">This is your own account — on approval your sessions are revoked and you must sign in again. A different person must approve.</p> : null}
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold text-fg">New role <span aria-hidden className="text-danger-text">*</span></span>
            <Select
              aria-label="New role"
              selectedKey={roleChoice}
              onSelectionChange={(key) => setRoleChoice(key == null ? '' : String(key))}
            >
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox>
                  {ADMIN_ROLES.map((role) => (
                    <ListBox.Item key={role} id={role}>
                      {role}
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </label>
          {roleChoice ? <p className="text-sm text-fg-muted">{roleChoice}: {ROLE_PERMS[roleChoice] ?? ''}</p> : null}
          <TextField
            label="Reason"
            required
            value={roleReason}
            onChange={setRoleReason}
            placeholder="Why change this role?"
          />
          {roleError ? (
            <p className="text-sm font-medium text-danger-text" role="alert">
              {roleError}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={inviteOpen}
        title="Invite user"
        eyebrow="Users & roles"
        onClose={() => setInviteOpen(false)}
        footer={
          <>
            <button type="button" className={drawerButtonClass()} onClick={() => setInviteOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className={drawerButtonClass('primary')}
              disabled={lifecycleBusy || !inviteValid}
              onClick={submitInvite}
            >
              {lifecycleBusy ? 'Filing…' : 'Request invite'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-fg-muted">
            Files a request for a second admin to approve. There is no role to
            choose here: on approval the account is created read-only first and
            the person is emailed to set a password and set up MFA. Only after
            that, once the account exists and screening is done, grant a stronger
            role with Change role (also dual control).
          </p>
          <TextField
            label="Email"
            required
            type="email"
            value={inviteEmail}
            onChange={setInviteEmail}
            onBlur={() => setInviteTouched(true)}
            error={inviteTouched && inviteEmail.trim() && !isValidEmail(inviteEmail) ? 'Enter a valid email address, for example name@company.com.' : inviteTouched && !inviteEmail.trim() ? 'Email is required.' : null}
            placeholder="name@company.com"
          />
          <TextField
            label="Invite reason"
            required
            value={inviteReason}
            onChange={setInviteReason}
            onBlur={() => setInviteTouched(true)}
            error={inviteTouched && !inviteReason.trim() ? 'A reason is required — the approving admin reads it.' : null}
            placeholder="Why invite this person?"
          />
          {lifecycleError ? (
            <p className="text-sm font-medium text-danger-text" role="alert">
              {lifecycleError}
            </p>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={lifecycle !== null}
        title={lifecycle === 'disable' ? 'Disable account' : 'Reset MFA'}
        eyebrow="Users & roles"
        onClose={() => setLifecycle(null)}
        footer={
          <>
            <button type="button" className={drawerButtonClass()} onClick={() => setLifecycle(null)}>
              Cancel
            </button>
            <button
              type="button"
              className={drawerButtonClass('primary')}
              disabled={lifecycleBusy || !lifecycleUserId || !lifecycleReason.trim() || Boolean(lifecycleTarget && isSelf(lifecycleTarget))}
              onClick={submitLifecycle}
            >
              {lifecycleBusy
                ? 'Filing…'
                : lifecycle === 'disable'
                  ? 'Request disable'
                  : 'Request MFA reset'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-fg-muted">
            {lifecycle === 'disable'
              ? 'Files a request for a second admin to approve. On approval the account is disabled and logged out everywhere. The account is not deleted.'
              : 'Files a request for a second admin to approve. On approval their MFA is removed, live sessions are revoked, and they must set up MFA again at next login.'}
          </p>
          <NamePicker
            label="Person"
            required
            options={items.filter((u) => !isSelf(u)).map((u) => ({ id: u.id, label: displayName(u) }))}
            value={lifecycleUserId}
            onChange={setLifecycleUserId}
          />
          <p className="text-xs text-fg-muted">Your own account is not listed — another admin must file this for you.</p>
          {lifecycleTarget && isSelf(lifecycleTarget) ? (
            <p className="text-sm font-medium text-danger-text" role="alert">
              This is your own account — another admin must file this.
            </p>
          ) : null}
          <TextField
            required
            label={lifecycle === 'disable' ? 'Disable reason' : 'MFA reset reason'}
            value={lifecycleReason}
            onChange={setLifecycleReason}
            placeholder="Why is this being done?"
          />
          {lifecycleError ? (
            <p className="text-sm font-medium text-danger-text" role="alert">
              {lifecycleError}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  )
}
