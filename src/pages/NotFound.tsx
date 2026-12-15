import { Button, Link } from '@heroui/react'
import { PageHeader } from '../components/ui'

export default function NotFound() {
  return (
    <div className="flex max-w-lg flex-col gap-4">
      <PageHeader
        title="Page not found"
      />
      <Button variant="primary" size="sm" className="w-fit">
        <Link href="/">Return to overview</Link>
      </Button>
    </div>
  )
}