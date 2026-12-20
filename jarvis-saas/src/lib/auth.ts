import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { unauthorized } from "@/lib/api";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Resolves the user from the session cookie, verified with Supabase Auth.
 * Identity always comes from here, never from request bodies.
 */
const getSession = cache(async () => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return { supabase, user: null };
  return { supabase, user: data.user };
});

/** For public pages: the signed-in user, or null. Never redirects. */
export async function getOptionalUser() {
  return (await getSession()).user;
}

/** For route handlers: throws a 401 ApiError when signed out. */
export async function requireApiUser() {
  const { supabase, user } = await getSession();
  if (!user) throw unauthorized();
  return { supabase, user };
}

/** For pages and layouts: redirects to /login when signed out. */
export async function requirePageUser() {
  const { supabase, user } = await getSession();
  if (!user) redirect("/login");
  return { supabase, user };
}
