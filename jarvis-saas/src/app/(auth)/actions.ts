"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { getAuthRedirectUrl, getServerEnv } from "@/lib/env/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { credentialsSchema, signupSchema } from "@/lib/validation";

export interface AuthState {
  error?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  notice?: string;
  values?: { email?: string; displayName?: string };
}

function safeNext(value: FormDataEntryValue | null) {
  const next = typeof value === "string" ? value : "";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/network";
}

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const parsed = credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  const values = { email: String(formData.get("email") ?? "") };
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const message =
      error.code === "invalid_credentials"
        ? "Incorrect email or password."
        : error.code === "email_not_confirmed"
          ? "Confirm your email address first. Check your inbox for the link."
          : "Could not sign in right now. Please try again.";
    if (!error.code) console.error("[auth] sign-in failed", error.message);
    return { error: message, values };
  }
  redirect(safeNext(formData.get("next")));
}

export async function signUp(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const values = {
    email: String(formData.get("email") ?? ""),
    displayName: String(formData.get("displayName") ?? ""),
  };
  if (!getServerEnv().APP_ENABLE_SIGNUP) {
    return { error: "New registrations are currently closed.", values };
  }

  const parsed = signupSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    displayName: formData.get("displayName") || undefined,
  });
  if (!parsed.success) {
    return { fieldErrors: z.flattenError(parsed.error).fieldErrors, values };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: getAuthRedirectUrl(),
      data: parsed.data.displayName ? { display_name: parsed.data.displayName } : undefined,
    },
  });
  if (error) {
    return { error: error.message, values };
  }
  if (!data.session) {
    return {
      notice: `We sent a confirmation link to ${parsed.data.email}. Open it to finish creating your account.`,
      values,
    };
  }
  redirect("/network");
}
