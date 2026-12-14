import { Button, Link } from '@heroui/react'
import { PageHeader } from '../components/ui'

export default function NotFound() {
  return (
    <div className="flex max-w-lg flex-col gap-4">
      <PageHeader
        title="Page not found"
        description="This route is not part of the Admin Console. Check the URL or return to the overview."
      />
      <Button variant="primary" size="sm" className="w-fit">
        <Link href="/">Return to overview</Link>
      </Button>
    </div>
  )
}