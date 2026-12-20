import type { Metadata } from 'next'
import { AccountForm } from '@/components/settings/account-form'
import { PageHeader } from '@/components/shell/page-header'
import { requirePageUser } from '@/lib/auth'
import { getProfile } from '@/lib/db/profiles'

export const metadata: Metadata = { title: 'Account' }

export default async function AccountSettingsPage() {
  const { supabase, user } = await requirePageUser()
  const profile = await getProfile(supabase, user)

  return (
    <>
      <PageHeader title="Account" />
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-full px-4 py-8 md:px-8">
          <AccountForm profile={profile} />
        </div>
      </div>
    </>
  )
}
