"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-lg font-medium tracking-tight">This view couldn’t load</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        {process.env.NODE_ENV === "development"
          ? error.message
          : "Check your connection and try again. Your conversations are safe."}
      </p>
      <Button onClick={reset}>Retry</Button>
    </div>
  );
}
