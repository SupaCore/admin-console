import { Button, Card, Chip } from '@heroui/react'
import { PageHeader } from '../components/ui'
import { portalApp } from '../config/app'

const metrics = [
  { label: 'Active tenants', value: '—', status: 'Pilot' },
  { label: 'Rails healthy', value: '—', status: 'Planned' },
  { label: 'Open incidents', value: '0', status: 'Available' },
  { label: 'Deploy channel', value: 'sandbox', status: 'Pilot' },
]

export default function Overview() {
  return (
    <>
      <PageHeader title="Overview" description={portalApp.tagline} actions={<Button size="sm">New tenant</Button>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <Card key={metric.label} className="border border-line bg-canvas-elevated p-4">
            <Card.Header className="gap-2 p-0">
              <div className="flex w-full items-start justify-between gap-2">
                <Card.Title className="text-sm font-medium text-fg-muted">{metric.label}</Card.Title>
                <Chip color="accent">{metric.status}</Chip>
              </div>
              <p className="text-3xl font-semibold tracking-tight text-fg">{metric.value}</p>
            </Card.Header>
          </Card>
        ))}
      </div>
    </>
  )
}