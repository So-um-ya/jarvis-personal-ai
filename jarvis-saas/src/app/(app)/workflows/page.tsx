import { ArrowRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { PageHeader } from '@/components/shell/page-header'
import { NewWorkflow } from '@/components/workflows/new-workflow'
import { SchedulesView } from '@/components/workflows/schedules-view'
import { TemplateGallery } from '@/components/workflows/template-gallery'
import { TemplateFlow } from '@/components/workflows/template-flow'
import { WorkflowList } from '@/components/workflows/workflow-list'
import { ApiError } from '@/lib/api'
import { requirePageUser } from '@/lib/auth'
import { getIntegrationStatus, getServerEnv } from '@/lib/env/server'
import { cn } from '@/lib/utils'
import { listWorkflows } from '@/lib/workflows/store'
import { listSchedules } from '@/lib/workflows/schedules'
import { listTemplates } from '@/lib/workflows/template-store'
import { BUILT_IN_TEMPLATES } from '@/lib/workflows/templates'
import type { ScheduleSummary, WorkflowSummary } from '@/types/api'

export const metadata: Metadata = { title: 'Workflows' }

const FEATURED = ['instagram-ai-post', 'linkedin-news-post', 'news-digest-email']

export default async function WorkflowsPage({ searchParams }: PageProps<'/workflows'>) {
  const { tab } = await searchParams
  const showTemplates = tab === 'templates'
  const showSchedules = tab === 'schedules'
  const { supabase, user } = await requirePageUser()
  const enabled = getIntegrationStatus().workflows
  const maxUploadMb = getServerEnv().FILES_MAX_UPLOAD_MB

  return (
    <>
      <PageHeader title="Workflows" />
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto grid max-full gap-8 px-4 py-8 md:px-8">
          <nav
            aria-label="Workflow sections"
            className="flex w-fit gap-1 rounded-full border bg-surface-2 p-1"
          >
            {[
              {
                href: '/workflows',
                label: 'Your workflows',
                active: !showTemplates && !showSchedules,
              },
              { href: '/workflows?tab=templates', label: 'Templates', active: showTemplates },
              { href: '/workflows?tab=schedules', label: 'Schedules', active: showSchedules },
              { href: '/workflows/builder', label: 'Builder', active: false },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? 'page' : undefined}
                className={cn(
                  'label-mono flex h-8 items-center rounded-full px-4 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                  item.active
                    ? 'bg-surface-1 text-foreground shadow-raised'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          {showSchedules ? (
            <Schedules supabase={supabase} userId={user.id} />
          ) : showTemplates ? (
            <Suspense>
              <TemplateGallery
                initial={await listTemplates(supabase, user.id)}
                maxUploadMb={maxUploadMb}
                enabled={enabled}
              />
            </Suspense>
          ) : (
            <YourWorkflows
              supabase={supabase}
              userId={user.id}
              enabled={enabled}
              maxUploadMb={maxUploadMb}
            />
          )}
        </div>
      </div>
    </>
  )
}

async function Schedules({
  supabase,
  userId,
}: {
  supabase: Awaited<ReturnType<typeof requirePageUser>>['supabase']
  userId: string
}) {
  let schedules: ScheduleSummary[] = []
  let loadError: string | null = null
  try {
    schedules = await listSchedules(supabase, userId)
  } catch (error) {
    loadError = error instanceof ApiError ? error.message : 'Could not load your schedules.'
  }
  return <SchedulesView initial={schedules} loadError={loadError} />
}

async function YourWorkflows({
  supabase,
  userId,
  enabled,
  maxUploadMb,
}: {
  supabase: Awaited<ReturnType<typeof requirePageUser>>['supabase']
  userId: string
  enabled: boolean
  maxUploadMb: number
}) {
  let workflows: WorkflowSummary[] = []
  let loadError: string | null = null
  try {
    workflows = await listWorkflows(supabase, userId)
  } catch (error) {
    loadError = error instanceof ApiError ? error.message : 'Could not load your workflows.'
  }
  const featured = FEATURED.map((id) => BUILT_IN_TEMPLATES.find((t) => t.id === id)!).filter(
    Boolean
  )

  return (
    <>
      <NewWorkflow maxUploadMb={maxUploadMb} enabled={enabled} />

      <section aria-labelledby="start-from-template" className="grid gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="start-from-template" className="text-sm font-medium">
            Start from a template
          </h2>
          <Link
            href="/workflows?tab=templates"
            className="inline-flex items-center gap-1 text-[12.5px] text-muted-foreground hover:text-foreground"
          >
            All templates <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <ul className="grid gap-3 sm:grid-cols-3">
          {featured.map((template) => (
            <li key={template.id}>
              <Link
                href={`/workflows?tab=templates&use=${template.id}`}
                className="flex h-full flex-col gap-3 rounded-2xl border bg-surface-1 p-4 shadow-raised outline-none transition-all hover:-translate-y-0.5 hover:border-border-strong focus-visible:ring-2 focus-visible:ring-ring"
              >
                <TemplateFlow steps={template.steps} />
                <span className="text-[13px] leading-snug font-medium">{template.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="runs" className="grid gap-3">
        <h2 id="runs" className="text-sm font-medium">
          Your workflows
        </h2>
        {loadError ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-[13px] text-destructive"
          >
            {loadError} If you just updated Jarvis, run supabase/schema.sql in the Supabase SQL
            Editor.
          </p>
        ) : (
          <WorkflowList initial={workflows} />
        )}
      </section>
    </>
  )
}
