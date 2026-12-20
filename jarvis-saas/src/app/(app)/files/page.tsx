import type { Metadata } from 'next'
import { FilesView } from '@/components/files/files-view'
import { PageHeader } from '@/components/shell/page-header'
import { ApiError } from '@/lib/api'
import { requirePageUser } from '@/lib/auth'
import { getServerEnv } from '@/lib/env/server'
import { listFiles } from '@/lib/files'
import type { UserFile } from '@/types/api'

export const metadata: Metadata = { title: 'Files' }

export default async function FilesPage() {
  const { supabase, user } = await requirePageUser()
  let files: UserFile[] = []
  let loadError: string | null = null
  try {
    files = await listFiles(supabase, user.id)
  } catch (error) {
    loadError = error instanceof ApiError ? error.message : 'Could not load your files.'
  }

  return (
    <>
      <PageHeader title="Files" />
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-full px-4 py-8 md:px-8">
          <p className="mb-8 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Upload files and Jarvis can read, search and use them: “Summarise the contract I
            uploaded”, “What were total sales in Q3 in the spreadsheet?”, or “Email the proposal to
            Sam”. Files are private to your account.
          </p>
          {loadError ? (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-[13px] text-destructive"
            >
              {loadError} If you just updated Jarvis, run supabase/schema.sql in the Supabase SQL
              Editor.
            </p>
          ) : (
            <FilesView initialFiles={files} maxUploadMb={getServerEnv().FILES_MAX_UPLOAD_MB} />
          )}
        </div>
      </div>
    </>
  )
}
