"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import type { AuthState } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface AuthFormProps {
  mode: "login" | "signup";
  action: (state: AuthState, formData: FormData) => Promise<AuthState>;
  next?: string;
  initialError?: string;
  signupEnabled: boolean;
}

export function AuthForm({ mode, action, next, initialError, signupEnabled }: AuthFormProps) {
  const [state, formAction, pending] = useActionState(action, { error: initialError });
  const isSignup = mode === "signup";

  if (state.notice) {
    return (
      <div className="grid gap-4 text-center">
        <p className="text-sm leading-relaxed text-muted-foreground" role="status">
          {state.notice}
        </p>
        <Button asChild variant="outline" className="h-10">
          <Link href="/login">Back to sign in</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-5" noValidate>
      {next && <input type="hidden" name="next" value={next} />}

      {isSignup && (
        <Field label="Name" name="displayName" error={state.fieldErrors?.displayName?.[0]}>
          <Input
            id="displayName"
            name="displayName"
            autoComplete="name"
            placeholder="What should Jarvis call you?"
            defaultValue={state.values?.displayName}
            className="h-10"
          />
        </Field>
      )}

      <Field label="Email" name="email" error={state.fieldErrors?.email?.[0]}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.values?.email}
          aria-invalid={Boolean(state.fieldErrors?.email)}
          className="h-10"
        />
      </Field>

      <Field label="Password" name="password" error={state.fieldErrors?.password?.[0]}>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={isSignup ? "new-password" : "current-password"}
          required
          minLength={8}
          aria-invalid={Boolean(state.fieldErrors?.password)}
          className="h-10"
        />
      </Field>

      {state.error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive">
          {state.error}
        </p>
      )}

      <Button type="submit" disabled={pending} className="h-10 text-[14px]">
        {pending && <Loader2 className="animate-spin" />}
        {isSignup ? "Create account" : "Sign in"}
      </Button>

      <p className="text-center text-[13px] text-muted-foreground">
        {isSignup ? (
          <>
            Already have an account?{" "}
            <Link href="/login" className="text-foreground underline-offset-4 hover:underline">
              Sign in
            </Link>
          </>
        ) : signupEnabled ? (
          <>
            New to Jarvis?{" "}
            <Link href="/signup" className="text-foreground underline-offset-4 hover:underline">
              Create an account
            </Link>
          </>
        ) : null}
      </p>
    </form>
  );
}

function Field({
  label,
  name,
  error,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={name} className="text-[13px] text-muted-foreground">
        {label}
      </Label>
      {children}
      {error && <p className="text-[12.5px] text-destructive">{error}</p>}
    </div>
  );
}
