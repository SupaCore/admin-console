import { Alert, Button, Card, Chip, Input, Label, TextField } from '@heroui/react'
import { PageHeader } from '../components/ui'

export default function DesignSystem() {
  return (
    <>
      <PageHeader
        title="Design system"
        description="Living reference for SupaCore portal chrome — HeroUI v3 on Tailwind v4 with institutional tokens."
      />
      <div className="flex flex-col gap-10">
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">Buttons</h2>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">Chips</h2>
          <div className="flex flex-wrap gap-2">
            <Chip>Default</Chip>
            <Chip color="accent">Accent</Chip>
            <Chip color="success">Success</Chip>
            <Chip color="warning">Warning</Chip>
            <Chip color="danger">Danger</Chip>
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">Fields</h2>
          <TextField className="max-w-sm">
            <Label>Institution name</Label>
            <Input placeholder="Acme Bank Ltd." />
          </TextField>
        </section>
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">Alerts</h2>
          <Alert className="max-w-xl">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>Status discipline</Alert.Title>
              <Alert.Description>
                Labels such as Pilot and Planned are placeholders until capabilities are verified in production.
              </Alert.Description>
            </Alert.Content>
          </Alert>
        </section>
        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">Card</h2>
          <Card className="max-w-md border border-line">
            <Card.Header>
              <Card.Title>Institutional surface</Card.Title>
              <Card.Description>Stripe / Circle / Ripple–inspired density with SupaCore purple accent.</Card.Description>
            </Card.Header>
          </Card>
        </section>
      </div>
    </>
  )
}