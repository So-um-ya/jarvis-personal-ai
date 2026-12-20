import "server-only";
import type { User } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api";
import type { SupabaseServerClient } from "@/lib/supabase/server";
import type { Profile } from "@/types/api";

export async function getProfile(
  supabase: SupabaseServerClient,
  user: User,
): Promise<Profile> {
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  if (error) console.error("[db] profile", error.message);
  return {
    id: user.id,
    email: user.email ?? null,
    displayName: data?.display_name ?? null,
    avatarUrl: data?.avatar_url ?? null,
  };
}

export async function updateProfile(
  supabase: SupabaseServerClient,
  user: User,
  patch: { displayName: string; avatarUrl?: string },
): Promise<Profile> {
  const update: { display_name: string | null; avatar_url?: string | null } = {
    display_name: patch.displayName || null,
  };
  if (patch.avatarUrl !== undefined) update.avatar_url = patch.avatarUrl || null;

  const { error } = await supabase
    .from("profiles")
    .update(update)
    .eq("id", user.id);
  if (error) {
    console.error("[db] profile", error.message);
    throw new ApiError(500, "database_error", "Could not save your profile.");
  }
  return getProfile(supabase, user);
}

/** First name for greetings, or null when the user has not set a name. */
export function firstName(profile: Profile) {
  const name = profile.displayName?.trim();
  if (name) return name.split(/\s+/)[0];
  return null;
}
