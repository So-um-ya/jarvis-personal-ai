import type { Metadata } from 'next'
import { ConnectionsView } from '@/components/connections/connections-view'
import { PageHeader } from '@/components/shell/page-header'
import { ApiError } from '@/lib/api'
import { requirePageUser } from '@/lib/auth'
import { getAssistantSettings } from '@/lib/db/settings'
import { getIntegrationStatus } from '@/lib/env/server'
import { listIntegrations } from '@/lib/integrations/composio'
import type { AppIntegration } from '@/types/api'

export const metadata: Metadata = { title: 'Connections' }

export default async function ConnectionsPage({ searchParams }: PageProps<'/connections'>) {
  const { supabase, user } = await requirePageUser()
  const params = await searchParams
  const configured = getIntegrationStatus()
  const settings = await getAssistantSettings(supabase, user.id)

  let integrations: AppIntegration[] = []
  let loadError: string | null = null
  if (configured.apps) {
    try {
      integrations = await listIntegrations(user.id)
    } catch (error) {
      loadError = error instanceof ApiError ? error.message : 'Could not load your apps.'
    }
  }

  // Composio sends the user back here with the app and outcome in the query.
  const app = typeof params.app === 'string' ? params.app : null
  const status = typeof params.status === 'string' ? params.status : null

  return (
    <>
      <PageHeader title="Connections" />
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-full px-4 py-8 md:px-8">
          <p className="mb-8 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Give {settings.assistantName} access to the web and your accounts. Ask things like
            “Summarise my unread emails”, “Find the Q3 report in my Drive”, “Add my meeting notes to
            Notion” or “How did my last five posts perform?”. Sign-in happens with each platform
            directly; {settings.assistantName} never sees your passwords.
          </p>
          <ConnectionsView
            configured={configured}
            enabled={{
              browser: settings.browserEnabled,
              apps: settings.appsEnabled,
              confirm: settings.confirmActions,
            }}
            initialIntegrations={integrations}
            loadError={loadError}
            returnedFrom={app ? { app, failed: status !== null && status !== 'success' } : null}
          />
        </div>
      </div>
    </>
  )
}
