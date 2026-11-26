import { Button, Link } from '@heroui/react'
import { PageHeader } from '../components/ui'

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" description="This route is not part of this portal yet." />
      <Button variant="primary" size="sm">
        <Link href="/">Return to overview</Link>
      </Button>
    </>
  )
}