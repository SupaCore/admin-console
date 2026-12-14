import { Card } from '@heroui/react'
import { PageHeader } from '../components/ui'

export default function Settings() {
  return (
    <>
      <PageHeader title="Settings" description="Workspace preferences and notification defaults." />
      <Card className="max-w-xl border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Notifications</Card.Title>
          <Card.Description>Email digests for integration health and quota thresholds.</Card.Description>
        </Card.Header>
        <Card.Content className="flex flex-col gap-3 text-sm text-fg-muted">
          <p>
            Notification preferences are not persisted yet. When workspace settings land on the
            gateway, this page will load and save your choices — nothing is stored locally today.
          </p>
          <p>
            Until then, alert routing follows backend{' '}
            <span className="font-mono text-fg">docs/admin-alert-delivery.md</span> and on-call
            contacts on the On-call escalation page.
          </p>
        </Card.Content>
      </Card>
    </>
  )
}