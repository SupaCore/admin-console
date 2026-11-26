import { Button, Card } from '@heroui/react'
import { PageHeader } from '../components/ui'

export default function Tenants() {
  return (
    <>
      <PageHeader title="Tenants" description="Institutional workspaces and environment isolation." actions={<Button size="sm">Provision tenant</Button>} />
      <Card className="border border-line bg-canvas-elevated">
        <Card.Header>
          <Card.Title>No tenants configured</Card.Title>
          <Card.Description>Tenant registry integration is pending.</Card.Description>
        </Card.Header>
      </Card>
    </>
  )
}