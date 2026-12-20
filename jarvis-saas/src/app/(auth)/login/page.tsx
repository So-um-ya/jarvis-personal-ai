import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { getServerEnv } from "@/lib/env/server";
import { signIn } from "../actions";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = typeof params.next === "string" ? params.next : undefined;
  const error = typeof params.error === "string" ? params.error : undefined;

  return (
    <>
      <h1 className="text-2xl font-medium tracking-tight">Welcome back</h1>
      <p className="mt-2 mb-8 text-sm text-muted-foreground">Sign in to continue to Jarvis.</p>
      <AuthForm
        mode="login"
        action={signIn}
        next={next}
        initialError={error}
        signupEnabled={getServerEnv().APP_ENABLE_SIGNUP}
      />
    </>
  );
}
