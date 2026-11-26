import { Card } from '@heroui/react'
import { PageHeader } from '../components/ui'

export default function Operations() {
  return (
    <>
      <PageHeader title="Operations" description="Rail health, feature flags, and deployment controls." />
      <Card className="border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>Operations console</Card.Title>
          <Card.Description>Placeholder surface for SRE workflows.</Card.Description>
        </Card.Header>
      </Card>
    </>
  )
}