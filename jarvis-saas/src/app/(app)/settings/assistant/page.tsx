import type { Metadata } from 'next'
import { AssistantSettingsForm } from '@/components/settings/assistant-settings-form'
import { PageHeader } from '@/components/shell/page-header'
import { requirePageUser } from '@/lib/auth'
import { getAssistantSettings, getSettingsOptions } from '@/lib/db/settings'
import { getClientFeatures } from '@/lib/env/server'

export const metadata: Metadata = { title: 'Assistant settings' }

export default async function AssistantSettingsPage() {
  const { supabase, user } = await requirePageUser()
  const settings = await getAssistantSettings(supabase, user.id)

  return (
    <>
      <PageHeader title="Assistant" />
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-full px-4 pt-8 md:px-8">
          <AssistantSettingsForm
            initial={settings}
            options={getSettingsOptions()}
            features={getClientFeatures()}
          />
        </div>
      </div>
    </>
  )
}
