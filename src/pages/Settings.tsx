import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@heroui/react'
import { ListBox, Select } from '../components/ui/Select'
import { DataStateView, LedgerSection, PageHeader, SkeletonTable, stateForError, type DataState } from '../components/ui'
import {
  fetchSettings,
  newIdempotencyKey,
  saveSettings,
  type UserSettings,
} from '../api'
import { useTheme, type ThemeMode } from '../theme/ThemeProvider'
import { formatLagosTime } from '../lib/money'

/**
 * Settings (`/settings`) — Wave 5.
 *
 * Your own console preferences, persisted on the backend
 * (per-user settings, Wave 0): theme, density, landing section
 * and default page size. Nothing is stored only in this browser —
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
    fetchSettings()
      .then((loaded) => {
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

  return (
    <>
      <PageHeader
        title="Settings"
      />
      {state.status === 'loading' ? (
        <SkeletonTable cols={2} />
      ) : draft === null ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <LedgerSection className="max-w-xl" title={<>Your preferences</>}>
<p className="mb-3 text-sm text-fg-muted">
              {settings?.persisted
                ? `Last saved ${formatLagosTime(settings.updatedAt) ?? 'previously'}.`
                : 'Showing defaults — you have not saved preferences yet.'}
            </p>
<div className="flex flex-col gap-4">
            <div className="grid gap-3 md:grid-cols-2">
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
                options={LANDING_SECTIONS}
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
        </LedgerSection>
      )}
    </>
  )
}
