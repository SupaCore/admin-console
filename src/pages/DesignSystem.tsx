import { useState } from 'react'
import { Alert, Button, Card, Chip, Input, Label, TextField } from '@heroui/react'
import { AreaChart } from '../components/charts/AreaChart'
import { ChartCard } from '../components/charts/ChartCard'
import {
  EmptyInline,
  FilterBar,
  FilterField,
  MetricCard,
  MetricsRow,
  PageHeader,
  SectionTabs,
  SkeletonChart,
  SkeletonMetrics,
  SkeletonTable,
  StatusBadge,
} from '../components/ui'

const SAMPLE_SERIES = [
  { label: 'Mon', value: 12, valueText: '12' },
  { label: 'Tue', value: 18, valueText: '18' },
  { label: 'Wed', value: 9, valueText: '9' },
  { label: 'Thu', value: 22, valueText: '22' },
  { label: 'Fri', value: 15, valueText: '15' },
]

export default function DesignSystem() {
  const [tab, setTab] = useState('one')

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

        <section>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-fg-muted">
            Megapage primitives
          </h2>
          <div className="flex max-w-3xl flex-col gap-6">
            <div>
              <p className="mb-2 text-xs text-fg-muted">SectionTabs — controlled in-page navigation</p>
              <SectionTabs
                tabs={[
                  { id: 'one', label: 'Balances', count: 12 },
                  { id: 'two', label: 'Actions' },
                  { id: 'three', label: 'Filings' },
                ]}
                activeId={tab}
                onChange={setTab}
              />
              <p className="text-sm text-fg-muted">Active tab: {tab}</p>
            </div>

            <div>
              <p className="mb-2 text-xs text-fg-muted">FilterBar + FilterField</p>
              <FilterBar actions={<Button size="sm" variant="secondary">Apply</Button>}>
                <FilterField label="Status">
                  <Input aria-label="Status filter" placeholder="Any status" />
                </FilterField>
                <FilterField label="Institution">
                  <Input aria-label="Institution filter" placeholder="institution id" />
                </FilterField>
              </FilterBar>
            </div>

            <div>
              <p className="mb-2 text-xs text-fg-muted">MetricCard + MetricsRow</p>
              <MetricsRow>
                <MetricCard label="Gateway" value="ok" hint="Last check 2m ago" />
                <MetricCard label="Dead-letters" value="3" href="/events" />
                <MetricCard label="Webhook failures" value="1" />
                <MetricCard label="Kafka failures" value="0" />
              </MetricsRow>
            </div>

            <div>
              <p className="mb-2 text-xs text-fg-muted">StatusBadge</p>
              <div className="flex flex-wrap gap-2">
                <StatusBadge status="ok" />
                <StatusBadge status="pending" />
                <StatusBadge status="down" />
                <StatusBadge variant="neutral">planned</StatusBadge>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs text-fg-muted">EmptyInline</p>
              <div className="rounded-[var(--radius-panel)] border border-line bg-canvas-elevated">
                <EmptyInline>No rows match these filters.</EmptyInline>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs text-fg-muted">Skeleton (metrics, table, chart)</p>
              <SkeletonMetrics count={4} />
              <div className="mt-3">
                <SkeletonTable rows={3} cols={4} />
              </div>
              <div className="mt-3">
                <SkeletonChart />
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs text-fg-muted">ChartCard</p>
              <ChartCard title="Settlement volume" description="Sample area series — not live data">
                <AreaChart data={SAMPLE_SERIES} />
              </ChartCard>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}