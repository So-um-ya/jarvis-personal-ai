import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="font-mono text-[11px] tracking-[0.12em] text-subtle-foreground uppercase">404</p>
      <h1 className="text-xl font-medium tracking-tight">Not found</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        This page or conversation doesn’t exist, or it belongs to another account.
      </p>
      <Button asChild>
        <Link href="/chat">Back to Jarvis</Link>
      </Button>
    </div>
  );
}
