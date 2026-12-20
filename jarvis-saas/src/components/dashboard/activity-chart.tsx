import type { UsageStats } from "@/lib/db/stats";

const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: "narrow", timeZone: "UTC" });
const fullLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

/** Stacked daily message counts: voice (signal) over text (neutral). */
export function ActivityChart({ daily }: { daily: UsageStats["daily"] }) {
  const max = Math.max(1, ...daily.map((d) => d.voice + d.text));
  const total = daily.reduce((sum, d) => sum + d.voice + d.text, 0);

  return (
    <figure className="grid gap-4">
      <div
        className="flex h-40 items-end gap-1.5 sm:gap-2"
        role="img"
        aria-label={`${total} messages over the last ${daily.length} days`}
      >
        {daily.map((d) => {
          const sum = d.voice + d.text;
          return (
            <div key={d.date} className="group relative flex h-full flex-1 flex-col justify-end">
              <div
                className="flex w-full flex-col justify-end overflow-hidden rounded-[3px]"
                style={{ height: `${(sum / max) * 100}%`, minHeight: sum ? 3 : 0 }}
              >
                <div className="bg-signal" style={{ flexGrow: d.voice }} />
                <div className="bg-chart-3" style={{ flexGrow: d.text }} />
              </div>
              {sum === 0 && <div className="h-px w-full bg-border-strong" />}
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 rounded-md border bg-popover px-2 py-1 text-[11px] whitespace-nowrap shadow-raised group-hover:block">
                <span className="text-muted-foreground">{fullLabel.format(new Date(d.date))}</span>
                <span className="ml-2">{d.voice} voice · {d.text} text</span>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5 sm:gap-2" aria-hidden>
        {daily.map((d) => (
          <span key={d.date} className="flex-1 text-center font-mono text-[10px] text-subtle-foreground">
            {dayLabel.format(new Date(d.date))}
          </span>
        ))}
      </div>
      <figcaption className="flex items-center gap-4 text-[12px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-signal" /> Voice
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px] bg-chart-3" /> Text
        </span>
      </figcaption>
    </figure>
  );
}
