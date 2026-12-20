import { z } from "zod";

// Non-secret configuration. Only server code and the proxy read these, so
// they are looked up at runtime (bracket access skips build-time inlining)
// and one build or Docker image works with any Supabase project.
const schema = z.object({
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.url({
    message: "NEXT_PUBLIC_SUPABASE_URL must be your Supabase project URL",
  }),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z
    .string({ message: "NEXT_PUBLIC_SUPABASE_ANON_KEY is required" })
    .min(1, "NEXT_PUBLIC_SUPABASE_ANON_KEY is required"),
});

export type PublicEnv = z.infer<typeof schema>;

let cached: PublicEnv | undefined;

export function getPublicEnv(): PublicEnv {
  if (cached) return cached;
  const read = (key: keyof PublicEnv) => process.env[key]?.trim() || undefined;
  const parsed = schema.safeParse({
    NEXT_PUBLIC_APP_URL: read("NEXT_PUBLIC_APP_URL"),
    NEXT_PUBLIC_SUPABASE_URL: read("NEXT_PUBLIC_SUPABASE_URL"),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: read("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  });
  if (!parsed.success) {
    throw new Error(
      `Invalid public configuration:\n${formatIssues(parsed.error)}\nSet these in .env.local (see .env.example).`,
    );
  }
  cached = parsed.data;
  return cached;
}

export function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  - ${issue.path.join(".") || "value"}: ${issue.message}`)
    .join("\n");
}
