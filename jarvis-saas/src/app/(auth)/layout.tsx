import { Orb } from "@/components/jarvis/orb";
import { Logo } from "@/components/shell/logo";

/** Thin connector lines from the page edges to the form, as on a workflow canvas. */
function Connectors() {
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 hidden size-full lg:block" preserveAspectRatio="none" viewBox="0 0 1440 900">
      <path d="M0 250 H150 C200 250 210 280 210 330 V470 C210 520 240 540 290 540 H430" fill="none" stroke="var(--border-strong)" strokeWidth="1.5" />
      <circle cx="430" cy="540" r="5" fill="var(--signal)" />
      <path d="M1440 640 H1300 C1250 640 1240 610 1240 560 V450 C1240 400 1210 380 1160 380 H1010" fill="none" stroke="var(--border-strong)" strokeWidth="1.5" />
      <circle cx="1010" cy="380" r="5" fill="var(--signal)" />
    </svg>
  );
}

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="bg-dots relative flex min-h-dvh flex-col">
      <Connectors />
      <header className="relative z-10 px-4 pt-4 sm:px-6">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between rounded-full bg-surface-2/90 px-5 backdrop-blur">
          <Logo />
          <span className="label-mono hidden text-[11.5px] text-muted-foreground sm:block">Personal AI assistant</span>
        </div>
      </header>

      <main className="relative z-10 mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_minmax(0,28rem)] lg:gap-16">
        <section className="hidden lg:block">
          <h1 className="text-5xl leading-[1.05] font-medium tracking-tight text-balance xl:text-6xl">
            Your AI assistant, <span className="text-signal">always on call</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-muted-foreground">
            Talk naturally in real time, browse the web, work with your files and apps, and hand off whole workflows.
          </p>
          <div className="mt-8 flex flex-wrap gap-2">
            {["Voice", "Web", "Files", "Apps", "Workflows"].map((chip) => (
              <span key={chip} className="label-mono rounded-full bg-surface-2 px-3 py-1.5 text-[11px] text-foreground/80">
                {chip}
              </span>
            ))}
          </div>
          <div data-theme="dark" className="bg-dots mt-10 flex h-56 w-full max-w-md items-center justify-center overflow-hidden rounded-2xl border shadow-float">
            <div className="w-56">
              <Orb status="idle" />
            </div>
          </div>
        </section>

        <section className="rounded-[1.75rem] bg-surface-2 p-2 shadow-raised">
          <div className="rounded-[1.4rem] bg-surface-1 px-6 py-8 sm:px-8">{children}</div>
        </section>
      </main>
    </div>
  );
}
