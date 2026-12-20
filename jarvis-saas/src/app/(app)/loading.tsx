import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div className="flex flex-1 flex-col" aria-busy="true" aria-label="Loading">
      <div className="flex h-14 items-center border-b px-4 md:px-6">
        <Skeleton className="h-4 w-40" />
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-6">
        <Skeleton className="size-56 rounded-full" />
        <Skeleton className="h-5 w-48" />
      </div>
    </div>
  );
}
