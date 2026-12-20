"use client";

import { Menu } from "lucide-react";
import { createContext, use, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { Conversation, Profile } from "@/types/api";
import { FilePreviewProvider } from "@/components/files/file-preview";
import { PreviewProvider } from "@/components/preview/preview";
import { ConversationsProvider } from "./conversations-provider";
import { RealtimeProvider, type RealtimeConfig } from "./realtime-provider";
import { WorkflowNotifier } from "./workflow-notifier";
import { AccountContextSync } from "./account-context-sync";
import { OverviewLauncher } from "./overview";
import { SidebarContent } from "./sidebar";

const MobileNavContext = createContext<() => void>(() => {});

/** Opens the navigation drawer on small screens. */
export function MobileNavButton() {
  const open = use(MobileNavContext);
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={open}
      aria-label="Open navigation"
      className="-ml-1.5 text-muted-foreground md:hidden"
    >
      <Menu className="size-5" />
    </Button>
  );
}

export function AppShell({
  profile,
  assistantName,
  conversations,
  realtime,
  signedInAt,
  children,
}: {
  profile: Profile;
  assistantName: string;
  conversations: Conversation[];
  realtime: RealtimeConfig;
  /** When the user last signed in: the overview shows once per sign-in. */
  signedInAt: string | null;
  children: ReactNode;
}) {
  const [navOpen, setNavOpen] = useState(false);

  return (
    <RealtimeProvider config={realtime}>
      <WorkflowNotifier />
      <AccountContextSync />
      <FilePreviewProvider>
      <PreviewProvider>
      <ConversationsProvider initial={conversations}>
        <MobileNavContext value={() => setNavOpen(true)}>
          <div className="flex h-dvh overflow-hidden">
            <aside className="hidden w-64 shrink-0 border-r bg-sidebar md:block">
              <SidebarContent profile={profile} assistantName={assistantName} />
            </aside>

            <Sheet open={navOpen} onOpenChange={setNavOpen}>
              <SheetContent side="left" className="w-72 gap-0 bg-sidebar p-0" showCloseButton={false}>
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <SidebarContent
                  profile={profile}
                  assistantName={assistantName}
                  onNavigate={() => setNavOpen(false)}
                />
              </SheetContent>
            </Sheet>

            {/* relative: hidden absolutely-positioned bits (e.g. native selects behind
                custom ones) stay inside the page instead of stretching the document. */}
            <main className="bg-dots relative flex min-w-0 flex-1 flex-col">{children}</main>
          </div>
          <OverviewLauncher
            userId={realtime.userId}
            signedInAt={signedInAt}
            userName={profile.displayName?.split(/\s+/)[0] ?? null}
            assistantName={assistantName}
          />
        </MobileNavContext>
      </ConversationsProvider>
      </PreviewProvider>
      </FilePreviewProvider>
    </RealtimeProvider>
  );
}
