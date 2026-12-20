"use client";

import { Loader2, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/client-api";
import { LIMITS } from "@/lib/constants";
import type { Profile } from "@/types/api";
import { SettingsField, SettingsSection } from "./settings-section";

export function AccountForm({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile.displayName ?? "");
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = displayName !== (profile.displayName ?? "") || avatarUrl !== (profile.avatarUrl ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.updateProfile({ displayName: displayName.trim(), avatarUrl: avatarUrl.trim() });
      toast.success("Profile saved");
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <form onSubmit={submit}>
        <SettingsSection title="Profile" description="Your assistant uses your name in conversation.">
          <SettingsField id="email" label="Email">
            <Input id="email" value={profile.email ?? ""} disabled className="h-9 max-w-sm" />
          </SettingsField>
          <SettingsField id="displayName" label="Name">
            <Input
              id="displayName"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={LIMITS.displayName}
              autoComplete="name"
              className="h-9 max-w-sm"
            />
          </SettingsField>
          <SettingsField id="avatarUrl" label="Avatar URL" hint="Optional. An https link to a square image.">
            <Input
              id="avatarUrl"
              type="url"
              inputMode="url"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://…"
              className="h-9 max-w-sm"
            />
          </SettingsField>
          <div>
            <Button type="submit" disabled={!dirty || saving}>
              {saving && <Loader2 className="animate-spin" />}
              Save profile
            </Button>
          </div>
        </SettingsSection>
      </form>

      <SettingsSection title="Session" description="Sign out of Jarvis on this device.">
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="outline">
            <LogOut /> Sign out
          </Button>
        </form>
      </SettingsSection>
    </>
  );
}
