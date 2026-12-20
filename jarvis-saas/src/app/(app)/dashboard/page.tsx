import { ArrowRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { ActivityChart } from '@/components/dashboard/activity-chart'
import { OpenOverviewButton } from '@/components/shell/open-overview-button'
import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { requirePageUser } from '@/lib/auth'
import { listConversations } from '@/lib/db/conversations'
import { getAssistantSettings } from '@/lib/db/settings'
import { getUsageStats } from '@/lib/db/stats'
import { formatRelative } from '@/lib/format'
//
export const metadata: Metadata = { title: 'Dashboard' }

export default async function DashboardPage() {
  const { supabase, user } = await requirePageUser()
  const [stats, recent, settings] = await Promise.all([
    getUsageStats(supabase, user.id),
    listConversations(supabase, user.id, 6),
    getAssistantSettings(supabase, user.id),
  ])
  const voiceShare = stats.messages ? Math.round((stats.voiceMessages / stats.messages) * 100) : 0

  return (
    <>
      <PageHeader title="Dashboard">
        <OpenOverviewButton />
      </PageHeader>
      <div className="scrollbar-thin flex-1 overflow-y-auto">
        <div className="mx-auto grid max-full gap-8 px-4 py-8 md:px-8">
          <Link
            href="/network"
            className="group flex items-center justify-between gap-4 rounded-xl border border-signal/25 bg-signal-dim px-5 py-4 outline-none transition-colors hover:border-signal/45 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>
              <span className="block text-[14px] font-medium">Neural network</span>
              <span className="block text-[12.5px] text-muted-foreground">
                See Jarvis, its agents and your connected apps working live.
              </span>
            </span>
            <ArrowRight className="size-4 text-signal transition-transform group-hover:translate-x-0.5" />
          </Link>

          <section
            aria-label="Totals"
            className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4"
          >
            <Stat label="Conversations" value={stats.conversations} />
            <Stat label="Messages" value={stats.messages} />
            <Stat label="Spoken" value={stats.voiceMessages} />
            <Stat label="Voice share" value={`${voiceShare}%`} />
          </section>

          <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
            <section className="rounded-xl border bg-surface-1 p-5 md:p-6">
              <h2 className="text-sm font-medium">Activity</h2>
              <p className="mt-1 mb-6 text-[13px] text-muted-foreground">
                Messages per day, last 14 days (UTC)
              </p>
              <ActivityChart daily={stats.daily} />
            </section>

            <section className="rounded-xl border bg-surface-1 p-5 md:p-6">
              <h2 className="text-sm font-medium">Assistant</h2>
              <dl className="mt-4 grid gap-3 text-[13px]">
                <Row term="Name" value={settings.assistantName} />
                <Row term="Voice" value={settings.voice} />
                <Row term="Model" value={settings.realtimeModel} mono />
                <Row
                  term="Starts in"
                  value={settings.preferredMode === 'voice' ? 'Voice' : 'Text'}
                />
              </dl>
              <Button asChild variant="outline" size="sm" className="mt-5 w-full">
                <Link href="/settings/assistant">Customize</Link>
              </Button>
            </section>
          </div>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-medium">Recent conversations</h2>
              <Button asChild variant="ghost" size="sm" className="text-muted-foreground">
                <Link href="/chat">
                  New <ArrowRight />
                </Link>
              </Button>
            </div>
            {recent.length === 0 ? (
              <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                No conversations yet.{' '}
                <Link href="/chat" className="text-foreground underline-offset-4 hover:underline">
                  Start one
                </Link>
                .
              </p>
            ) : (
              <ul className="divide-y overflow-hidden rounded-xl border bg-surface-1">
                {recent.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/chat/${c.id}`}
                      className="flex items-center justify-between gap-4 px-5 py-3.5 text-[13.5px] outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2"
                    >
                      <span className="truncate">{c.title ?? 'Untitled conversation'}</span>
                      <span className="shrink-0 font-mono text-[11px] text-subtle-foreground">
                        {formatRelative(c.updatedAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  )
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="bg-surface-1 p-5">
      <p className="font-mono text-[10.5px] tracking-[0.12em] text-subtle-foreground uppercase">
        {label}
      </p>
      <p className="mt-2 text-3xl font-medium tracking-tight tabular-nums">
        {typeof value === 'number' ? value.toLocaleString() : value}
      </p>
    </div>
  )
}

function Row({ term, value, mono }: { term: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className={mono ? 'truncate font-mono text-[12px]' : 'truncate capitalize'}>{value}</dd>
    </div>
  )
}
