import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Input } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import { DataStateView, LedgerSection, PageHeader, SkeletonTable, stateForError, type DataState } from '../components/ui'
import {
  fetchSettings,
  fetchSettingsProfile,
  newIdempotencyKey,
  requestPasswordEmailLink,
  saveSettings,
  saveSettingsProfile,
  type UserProfile,
  type UserSettings,
} from '../api'
import { useTheme, type ThemeMode } from '../theme/ThemeProvider'
import { useSessionUser } from '../auth/session-context'
import { formatLagosTime } from '../lib/money'
import { canonicalLabel } from '../lib/labels'

/**
 * Settings (`/settings`) — Wave 5.
 *
 * Your own console preferences, persisted on the backend
 * (per-user settings, Wave 0): theme, density, landing section
 * and default page size. Your profile (first/last name, email) is
 * a separate flat GET/PUT /settings/profile resource. Nothing is
 * stored only in this browser —
 * saving writes through the gateway, and a save that cannot be
 * persisted says so plainly instead of pretending.
 */

const LANDING_SECTIONS = [
  { value: 'overview', label: 'Overview' },
  { value: 'settlements', label: 'Settlements' },
  { value: 'payments', label: 'Payments' },
  { value: 'institutions', label: 'Institutions' },
  { value: 'compliance', label: 'Compliance' },
  { value: 'treasury', label: 'Treasury' },
  { value: 'approvals', label: 'Approvals' },
  { value: 'network', label: 'Network' },
  { value: 'corridors', label: 'Corridors' },
  { value: 'audit', label: 'Audit trail' },
  { value: 'settings', label: 'Settings' },
]

/**
 * Console roles that may be shown on the profile, in plain words.
 * Everything else in the session claims is internal and hidden:
 * identity-provider roles (offline_access, uma_authorization,
 * default-roles-*) and other portals' roles (issuer, developer)
 * are never displayed here, raw or plain-labelled.
 */
const ROLE_NAMES: Record<string,string> = {
  admin:'Admin', super_admin:'Super admin', operator:'Operator', ops:'Operator',
  auditor:'Auditor', audit:'Auditor', compliance:'Compliance',
  compliance_officer:'Compliance officer',
  treasury:'Treasury', read_only:'Read-only', readonly:'Read-only',
}
/**
 * Role in plain words: ROLE_ADMIN / admin:read / compliance-officer
 * alike. Returns '' for an internal or unknown role, which the
 * caller hides instead of rendering.
 */
export function plainRoleName(role: string | null | undefined): string {
  const key = (role ?? '').trim().toLowerCase().replace(/^role[_:-]/, '').replace(/-/g, '_')
  if (!key) return ''
  // A scoped claim (admin:read) names the role before the scope.
  const base = key.split(/[:/]/)[0]
  return ROLE_NAMES[key] ?? ROLE_NAMES[base] ?? ''
}
/** The signed-in user's visible console roles, plain and de-duplicated. */
export function visibleRoleNames(roles: readonly string[] | null | undefined): string[] {
  return [...new Set((roles ?? []).map(plainRoleName).filter(Boolean))]
}
function plainProfileSource(source: string | null | undefined): string {
  const key = (source ?? '').trim().toLowerCase()
  const known: Record<string,string> = { sign_in_claims:'sign-in details', claims:'sign-in details', idp:'sign-in provider', profile:'saved profile' }
  return known[key] ?? canonicalLabel(key)
}

function Picker({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: Array<{ value: string; label: string }>
  onChange: (value: string) => void
}) {
  return (
    <label className="flex flex-col gap-1 text-sm text-fg-muted">
      {label}
      <Select
        aria-label={label}
        selectedKey={value}
        onSelectionChange={(key) => onChange(key == null ? value : String(key))}
      >
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox>
            {options.map((option) => (
              <ListBox.Item key={option.value} id={option.value} textValue={option.label}>
                {option.label}
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </label>
  )
}

export default function Settings() {
  const { mode, setMode } = useTheme()
  const sessionUser = useSessionUser()
  const [firstName, setFirstName] = useState<string | null>(null)
  const [lastName, setLastName] = useState<string | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [profileState, setProfileState] = useState<DataState | null>({ status: 'loading' })
  const [profileBusy, setProfileBusy] = useState(false)
  const [profileResult, setProfileResult] = useState<string | null>(null)
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordResult, setPasswordResult] = useState<string | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [draft, setDraft] = useState<UserSettings | null>(null)
  const [saveState, setSaveState] = useState<DataState | null>(null)
  const [saveResult, setSaveResult] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const modeRef = useRef(mode)
  modeRef.current = mode
  const load = useCallback(() => {
    const modeAtLoad = modeRef.current
    setState({ status: 'loading' })
    setProfileState({ status: 'loading' })
    // Preferences and profile are separate resources
    // (GET /settings and GET /settings/profile): load both, and a
    // profile failure must not hide working preferences (or the
    // other way round).
    Promise.allSettled([fetchSettings(), fetchSettingsProfile()])
      .then(([settingsResult, profileResult]) => {
        if (profileResult.status === 'fulfilled') {
          setProfile(profileResult.value)
          setProfileState(null)
        } else {
          setProfileState(stateForError(profileResult.reason))
        }
        if (settingsResult.status === 'rejected') {
          setState(stateForError(settingsResult.reason))
          return
        }
        const loaded = settingsResult.value
        // Only a theme the user actually saved may replace the live
        // one. Backend defaults (persisted: false) must never reset
        // a dark choice made with the header toggle, and a change
        // made while this load was in flight wins over both.
        const userChangedDuringLoad = modeRef.current !== modeAtLoad
        // An explicit choice on this device (header toggle /
        // Settings picker, persisted in localStorage) wins over
        // the account record: a stale backend theme must never
        // reset a dark choice on reload. The account theme only
        // applies when this device has no saved choice.
        let localChoice: string | null = null
        try {
          localChoice = localStorage.getItem('supacore-theme')
        } catch {
          localChoice = null
        }
        const hasLocalChoice =
          localChoice === 'light' || localChoice === 'dark' || localChoice === 'system'
        const effectiveTheme = userChangedDuringLoad
          ? (modeRef.current as UserSettings['theme'])
          : hasLocalChoice
            ? (modeAtLoad as UserSettings['theme'])
            : loaded.persisted
              ? loaded.theme
              : (modeAtLoad as UserSettings['theme'])
        const merged = { ...loaded, theme: effectiveTheme }
        setSettings(merged)
        setDraft(merged)
        if (!userChangedDuringLoad && !hasLocalChoice && loaded.persisted) {
          setMode(loaded.theme as ThemeMode)
        }
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => setState(stateForError(error)))
  }, [setMode])

  useEffect(() => {
    load()
  }, [load])

  // Theme applies immediately and is never part of the unsaved
  // form state: the header toggle and this picker share the live
  // mode, and changing it does not dirty the form or reset on
  // Discard. It is persisted in the background (see applyTheme).
  const dirty =
    draft !== null &&
    settings !== null &&
    (draft.density !== settings.density ||
      draft.landingSection !== settings.landingSection ||
      draft.defaultPageSize !== settings.defaultPageSize)

  const applyTheme = (theme: UserSettings['theme']) => {
    setMode(theme as ThemeMode)
    setDraft((current) => (current ? { ...current, theme } : current))
    setSettings((current) => (current ? { ...current, theme } : current))
    if (!settings) return
    saveSettings(
      {
        theme,
        density: settings.density,
        landingSection: settings.landingSection,
        defaultPageSize: settings.defaultPageSize,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((saved) => {
        // Only the theme was saved here — never let the response
        // overwrite other settings and dirty the form.
        setSettings((current) =>
          current
            ? { ...current, persisted: saved.persisted, updatedAt: saved.updatedAt }
            : saved,
        )
        setSaveResult('Theme applied and saved. Other settings still need Save.')
      })
      .catch((error: unknown) => setSaveState(stateForError(error)))
  }

  const save = () => {
    if (!draft) return
    setSaving(true)
    setSaveState({ status: 'loading' })
    setSaveResult(null)
    saveSettings(
      {
        theme: mode as UserSettings['theme'],
        density: draft.density,
        landingSection: draft.landingSection,
        defaultPageSize: draft.defaultPageSize,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((saved) => {
        setSettings(saved)
        setDraft(saved)
        setMode(saved.theme as ThemeMode)
        setSaveState(null)
        setSaveResult(
          `Settings saved${saved.updatedAt ? ` at ${formatLagosTime(saved.updatedAt)}` : ''}. They follow your account, not this browser.`,
        )
      })
      .catch((error: unknown) => setSaveState(stateForError(error)))
      .finally(() => setSaving(false))
  }

  const savedFirst = profile?.firstName ?? ''
  const savedLast = profile?.lastName ?? ''
  const profileEmail = profile?.email ?? null
  // `editable: false` (sign-in-claims fallback) is read-only, not
  // broken: show the profile, disable editing, never offer a save
  // the backend would refuse. Absent `editable` keeps the old
  // behaviour for a profile that does not report it.
  const profileReadOnly = profile?.editable === false
  const saveProfile = () => {
    if (!profile || profileReadOnly) return
    setProfileBusy(true); setProfileResult(null); setProfileState(null)
    // Flat editable fields to PUT /settings/profile only — saving
    // the profile never rewrites preferences or discards an
    // unsaved preferences draft.
    saveSettingsProfile(
      { firstName: (firstName ?? savedFirst).trim(), lastName: (lastName ?? savedLast).trim() },
      { idempotencyKey: newIdempotencyKey() },
    ).then((saved) => {
        setProfile(saved)
        setFirstName(null)
        setLastName(null)
        setProfileResult('Profile saved.')
      })
      .catch((error: unknown) => setProfileState(stateForError(error)))
      .finally(() => setProfileBusy(false))
  }
  const emailPasswordLink = () => {
    setPasswordBusy(true); setPasswordResult(null)
    requestPasswordEmailLink({ idempotencyKey: newIdempotencyKey() })
      .then((r) => setPasswordResult(r.message ?? `Password reset link sent${r.email || profileEmail ? ` to ${r.email ?? profileEmail}` : ' to your email'}.`))
      .catch((error: unknown) => setSaveState(stateForError(error)))
      .finally(() => setPasswordBusy(false))
  }

  return (
    <>
      <PageHeader
        title="Settings"
      />
      {state.status === 'loading' && profileState?.status === 'loading' ? (
        <SkeletonTable cols={2} />
      ) : (
        // Profile, password and preferences are separate resources:
        // a preferences failure must not hide a working profile
        // (or the other way round), so each section renders — or
        // reports its own failure — independently.
        <div className="grid items-start gap-6 grid-12 xl:grid-12-2">
        <LedgerSection className="mt-0" title={<>Profile</>}>
          <div className="flex flex-col gap-4">
            <div className="grid gap-3 grid-12 sm:grid-12-2">
              <label className="flex flex-col gap-1 text-sm text-fg-muted">First name<Input aria-label="First name" value={firstName ?? savedFirst} onChange={(e) => setFirstName(e.target.value)} placeholder="First name" disabled={!profile || profileBusy || profileReadOnly} /></label>
              <label className="flex flex-col gap-1 text-sm text-fg-muted">Last name<Input aria-label="Last name" value={lastName ?? savedLast} onChange={(e) => setLastName(e.target.value)} placeholder="Last name" disabled={!profile || profileBusy || profileReadOnly} /></label>
            </div>
            <div className="grid gap-3 text-sm grid-12 sm:grid-12-2">
              <p><span className="block text-fg-muted">Email</span>{profileEmail ?? 'Not reported'}</p>
              <p><span className="block text-fg-muted">Role</span>{visibleRoleNames(sessionUser?.roles).join(', ') || 'Not reported'}</p>
            </div>
            {profileReadOnly ? (
              <p className="text-sm text-fg-muted">
                Read-only here
                {profile?.source ? ` — from your ${plainProfileSource(profile.source)}` : ''}.
              </p>
            ) : null}
            {profileState ? <DataStateView state={profileState} onRetry={load} /> : null}
            {profileResult ? <p className="text-sm text-fg" role="status">{profileResult}</p> : null}
            <div><Button variant="primary" size="sm" isDisabled={!profile || profileBusy || profileReadOnly} onPress={saveProfile}>{profileBusy ? 'Saving…' : 'Save profile'}</Button></div>
          </div>
        </LedgerSection>
        <LedgerSection className="mt-0" title={<>Password</>}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-fg-muted">Reset link by email{profileEmail ? ` to ${profileEmail}` : ''}.</p>
            {passwordResult ? <p className="text-sm text-fg" role="status">{passwordResult}</p> : null}
            <div><Button variant="primary" size="sm" isDisabled={passwordBusy} onPress={emailPasswordLink}>{passwordBusy ? 'Sending…' : 'Email me a password reset link'}</Button></div>
          </div>
        </LedgerSection>
        <LedgerSection className="mt-0 xl:col-span-12" title={<>Your preferences</>}>
        {draft === null ? (
          <DataStateView state={state} onRetry={load} />
        ) : (
          <>
<p className="mb-3 text-sm text-fg-muted">
              {settings?.persisted
                ? `Last saved ${formatLagosTime(settings.updatedAt) ?? 'previously'}.`
                : 'Showing defaults — you have not saved preferences yet.'}
            </p>
<div className="flex flex-col gap-4">
            <div className="grid gap-3 grid-12 md:grid-12-2">
              <Picker
                label="Theme (applies immediately)"
                value={mode}
                options={[
                  { value: 'system', label: 'Match my device' },
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                ]}
                onChange={(value) => applyTheme(value as UserSettings['theme'])}
              />
              <Picker
                label="Density"
                value={draft.density}
                options={[
                  { value: 'comfortable', label: 'Comfortable' },
                  { value: 'compact', label: 'Compact' },
                ]}
                onChange={(value) => setDraft({ ...draft, density: value as UserSettings['density'] })}
              />
              <Picker
                label="Open the console on"
                value={draft.landingSection}
                options={LANDING_SECTIONS.some((o) => o.value === draft.landingSection) ? LANDING_SECTIONS : [...LANDING_SECTIONS, { value: draft.landingSection, label: canonicalLabel(draft.landingSection.toLowerCase(), 'Current section') }]}
                onChange={(value) => setDraft({ ...draft, landingSection: value })}
              />
              <Picker
                label="Rows per page"
                value={String(draft.defaultPageSize)}
                options={[10, 25, 50, 100].map((size) => ({
                  value: String(size),
                  label: String(size),
                }))}
                onChange={(value) => setDraft({ ...draft, defaultPageSize: Number(value) })}
              />
            </div>
            <div className="flex gap-2">
              <Button variant="primary" size="sm" className="disabled:cursor-not-allowed" isDisabled={!dirty || saving} onPress={save}>
                {saving ? 'Saving…' : 'Save settings'}
              </Button>
              {dirty && settings ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onPress={() => {
                    // Discard never resets the theme.
                    setDraft({ ...settings, theme: mode as UserSettings['theme'] })
                  }}
                >
                  Discard changes
                </Button>
              ) : null}
            </div>
            {saveState ? <DataStateView state={saveState} /> : null}
            {saveResult ? <p className="text-sm text-fg">{saveResult}</p> : null}
          </div>
          </>
        )}
        </LedgerSection>
        </div>
      )}
    </>
  )
}
