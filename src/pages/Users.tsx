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
  fetchRbacMatrix,
  fetchUserSessions,
  fetchUsers,
  newIdempotencyKey,
  requestRoleChange,
  revokeSession,
  type AdminUser,
  type PageInfo,
  type RbacMatrix,
  type UserSession,
} from '../api'
import { formatLagosTime } from '../lib/money'
import { plainAction } from './wave5-plain'

/**
 * Users & roles (`/users`) — Wave B redesign. Name-first
 * reactive search with role/MFA filters, role change in a form
 * modal (dual control), sessions inline per person, and the
 * role matrix as a table when the backend returns it. No
 * descriptive, planned or backend cards.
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
        if (q && !`${row.subject ?? ''} ${(row.roles ?? []).join(' ')}`.toLowerCase().includes(q))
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
          <RoleGate action="mutate">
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
        }
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={null} loading={loading} onRefresh={load} />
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
                placeholder="Name or role…"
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
          {filtered.length === 0 ? (
            <p className="text-sm text-fg-muted">No one matches that search.</p>
          ) : (
            <LedgerTable label="Users">
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Roles</th>
                  <th scope="col">MFA</th>
                  <th scope="col">Last login</th>
                  <th scope="col">Last seen</th>
                  <th scope="col">Sessions</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.id}>
                    <td className="font-semibold text-fg">{displayName(row)}{row.email ? <span className="block text-xs font-normal text-fg-muted">{row.email}</span> : null}<span className="block font-mono text-xs font-normal text-fg-muted">{row.id}</span></td>
                    <td>
                      {businessRoles(row.roles).length === 0 ? (
                        '—'
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {businessRoles(row.roles).map((role) => (
                            <StatusBadge key={role} status={role}>{roleLabel(role)}</StatusBadge>
                          ))}
                        </span>
                      )}
                    </td>
                    <td>{row.mfa ? 'Yes' : row.mfa === false ? 'No' : '—'}</td>
                    <td>{formatLagosTime(row.lastLoginAt) ?? '—'}</td>
                    <td>{formatLagosTime(row.lastSeenAt) ?? '—'}</td>
                    <td>{row.liveSessionCount ?? '—'}</td>
                    <td>
                      <span className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" onPress={() => loadSessions(row)}>
                          View sessions
                        </Button>
                        <RoleGate action="mutate">
                          <Button
                            variant="secondary"
                            size="sm"
                            onPress={() => {
                              setRoleUserId(row.id)
                              setRoleError(null)
                              setRoleOpen(true)
                            }}
                          >
                            Change role
                          </Button>
                        </RoleGate>
                      </span>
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
          <p className="py-2 text-xs text-fg-muted" aria-live="polite">
            {filtered.length} of {page.totalItems} people with a live session · Invite, disable and MFA reset are managed in the identity service — no backend endpoint exists here yet.
          </p>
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
                    <td className="font-mono text-xs">{s.sessionId}</td>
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
                    {role}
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
              disabled={roleBusy}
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
            options={items.map((u) => ({ id: u.id, label: displayName(u) }))}
            value={roleUserId}
            onChange={setRoleUserId}
          />
          {selectedUser ? <p className="text-sm text-fg-muted">Current roles: {businessRoles(selectedUser.roles).map(roleLabel).join(', ') || 'none recorded'}</p> : null}
          {selectedUser && sessionUser && selectedUser.id === sessionUser.sub ? <p className="text-sm font-medium text-danger-text" role="alert">This is your own account — on approval your sessions are revoked and you must sign in again. A different person must approve.</p> : null}
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold text-fg">New role</span>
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
    </>
  )
}
