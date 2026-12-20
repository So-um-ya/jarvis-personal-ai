import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { PageHeader } from '@/components/shell/page-header'
import { WorkflowDetailView } from '@/components/workflows/workflow-detail'
import { ApiError } from '@/lib/api'
import { requirePageUser } from '@/lib/auth'
import { getWorkflow } from '@/lib/workflows/store'

export const metadata: Metadata = { title: 'Workflow' }

export default async function WorkflowPage({ params }: PageProps<'/workflows/[id]'>) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const { supabase, user } = await requirePageUser()
  const workflow = await getWorkflow(supabase, user.id, id).catch((error) => {
    if (error instanceof ApiError && error.status === 404) notFound()
    throw error
  })

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Link href="/workflows" className="text-muted-foreground hover:text-foreground">
              Workflows
            </Link>
            <span className="text-subtle-foreground">/</span>
            <span className="truncate">{workflow.title}</span>
          </span>
        }
      />
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-full px-4 py-8 md:px-8">
          <WorkflowDetailView initial={workflow} />
        </div>
      </div>
    </>
  )
}
