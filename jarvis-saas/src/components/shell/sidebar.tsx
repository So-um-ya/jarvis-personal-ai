"use client";

import {
  ChevronsUpDown,
  LayoutDashboard,
  FolderOpen,
  Network,
  Workflow,
  LogOut,
  Plug,
  Plus,
  SlidersHorizontal,
  UserRound,
  AudioLines,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Profile } from "@/types/api";
import { ConversationList } from "./conversation-list";
import { useTheme, type ThemePreference } from "./theme-provider";
import { Logo } from "./logo";

const NAV = [
  { href: "/network", label: "Network", icon: Network, match: (p: string) => p === "/network" },
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, match: (p: string) => p === "/dashboard" },
  { href: "/chat", label: "Talk", icon: AudioLines, match: (p: string) => p.startsWith("/chat") },
  { href: "/workflows", label: "Workflows", icon: Workflow, match: (p: string) => p.startsWith("/workflows") },
  { href: "/files", label: "Files", icon: FolderOpen, match: (p: string) => p === "/files" },
  { href: "/connections", label: "Connections", icon: Plug, match: (p: string) => p === "/connections" },
  { href: "/settings/assistant", label: "Assistant", icon: SlidersHorizontal, match: (p: string) => p === "/settings/assistant" },
  { href: "/settings/account", label: "Account", icon: UserRound, match: (p: string) => p === "/settings/account" },
];

interface SidebarProps {
  profile: Profile;
  assistantName: string;
  onNavigate?: () => void;
}

export function SidebarContent({ profile, assistantName, onNavigate }: SidebarProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Link href="/network" onClick={onNavigate} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo name={assistantName} />
        </Link>
      </div>

      <div className="px-3 pb-3">
        <Button asChild className="label-mono h-9 w-full rounded-full text-[11.5px]">
          <Link href="/chat" onClick={onNavigate}>
            <Plus className="size-4" />
            New conversation
          </Link>
        </Button>
      </div>

      <nav aria-label="Main" className="px-3">
        <ul className="flex flex-col gap-px">
          {NAV.map(({ href, label, icon: Icon, match }) => {
            const active = match(pathname);
            return (
              <li key={href}>
                <Link
                  href={href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "label-mono flex h-9 items-center gap-2.5 rounded-full px-3.5 text-[11.5px] outline-none transition-colors",
                    "focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-surface-1 text-foreground shadow-raised"
                      : "text-muted-foreground hover:bg-surface-3/60 hover:text-foreground",
                  )}
                >
                  <Icon className={cn("size-4", active && "text-signal")} />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="mt-5 flex min-h-0 flex-1 flex-col">
        <p className="label-mono px-6 pb-1.5 text-[10.5px] text-subtle-foreground">
          History
        </p>
        <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <ConversationList onNavigate={onNavigate} />
        </div>
      </div>

      <div className="border-t p-3">
        <UserMenu profile={profile} />
      </div>
    </div>
  );
}

function UserMenu({ profile }: { profile: Profile }) {
  const name = profile.displayName || profile.email?.split("@")[0] || "Account";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center gap-2.5 rounded-lg p-1.5 text-left outline-none transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-surface-2"
        >
          <Avatar className="size-8 rounded-lg">
            {profile.avatarUrl && <AvatarImage src={profile.avatarUrl} alt="" />}
            <AvatarFallback className="rounded-lg bg-surface-3 text-[11px] font-medium">
              {initials(profile.displayName, profile.email)}
            </AvatarFallback>
          </Avatar>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{name}</span>
            {profile.email && (
              <span className="block truncate text-[11.5px] text-subtle-foreground">
                {profile.email}
              </span>
            )}
          </span>
          <ChevronsUpDown className="size-4 text-subtle-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
        <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
          {profile.email}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/settings/account">
            <UserRound /> Account settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings/assistant">
            <SlidersHorizontal /> Assistant settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <ThemeMenu />
        <DropdownMenuSeparator />
        <form action="/auth/signout" method="post">
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOut /> Sign out
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThemeMenu() {
  const { preference, setPreference } = useTheme();
  return (
    <>
      <DropdownMenuLabel className="label-mono text-[10.5px] font-normal text-subtle-foreground">Theme</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={preference} onValueChange={(value) => setPreference(value as ThemePreference)}>
        <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="system">System</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </>
  );
}
