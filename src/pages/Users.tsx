import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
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

/**
 * A17 Users & RBAC (`/users`) — Phase A4.
 *
 * E80 user list is derived from LIVE gateway sessions (contract): one row
 * per distinct subject — roles, MFA from `MFAAtLogin`, last login from
 * session CreatedAt, latest LastSeenAt, live session count. No persistent
 * user directory exists in the backend (Keycloak is the directory of
 * record) — a user with no live session does not appear, and the page says
 * so instead of hiding it.
 *
 * E81 role change is dual control: it creates a PENDING approval (E22,
 * action `role-change`, 202); on approval the grant is recorded and ALL of
 * the subject's live sessions are revoked. Only the seven Admin roles of
 * roadmap §2.6 may be granted through Admin in v1. The IdP/Keycloak grant
 * itself is trailing and must be applied in Keycloak by an operator.
 *
 * E87 (RBAC matrix as data) is MISSING (B-18/B-27): the page shows the
 * honest unavailable state for the matrix section until the backend builds
 * it. The matrix is never hard-coded in the UI.
 */
type UsersTab = 'users' | 'matrix' | 'sessions'

export default function Users() {
  const [activeTab, setActiveTab] = useState<UsersTab>('users')
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [loading, setLoading] = useState(true)
  const [items, setItems] = useState<AdminUser[]>([])
  const [page, setPage] = useState<PageInfo>({ page: 1, pageSize: 25, totalItems: 0, totalPages: 0 })
  const [pageNumber, setPageNumber] = useState(1)
  const [pageSize, setPageSize] = useState(25)
  const [loaded, setLoaded] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [fetchMs, setFetchMs] = useState<number | null>(null)
  const [unavailableNote, setUnavailableNote] = useState<string | null>(null)

  const load = useCallback(() => {
    const started = Date.now()
    setLoading(true)
    setState({ status: 'loading' })
    setLoaded(false)
    fetchUsers({ page: pageNumber, pageSize })
      .then((result) => {
        setItems(result.items)
        setPage(result.page)
        setLoaded(true)
        setLoading(false)
        setLastUpdated(new Date())
        setFetchMs(Date.now() - started)
        setUnavailableNote(result.meta?.unavailable?.join('; ') ?? null)
        if (result.items.length === 0) {
          setState({
            status: 'empty',
            title: 'No users with a live session',
            description:
              'Users are derived from live gateway sessions. A user with no live session does not appear here — Keycloak is the directory of record.',
          })
        }
      })
      .catch((error: unknown) => {
        setLoading(false)
        setState(stateForError(error))
      })
  }, [pageNumber, pageSize])

  useEffect(() => {
    load()
  }, [load])

  // E87 RBAC matrix (MISSING until B-18/B-27) — loaded once, honestly.
  const [matrix, setMatrix] = useState<RbacMatrix | null>(null)
  const [matrixState, setMatrixState] = useState<DataState>({ status: 'loading' })
  const [matrixError, setMatrixError] = useState<string | null>(null)

  useEffect(() => {
    fetchRbacMatrix()
      .then((result) => {
        setMatrix(result)
        setMatrixState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => {
        const mapped = stateForError(error)
        setMatrixState(mapped)
        setMatrixError(
          mapped.status === 'not-found' || mapped.status === 'error'
            ? (mapped.message ?? null)
            : mapped.status === 'unavailable'
              ? mapped.detail
              : null,
        )
      })
  }, [])

  // Role change (E81) — dual control, maker only.
  const [roleUserId, setRoleUserId] = useState('')
  const [roleChoice, setRoleChoice] = useState('')
  const [roleReason, setRoleReason] = useState('')
  const [roleState, setRoleState] = useState<DataState | null>(null)
  const [roleResult, setRoleResult] = useState<string | null>(null)

  const submitRoleChange = () => {
    if (!roleUserId.trim() || !roleChoice || !roleReason.trim()) {
      setRoleState({ status: 'error', message: 'User, role and a reason are all required.' })
      return
    }
    setRoleState({ status: 'loading' })
    requestRoleChange(
      roleUserId.trim(),
      { roles: [roleChoice], reason: roleReason.trim() },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((created) => {
        setRoleResult(
          `Role-change request created (approval ${created.approvalId}). Status: ${created.status} — a different person must approve it in the approvals queue. On approval the grant is recorded and all of the subject's live sessions are revoked. The Keycloak grant must still be applied in Keycloak by an operator.`,
        )
        setRoleState(null)
        setRoleUserId('')
        setRoleChoice('')
        setRoleReason('')
      })
      .catch((error: unknown) => {
        setRoleState(stateForError(error))
      })
  }

  // Sessions (E82) + revoke (E83) for one selected user.
  const [sessionUser, setSessionUser] = useState<AdminUser | null>(null)
  const [sessions, setSessions] = useState<UserSession[]>([])
  const [sessionState, setSessionState] = useState<DataState | null>(null)
  const [sessionResult, setSessionResult] = useState<string | null>(null)

  const loadSessions = (user: AdminUser, clearResult = true) => {
    setActiveTab('sessions')
    setSessionUser(user)
    setSessionState({ status: 'loading' })
    if (clearResult) setSessionResult(null)
    fetchUserSessions(user.id)
      .then((result) => {
        setSessions(result.items)
        setSessionState(
          result.items.length === 0
            ? { status: 'empty', title: 'No live sessions', description: 'This user has no live gateway sessions.' }
            : null,
        )
      })
      .catch((error: unknown) => {
        setSessionState(stateForError(error))
      })
  }

  const revoke = (sessionId: string) => {
    if (!sessionUser) return
    setSessionState({ status: 'loading' })
    revokeSession(sessionUser.id, sessionId, { idempotencyKey: newIdempotencyKey() })
      .then(() => {
        setSessionResult(`Session ${sessionId} revoked — it fails on its next gateway call, not at the next login.`)
        // Reload the table but keep the result: loadSessions clears the
        // result by default (it does when opening the card for a user).
        loadSessions(sessionUser, false)
      })
      .catch((error: unknown) => {
        setSessionState(stateForError(error))
      })
  }

  const [search, setSearch] = useState('')
  const visibleItems = items.filter(
    (row) =>
      !search.trim() ||
      `${row.subject ?? ''} ${row.id} ${(row.roles ?? []).join(' ')}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const hasData = loaded && items.length > 0

  return (
    <>
      <PageHeader
        title="Users & roles"
        description="People who are signed in now, their roles, and their sessions. Role changes need a second person to approve. Inviting a new person is not available here yet — accounts are created in the identity service."
      />
      <RefreshBar lastUpdated={lastUpdated} fetchMs={fetchMs} loading={loading} onRefresh={load} />
      {unavailableNote ? (
        <Alert className="mb-4">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>Backend note</Alert.Title>
            <Alert.Description>{unavailableNote}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      <SectionTabs
        tabs={[
          { id: 'users', label: 'Users' },
          { id: 'matrix', label: 'Matrix' },
          { id: 'sessions', label: 'Sessions' },
        ]}
        activeId={activeTab}
        onChange={(id) => setActiveTab(id as UsersTab)}
      />

      {activeTab === 'matrix' ? (
      <Card className="mb-4 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Who can do what</Card.Title>
        </Card.Header>
        <Card.Content>
          {matrixState.status === 'loading' ? (
            <DataStateView state={matrixState} />
          ) : matrix && matrix.actions && matrix.actions.length > 0 ? (
            <Table aria-label="RBAC matrix">
              <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Action</Table.Column>
                  {(matrix.roles ?? []).map((role) => (
                    <Table.Column key={role}>{role}</Table.Column>
                  ))}
                </Table.Header>
                <Table.Body>
                  {matrix.actions.map((row) => (
                    <Table.Row key={row.action}>
                      <Table.Cell>
                        <span className="font-mono">{row.action}</span>
                      </Table.Cell>
                      {(matrix.roles ?? []).map((role) => (
                        <Table.Cell key={role}>{String(row.roles?.[role] ?? '—')}</Table.Cell>
                      ))}
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table>
          ) : (
            <DataStateView
              state={{
                status: 'unavailable',
                detail: `This table is not available from the backend yet, so it is not shown rather than guessed. Access is denied by default unless a role allows it.${matrixError ? ` Backend said: ${matrixError}` : ''}`,
              }}
            />
          )}
        </Card.Content>
      </Card>
      ) : null}

      {activeTab === 'users' ? (
      <>
      {loading ? (
        <DataStateView state={{ status: 'loading' }} />
      ) : !hasData ? (
        <DataStateView state={state} onRetry={load} />
      ) : null}

      {hasData ? (
        <>
          <div className="mb-3 max-w-sm">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Search people
              <Input aria-label="Search people" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or role" />
            </label>
          </div>
          {visibleItems.length === 0 ? (
            <p className="mb-4 text-sm text-fg-muted">No one matches that search.</p>
          ) : null}
          <Table aria-label="Admin users (live sessions)">
            <Table.Content>
            <Table.Header>
              <Table.Column isRowHeader>User</Table.Column>
              <Table.Column>Roles</Table.Column>
              <Table.Column>MFA</Table.Column>
              <Table.Column>Last login</Table.Column>
              <Table.Column>Last seen</Table.Column>
              <Table.Column>Live sessions</Table.Column>
              <Table.Column>Sessions</Table.Column>
            </Table.Header>
            <Table.Body>
              {visibleItems.map((row) => (
                <Table.Row key={row.id}>
                  <Table.Cell>
                    <span className="font-mono">{row.subject ?? row.id}</span>
                  </Table.Cell>
                  <Table.Cell>
                    {(row.roles ?? []).length === 0 ? '—' : (
                      <span className="flex flex-wrap gap-1">
                        {(row.roles ?? []).map((role) => (
                          <StatusBadge key={role} status={role} />
                        ))}
                      </span>
                    )}
                  </Table.Cell>
                  <Table.Cell>{row.mfa ? 'yes' : row.mfa === false ? 'no' : 'unavailable'}</Table.Cell>
                  <Table.Cell>{formatLagosTime(row.lastLoginAt) ?? '—'}</Table.Cell>
                  <Table.Cell>{formatLagosTime(row.lastSeenAt) ?? '—'}</Table.Cell>
                  <Table.Cell>{row.liveSessionCount ?? '—'}</Table.Cell>
                  <Table.Cell>
                    <span className="flex gap-2">
                      <Button variant="secondary" size="sm" onPress={() => loadSessions(row)}>
                        View sessions
                      </Button>
                      <Button variant="secondary" size="sm" onPress={() => setRoleUserId(row.id)}>
                        Change role
                      </Button>
                    </span>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
            </Table.Content>
          </Table>
          <PaginationControls
            page={page}
            onPageChange={(next) => setPageNumber(next)}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
        </>
      ) : null}

      <Card className="mb-4 mt-6 border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Request a role change (dual control)</Card.Title>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3">
          <Alert>
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Approval required — a different person decides</Alert.Title>
              <Alert.Description>
                This creates a pending approval (E22, action `role-change`). On approval the grant is
                recorded and all of the subject&apos;s live sessions are revoked. The Keycloak grant
                itself must be applied in Keycloak by an operator. A fresh Idempotency-Key is
                generated for each submission.
              </Alert.Description>
            </Alert.Content>
          </Alert>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Person
              <Input aria-label="User ID" value={roleUserId} onChange={(e) => setRoleUserId(e.target.value)} placeholder="Pick “Change role” above, or paste an ID" />
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              New role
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
                    {ADMIN_ROLES.map((r) => (
                      <ListBox.Item key={r} id={r}>
                        {r}
                      </ListBox.Item>
                    ))}
                  </ListBox>
                </Select.Popover>
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-sm text-fg-muted">
              Reason
              <Input aria-label="Role change reason" value={roleReason} onChange={(e) => setRoleReason(e.target.value)} placeholder="Why change this role?" />
            </label>
          </div>
          <div>
            <Button variant="primary" size="sm" onPress={submitRoleChange} isDisabled={roleState?.status === 'loading'}>
              {roleState?.status === 'loading' ? 'Filing…' : 'Request role change'}
            </Button>
          </div>
          {roleState ? <DataStateView state={roleState} /> : null}
          {roleResult ? <p className="text-sm text-fg">{roleResult}</p> : null}
        </Card.Content>
      </Card>
      <p className="mt-4 text-sm text-fg-muted">
        Pending role changes are decided in the{' '}
        <Link className="text-accent underline" to="/approvals">
          approvals queue
        </Link>{' '}
        by a different person than the maker.
      </p>
      </>
      ) : null}

      {activeTab === 'sessions' ? (
      sessionUser ? (
        <Card className="mb-4 border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Sessions for {sessionUser.subject ?? sessionUser.id}</Card.Title>
          </Card.Header>
          <Card.Content className="flex flex-col gap-3">
            <p className="text-sm text-fg-muted">
              Newest last-seen first. Revoking a session deletes it from the gateway session store,
              so the next gateway call with its cookie fails — revocation takes effect on the next
              call, not at the next login. A revoked token must fail on the next gateway call.
            </p>
            {sessionState ? <DataStateView state={sessionState} /> : null}
            {sessionResult ? <p className="text-sm text-fg">{sessionResult}</p> : null}
            {sessions.length > 0 ? (
              <Table aria-label={`Sessions for ${sessionUser.subject ?? sessionUser.id}`}>
                <Table.Content>
                <Table.Header>
                  <Table.Column isRowHeader>Session</Table.Column>
                  <Table.Column>Roles</Table.Column>
                  <Table.Column>MFA</Table.Column>
                  <Table.Column>Created</Table.Column>
                  <Table.Column>Last seen</Table.Column>
                  <Table.Column>Expires</Table.Column>
                  <Table.Column>Revoke</Table.Column>
                </Table.Header>
                <Table.Body>
                  {sessions.map((s) => (
                    <Table.Row key={s.sessionId}>
                      <Table.Cell>
                        <span className="font-mono">{s.sessionId}</span>
                      </Table.Cell>
                      <Table.Cell>{(s.roles ?? []).join(', ') || '—'}</Table.Cell>
                      <Table.Cell>{s.mfa ? 'yes' : s.mfa === false ? 'no' : 'unavailable'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(s.createdAt) ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(s.lastSeenAt) ?? '—'}</Table.Cell>
                      <Table.Cell>{formatLagosTime(s.expiresAt) ?? '—'}</Table.Cell>
                      <Table.Cell>
                        <Button variant="secondary" size="sm" onPress={() => revoke(s.sessionId)}>
                          Revoke
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
                </Table.Content>
              </Table>
            ) : null}
          </Card.Content>
        </Card>
      ) : (
        <p className="text-sm text-fg-muted">
          Choose a user on the Users tab and select View sessions to inspect or revoke live gateway
          sessions.
        </p>
      )
      ) : null}
    </>
  )
}
