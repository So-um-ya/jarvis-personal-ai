import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { AuthForm } from "@/components/auth/auth-form";
import { Button } from "@/components/ui/button";
import { getServerEnv } from "@/lib/env/server";
import { signUp } from "../actions";

export const metadata: Metadata = { title: "Create account" };

export default async function SignupPage() {
  await connection();
  const enabled = getServerEnv().APP_ENABLE_SIGNUP;

  if (!enabled) {
    return (
      <>
        <h1 className="text-2xl font-medium tracking-tight">Registration is closed</h1>
        <p className="mt-2 mb-8 text-sm text-muted-foreground">
          New accounts can’t be created right now. If you already have one, sign in.
        </p>
        <Button asChild className="h-10 w-full">
          <Link href="/login">Sign in</Link>
        </Button>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-medium tracking-tight">Create your account</h1>
      <p className="mt-2 mb-8 text-sm text-muted-foreground">Set up your personal assistant in under a minute.</p>
      <AuthForm mode="signup" action={signUp} signupEnabled />
    </>
  );
}
