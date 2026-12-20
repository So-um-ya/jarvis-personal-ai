import type { ReactNode } from "react";
import { MobileNavButton } from "./app-shell";

export function PageHeader({
  title,
  children,
}: {
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background/80 px-4 backdrop-blur-md md:px-6">
      <MobileNavButton />
      <div className="min-w-0 flex-1 truncate text-sm font-medium">{title}</div>
      {children}
    </header>
  );
}
