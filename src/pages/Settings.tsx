import { useCallback, useEffect, useState } from 'react'
import { Button, Card } from '@heroui/react'
import {
  DataStateView,
  ListBox,
  PageHeader,
  Select,
  SkeletonMetrics,
  stateForError,
  type DataState,
} from '../components/ui'
import { fetchSettings, newIdempotencyKey, saveSettings, type UserSettings } from '../api'

/**
 * Your console preferences, saved on the backend for your account only
 * (Wave 0 settings surface). If saving fails, the page says so plainly
 * — preferences never silently appear saved.
 */
const THEMES = [
  ['system', 'Match my device'],
  ['light', 'Light'],
  ['dark', 'Dark'],
] as const
const DENSITIES = [
  ['comfortable', 'Comfortable'],
  ['compact', 'Compact'],
] as const
const LANDING = [
  ['overview', 'Overview'],
  ['settlements', 'Settlements'],
  ['institutions', 'Institutions'],
  ['compliance', 'Compliance'],
  ['treasury', 'Treasury'],
  ['approvals', 'Approvals'],
  ['network', 'Network'],
  ['corridors', 'Corridors'],
  ['audit', 'Audit log'],
  ['settings', 'Settings'],
] as const
const PAGE_SIZES = [10, 25, 50, 100] as const

function Picker({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: ReadonlyArray<readonly [string, string]>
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
            {options.map(([id, text]) => (
              <ListBox.Item key={id} id={id}>
                {text}
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
      </Select>
    </label>
  )
}

export default function Settings() {
  const [settings, setSettings] = useState<UserSettings | null>(null)
  const [state, setState] = useState<DataState>({ status: 'loading' })
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)

  const load = useCallback(() => {
    setState({ status: 'loading' })
    fetchSettings()
      .then((result) => {
        setSettings(result)
        setState({ status: 'empty', title: '', description: '' })
      })
      .catch((error: unknown) => setState(stateForError(error)))
  }, [])
  useEffect(() => {
    load()
  }, [load])

  const save = () => {
    if (!settings) return
    setSaving(true)
    setSaved(null)
    saveSettings(
      {
        theme: settings.theme,
        density: settings.density,
        landingSection: settings.landingSection,
        defaultPageSize: settings.defaultPageSize,
      },
      { idempotencyKey: newIdempotencyKey() },
    )
      .then((result) => {
        setSettings(result)
        setSaved('Saved. These preferences now follow your account.')
      })
      .catch((error: unknown) => setState(stateForError(error)))
      .finally(() => setSaving(false))
  }

  return (
    <>
      <PageHeader title="Settings" description="Your own console preferences. They are saved to your account, not just this browser." />
      {state.status === 'loading' && settings === null ? (
        <SkeletonMetrics count={1} />
      ) : settings === null ? (
        <DataStateView state={state} onRetry={load} />
      ) : (
        <Card className="max-w-xl border border-line bg-canvas-elevated">
          <Card.Header>
            <Card.Title>Preferences</Card.Title>
            <Card.Description>
              {settings.persisted
                ? 'Loaded from your saved preferences.'
                : 'You have not saved preferences yet — these are the defaults.'}
            </Card.Description>
          </Card.Header>
          <Card.Content className="flex flex-col gap-4">
            <Picker label="Theme" value={settings.theme} options={THEMES} onChange={(v) => setSettings({ ...settings, theme: v })} />
            <Picker label="Spacing" value={settings.density} options={DENSITIES} onChange={(v) => setSettings({ ...settings, density: v })} />
            <Picker label="Start page" value={settings.landingSection} options={LANDING} onChange={(v) => setSettings({ ...settings, landingSection: v })} />
            <Picker
              label="Rows per page"
              value={String(settings.defaultPageSize)}
              options={PAGE_SIZES.map((n) => [String(n), String(n)] as const)}
              onChange={(v) => setSettings({ ...settings, defaultPageSize: Number(v) })}
            />
            <div>
              <Button variant="primary" size="sm" onPress={save} isDisabled={saving}>
                {saving ? 'Saving…' : 'Save preferences'}
              </Button>
            </div>
            {state.status === 'error' || state.status === 'unavailable' ? (
              <DataStateView state={state} onRetry={load} />
            ) : null}
            {saved ? <p className="text-sm text-fg">{saved}</p> : null}
          </Card.Content>
        </Card>
      )}
    </>
  )
}
