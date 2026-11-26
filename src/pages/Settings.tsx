import { Card, Label, Switch } from '@heroui/react'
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
        <Card.Content className="flex flex-col gap-4">
          <Switch defaultSelected>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>Webhook failure alerts</Label>
            </Switch.Content>
          </Switch>
          <Switch>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>Weekly usage summary</Label>
            </Switch.Content>
          </Switch>
        </Card.Content>
      </Card>
    </>
  )
}