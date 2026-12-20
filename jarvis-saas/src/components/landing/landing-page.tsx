import {
  ArrowRight,
  AudioLines,
  BadgeCheck,
  CalendarClock,
  ChevronDown,
  FileText,
  FolderLock,
  Globe,
  Hand,
  KeyRound,
  LayoutTemplate,
  Lock,
  Menu,
  MessageSquareText,
  MousePointerClick,
  Network,
  PencilRuler,
  Plug,
  ShieldCheck,
  Sparkles,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { LogoMark } from "@/components/shell/logo";
import { TemplateFlow } from "@/components/workflows/template-flow";
import { AGENT_META } from "@/components/workflows/workflow-meta";
import { cn } from "@/lib/utils";
import { BUILT_IN_TEMPLATES } from "@/lib/workflows/templates";
import type { AgentKind } from "@/types/database";
import { HeroCanvas } from "./hero-canvas";
import { Reveal } from "./reveal";

type App = { slug: string; name: string; logo: string | null };

const NAV = [
  { href: "#features", label: "Features" },
  { href: "#agents", label: "Agents" },
  { href: "#workflows", label: "Workflows" },
  { href: "#how", label: "How it works" },
  { href: "#security", label: "Security" },
  { href: "#faq", label: "FAQ" },
];

/** The public product page at "/". */
export function LandingPage({ apps, signedIn }: { apps: App[]; signedIn: boolean }) {
  const primary = signedIn ? { href: "/network", label: "Open Jarvis" } : { href: "/signup", label: "Get started free" };
  return (
    <div className="bg-dots min-h-dvh text-foreground">
      <Header signedIn={signedIn} primary={primary} />
      <main>
        <Hero apps={apps} primary={primary} signedIn={signedIn} />
        <WorksWith apps={apps} />
        <Features apps={apps} />
        <Agents />
        <Workflows />
        <HowItWorks />
        <UseCases />
        <Security />
        <Faq />
        <FinalCta primary={primary} signedIn={signedIn} />
      </main>
      <Footer signedIn={signedIn} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function Header({ signedIn, primary }: { signedIn: boolean; primary: { href: string; label: string } }) {
  return (
    <header className="sticky top-0 z-50 px-3 pt-3 sm:px-6">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 rounded-full border bg-surface-1/85 pr-2 pl-4 shadow-raised backdrop-blur-md sm:pl-5">
        <Link href="/" className="flex items-center gap-2.5 text-[15px] font-medium tracking-tight" aria-label="Jarvis home">
          <LogoMark />
          Jarvis
        </Link>
        <nav aria-label="Sections" className="ml-4 hidden flex-1 items-center gap-1 lg:flex">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className="label-mono rounded-full px-3 py-1.5 text-[11px] text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground">
              {item.label}
            </a>
          ))}
        </nav>
        <span className="flex-1 lg:hidden" />
        {!signedIn && (
          <Link href="/login" className="label-mono hidden rounded-full px-3 py-1.5 text-[11px] text-muted-foreground transition-colors hover:text-foreground sm:block">
            Sign in
          </Link>
        )}
        <Link href={primary.href} className="label-mono flex h-10 items-center gap-1.5 rounded-full bg-primary px-4 text-[11px] text-primary-foreground transition-colors hover:bg-primary/85">
          {primary.label} <ArrowRight className="size-3.5" />
        </Link>
        <details className="group relative lg:hidden">
          <summary className="flex size-10 cursor-pointer list-none items-center justify-center rounded-full text-muted-foreground hover:bg-surface-2 [&::-webkit-details-marker]:hidden" aria-label="Menu">
            <Menu className="size-5" />
          </summary>
          <nav aria-label="Sections" className="absolute top-12 right-0 grid w-56 gap-0.5 rounded-2xl border bg-surface-1 p-2 shadow-float">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="rounded-xl px-3 py-2 text-[14px] hover:bg-surface-2">
                {item.label}
              </a>
            ))}
            {!signedIn && (
              <Link href="/login" className="rounded-xl px-3 py-2 text-[14px] hover:bg-surface-2">
                Sign in
              </Link>
            )}
          </nav>
        </details>
      </div>
    </header>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="label-mono text-[11px] text-signal">{children}</p>;
}

function SectionHeading({ eyebrow, title, intro, center }: { eyebrow: string; title: React.ReactNode; intro?: string; center?: boolean }) {
  return (
    <Reveal className={cn("grid gap-3", center && "justify-items-center text-center")}>
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="max-w-2xl text-3xl leading-[1.1] font-medium tracking-tight text-balance sm:text-4xl">{title}</h2>
      {intro && <p className={cn("max-w-2xl text-[15px] leading-relaxed text-muted-foreground", center && "mx-auto")}>{intro}</p>}
    </Reveal>
  );
}

function Section({ id, children, className }: { id?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-24 px-4 py-20 sm:px-6 sm:py-28", className)}>
      <div className="mx-auto grid max-w-6xl gap-12">{children}</div>
    </section>
  );
}

// ---------------------------------------------------------------------------

function Hero({ apps, primary, signedIn }: { apps: App[]; primary: { href: string; label: string }; signedIn: boolean }) {
  return (
    <section className="px-4 pt-12 pb-16 sm:px-6 sm:pt-20">
      <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
        <Reveal className="grid gap-6">
          <span className="label-mono flex w-fit items-center gap-2 rounded-full border bg-surface-1 px-3 py-1.5 text-[10.5px] text-muted-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-signal" /> Your personal AI assistant
          </span>
          <h1 className="text-[2.6rem] leading-[1.03] font-medium tracking-tight text-balance sm:text-6xl">
            The assistant that talks, thinks and <span className="text-signal">gets work done</span>
          </h1>
          <p className="max-w-xl text-[16px] leading-relaxed text-muted-foreground sm:text-[17px]">
            Talk to Jarvis in real time or type. It browses the web, reads your files, works inside Gmail, Notion and your social accounts, and hands whole jobs to a
            team of AI agents, asking you before anything goes out.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href={primary.href} className="flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground shadow-raised transition-colors hover:bg-primary/85">
              {primary.label} <ArrowRight className="size-4" />
            </Link>
            {!signedIn && (
              <Link href="/login" className="flex h-12 items-center rounded-full border bg-surface-1 px-6 text-[15px] font-medium transition-colors hover:bg-surface-2">
                Sign in
              </Link>
            )}
            <a href="#features" className="flex h-12 items-center gap-1.5 rounded-full px-4 text-[15px] text-muted-foreground transition-colors hover:text-foreground">
              See what it does <ChevronDown className="size-4" />
            </a>
          </div>
          <ul className="flex flex-wrap gap-2" aria-label="Highlights">
            {["Real-time voice", "Web browsing", `${apps.length} apps`, "AI agents", "Workflows", "Your approval first"].map((chip) => (
              <li key={chip} className="label-mono rounded-full bg-surface-2 px-3 py-1.5 text-[10.5px] text-foreground/80">
                {chip}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={0.1}>
          <HeroCanvas apps={apps} />
        </Reveal>
      </div>
    </section>
  );
}

function AppLogo({ app, className }: { app: App; className?: string }) {
  return (
    <span className={cn("flex items-center justify-center overflow-hidden rounded-xl border bg-white p-2", className)}>
      {app.logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={app.logo} alt="" className="size-full object-contain" loading="lazy" />
      ) : (
        <span className="text-[12px] font-semibold text-neutral-700">{app.name.slice(0, 2)}</span>
      )}
    </span>
  );
}

function WorksWith({ apps }: { apps: App[] }) {
  if (!apps.length) return null;
  return (
    <section aria-label="Works with" className="px-4 sm:px-6">
      <Reveal className="mx-auto grid max-w-6xl gap-5 rounded-[1.75rem] border bg-surface-1/80 px-6 py-7 shadow-raised backdrop-blur sm:px-10">
        <p className="label-mono text-center text-[10.5px] text-muted-foreground">Works with the apps you already use</p>
        <ul className="flex flex-wrap justify-center gap-x-6 gap-y-4">
          {apps.map((app) => (
            <li key={app.slug} className="flex items-center gap-2.5">
              <AppLogo app={app} className="size-9 p-1.5" />
              <span className="text-[13.5px] font-medium">{app.name}</span>
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}

// ---------------------------------------------------------------------------

function Card({ icon: Icon, title, children, className, tone = "light" }: { icon: LucideIcon; title: string; children: React.ReactNode; className?: string; tone?: "light" | "dark" }) {
  return (
    <article
      data-theme={tone === "dark" ? "dark" : undefined}
      className={cn("flex h-full flex-col gap-4 overflow-hidden rounded-[1.5rem] border p-6 shadow-raised", tone === "dark" ? "bg-dots" : "bg-surface-1", className)}
    >
      <span className="flex size-10 items-center justify-center rounded-xl border-2 border-border-strong bg-surface-2 text-signal">
        <Icon className="size-5" />
      </span>
      <div className="grid gap-1.5">
        <h3 className="text-[17px] font-medium tracking-tight">{title}</h3>
        <div className="text-[14px] leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </article>
  );
}

function Features({ apps }: { apps: App[] }) {
  return (
    <Section id="features">
      <SectionHeading
        eyebrow="Features"
        title={
          <>
            Everything you’d hand to a great assistant, <span className="text-signal">in one place</span>
          </>
        }
        intro="Talk or type, in the same conversation. Jarvis remembers what you said, uses the web and your apps when it needs them, and shows its work as it goes."
      />
      <div className="grid gap-4 md:grid-cols-6">
        <Reveal className="md:col-span-4">
          <article data-theme="dark" className="bg-dots relative flex h-full flex-col justify-between gap-8 overflow-hidden rounded-[1.5rem] border p-6 shadow-raised sm:p-8">
            <div className="grid max-w-md gap-2">
              <span className="flex size-10 items-center justify-center rounded-xl border-2 border-signal/60 bg-surface-1 text-signal">
                <AudioLines className="size-5" />
              </span>
              <h3 className="mt-2 text-[22px] font-medium tracking-tight">Real-time voice conversations</h3>
              <p className="text-[14px] leading-relaxed text-muted-foreground">
                Speak naturally and Jarvis answers instantly. Interrupt it mid-sentence, mute, or switch to typing without losing the thread. A live transcript keeps every
                word, and Jarvis can work with your apps while you talk.
              </p>
            </div>
            <div className="flex h-16 items-end gap-1" aria-hidden>
              {Array.from({ length: 48 }, (_, i) => (
                <span
                  key={i}
                  className="w-full rounded-full bg-signal/70"
                  style={{ height: `${18 + Math.abs(Math.sin(i * 0.55) * 70) + (i % 5) * 4}%`, opacity: 0.35 + Math.abs(Math.cos(i * 0.3)) * 0.65 }}
                />
              ))}
            </div>
          </article>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.05}>
          <Card icon={MessageSquareText} title="Answers you can scan">
            Replies arrive as clean, structured cards: emails with From, To and Date; events with times; files, posts and search results, each with a link.
          </Card>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.05}>
          <Card icon={Globe} title="Browses the web for you">
            Jarvis searches, opens and reads pages, then cites its sources. Watch the live browser inside the chat while it works.
          </Card>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.1}>
          <Card icon={Plug} title="Works inside your apps">
            Read and act in {apps.length ? apps.slice(0, 4).map((a) => a.name).join(", ") : "Gmail, Google Drive, Notion"} and more. You sign in on each platform; Jarvis
            never sees your passwords.
          </Card>
        </Reveal>
        <Reveal className="md:col-span-2" delay={0.15}>
          <Card icon={FileText} title="Reads any file you give it">
            PDFs, Word, Excel, PowerPoint, images, audio and code. Jarvis reads, searches and summarises them, and you preview everything without leaving the app.
          </Card>
        </Reveal>
        <Reveal className="md:col-span-3" delay={0.05}>
          <Card icon={Network} title="See Jarvis think, live">
            The neural network view shows Jarvis at the centre with its agents and connected apps. Connections light up the moment they’re used, so you always know what’s
            happening.
          </Card>
        </Reveal>
        <Reveal className="md:col-span-3" delay={0.1}>
          <Card icon={Sparkles} title="An overview that greets you">
            Every sign-in opens a full-screen view of Jarvis, which agents are working, what needs your approval and every app you’ve connected. One click and you’re in.
          </Card>
        </Reveal>
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------

const AGENT_COPY: Record<AgentKind, string> = {
  research: "Searches the web and your files for facts, news, trends and competitors, and brings back a sourced brief.",
  image: "Creates images from a description, or restyles your own photos for each platform’s size.",
  copywriter: "Writes posts, captions, hashtags, emails and articles, tuned to each platform’s style and limits.",
  publisher: "Posts, sends and saves through your connected apps, only after you approve, and checks it really went live.",
  assistant: "Reads your email, calendar and documents, analyses data and prepares summaries.",
};

function Agents() {
  const order: AgentKind[] = ["research", "image", "copywriter", "assistant", "publisher"];
  return (
    <Section id="agents">
      <SectionHeading
        eyebrow="Agents"
        title={
          <>
            A team of specialists, <span className="text-signal">led by Jarvis</span>
          </>
        }
        intro="Give Jarvis a job and it plans the steps, then assigns each one to the right agent. Every agent sees what the ones before it produced."
      />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {order.map((kind, i) => {
          const Icon = AGENT_META[kind].icon;
          return (
            <Reveal key={kind} delay={i * 0.05}>
              <article className="relative flex h-full flex-col gap-4 rounded-[1.5rem] border bg-surface-1 p-5 shadow-raised">
                <span
                  className={cn(
                    "flex size-12 items-center justify-center rounded-2xl border-2 bg-surface-2",
                    kind === "publisher" ? "border-signal/60 text-signal" : "border-border-strong",
                  )}
                >
                  <Icon className="size-5" />
                </span>
                <div className="grid gap-1.5">
                  <h3 className="text-[15.5px] font-medium">{AGENT_META[kind].label}</h3>
                  <p className="text-[13px] leading-relaxed text-muted-foreground">{AGENT_COPY[kind]}</p>
                </div>
                <span className="label-mono mt-auto text-[9.5px] text-subtle-foreground">Agent 0{i + 1}</span>
              </article>
            </Reveal>
          );
        })}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------

function Workflows() {
  const showcase = BUILT_IN_TEMPLATES.find((t) => t.id === "launch-announcement") ?? BUILT_IN_TEMPLATES[0];
  const modes = [
    { title: "Ask before publishing", text: "Agents work freely; nothing is posted or sent without your yes." },
    { title: "Ask at every step", text: "Review each result, edit it or ask for another version." },
    { title: "Fully automatic", text: "Runs start to finish, and reports back when it’s done." },
  ];
  const tools: { icon: LucideIcon; title: string; text: string }[] = [
    { icon: LayoutTemplate, title: `${BUILT_IN_TEMPLATES.length} ready-made templates`, text: "Instagram posts, LinkedIn news, newsletters, inbox replies, briefings and more. Fill in a few details and go." },
    { icon: MousePointerClick, title: "Drag-and-drop builder", text: "Drop agents and apps onto a canvas, pick an action for each, reorder by dragging and save it as your own template." },
    { icon: AudioLines, title: "Build it by voice", text: "Workflow Jarvis lives on every workflow page: “Open the newsletter template”, “add Gmail after the post”, “run it”." },
  ];
  return (
    <Section id="workflows">
      <div className="grid items-center gap-12 lg:grid-cols-[1fr_1.1fr]">
        <div className="grid gap-8">
          <SectionHeading
            eyebrow="Workflows"
            title={
              <>
                Describe the job once. <span className="text-signal">Agents do the rest.</span>
              </>
            }
            intro="“Create a launch banner, write posts for LinkedIn and X, and publish them tomorrow at 9.” Jarvis turns that into a plan you can read, edit and approve, then runs it in the background."
          />
          <Reveal className="grid gap-2.5">
            {modes.map((mode, i) => (
              <div key={mode.title} className={cn("rounded-2xl border px-4 py-3", i === 0 ? "border-signal/50 bg-signal-dim" : "bg-surface-1")}>
                <p className="text-[14px] font-medium">{mode.title}</p>
                <p className="text-[13px] text-muted-foreground">{mode.text}</p>
              </div>
            ))}
          </Reveal>
        </div>
        <Reveal delay={0.1}>
          <div data-theme="dark" className="bg-dots grid gap-6 rounded-[1.75rem] border p-6 shadow-float sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="label-mono text-[10px] text-signal">Workflow</p>
                <p className="mt-1 text-[16px] font-medium">{showcase.name}</p>
              </div>
              <span className="label-mono flex items-center gap-1.5 rounded-full border border-warning/40 px-2.5 py-1 text-[9.5px] text-warning">
                <span className="size-1.5 animate-pulse rounded-full bg-warning" /> Needs approval
              </span>
            </div>
            <div className="scrollbar-thin overflow-x-auto rounded-2xl border bg-surface-1/40 px-4 py-6">
              <TemplateFlow steps={showcase.steps} size="md" labels />
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <MiniFact icon={CalendarClock} text="Schedule any step for a set time" />
              <MiniFact icon={PencilRuler} text="Edit steps while it runs" />
              <MiniFact icon={Hand} text="Approve, regenerate or skip each result" />
              <MiniFact icon={BadgeCheck} text="Verifies every post actually went live" />
            </div>
          </div>
        </Reveal>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {tools.map((tool, i) => (
          <Reveal key={tool.title} delay={i * 0.05}>
            <Card icon={tool.icon} title={tool.title}>
              {tool.text}
            </Card>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

function MiniFact({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <p className="flex items-center gap-2 rounded-xl border bg-surface-1/60 px-3 py-2 text-[12.5px] text-muted-foreground">
      <Icon className="size-4 shrink-0 text-success" /> {text}
    </p>
  );
}

// ---------------------------------------------------------------------------

function HowItWorks() {
  const steps = [
    { title: "Connect your apps", text: "Sign in to Gmail, Notion, Instagram and the rest in a click. Turn on web browsing if you want it." },
    { title: "Ask by voice or text", text: "Say what you need in plain words, or attach files. Jarvis answers directly or plans a workflow." },
    { title: "Agents do the work", text: "Research, images, writing and analysis run in the background while you get on with your day." },
    { title: "You approve, it delivers", text: "Review the result, change anything, then Jarvis posts, sends or saves it, and confirms it’s done." },
  ];
  return (
    <Section id="how">
      <SectionHeading eyebrow="How it works" title={<>From a sentence to done, in four steps</>} center />
      <ol className="relative grid gap-4 md:grid-cols-4">
        <span aria-hidden className="absolute top-7 right-[12%] left-[12%] hidden h-[2px] bg-[repeating-linear-gradient(90deg,var(--success)_0_6px,transparent_6px_12px)] md:block" />
        {steps.map((step, i) => (
          <Reveal key={step.title} delay={i * 0.06}>
            <li className="relative grid justify-items-center gap-3 text-center">
              <span className="relative z-10 flex size-14 items-center justify-center rounded-2xl border-2 border-success/70 bg-surface-1 font-mono text-[15px] shadow-raised">
                0{i + 1}
              </span>
              <h3 className="text-[16px] font-medium">{step.title}</h3>
              <p className="max-w-[16rem] text-[13.5px] leading-relaxed text-muted-foreground">{step.text}</p>
            </li>
          </Reveal>
        ))}
      </ol>
    </Section>
  );
}

function UseCases() {
  const cases = [
    { who: "Creators", title: "Post more, edit less", text: "Turn a photo into a polished Instagram post with caption and hashtags, or one idea into posts for every platform.", templates: ["instagram-photo-post", "repurpose-everywhere"] },
    { who: "Professionals", title: "Stay visible on LinkedIn", text: "Jarvis reads this week’s news in your field and drafts a thoughtful post for you to approve.", templates: ["linkedin-news-post", "launch-announcement"] },
    { who: "Busy inboxes", title: "Start every day ahead", text: "A morning briefing from your calendar and email, and ready-to-send reply drafts waiting in Gmail.", templates: ["daily-briefing", "inbox-reply-drafts"] },
    { who: "Researchers", title: "Know more, faster", text: "Competitor snapshots, news digests and video summaries, saved to your files and sent to your inbox.", templates: ["competitor-snapshot", "news-digest-email"] },
  ];
  const name = (id: string) => BUILT_IN_TEMPLATES.find((t) => t.id === id)?.name ?? id;
  return (
    <Section id="use-cases">
      <SectionHeading eyebrow="Use cases" title={<>Built for the work you repeat every week</>} intro="Start from a template, or ask in your own words." />
      <div className="grid gap-4 sm:grid-cols-2">
        {cases.map((c, i) => (
          <Reveal key={c.who} delay={i * 0.05}>
            <article className="flex h-full flex-col gap-4 rounded-[1.5rem] border bg-surface-1 p-6 shadow-raised">
              <p className="label-mono text-[10.5px] text-signal">{c.who}</p>
              <div className="grid gap-1.5">
                <h3 className="text-[19px] font-medium tracking-tight">{c.title}</h3>
                <p className="text-[14px] leading-relaxed text-muted-foreground">{c.text}</p>
              </div>
              <ul className="mt-auto flex flex-wrap gap-2">
                {c.templates.map((id) => (
                  <li key={id} className="flex items-center gap-1.5 rounded-full border bg-surface-2/60 px-3 py-1 text-[12px]">
                    <Workflow className="size-3.5 text-signal" /> {name(id)}
                  </li>
                ))}
              </ul>
            </article>
          </Reveal>
        ))}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------------------

function Security() {
  const items: { icon: LucideIcon; title: string; text: string }[] = [
    { icon: Hand, title: "Nothing goes out without you", text: "Posting, sending, editing and deleting wait for your explicit yes, unless you choose a fully automatic workflow." },
    { icon: BadgeCheck, title: "Honest results", text: "Jarvis checks every publish against what actually ran, and never reports a post that didn’t go live." },
    { icon: KeyRound, title: "No passwords shared", text: "You connect each app on the platform itself. Jarvis gets scoped access you can disconnect any time." },
    { icon: FolderLock, title: "Private files", text: "Uploads live in private storage. Links are short-lived and only created when you ask Jarvis to share a file." },
    { icon: Lock, title: "Your data stays yours", text: "Every conversation, file and workflow is isolated to your account at the database level." },
    { icon: ShieldCheck, title: "You set the limits", text: "Turn web browsing, connected apps or confirmations on and off whenever you like." },
  ];
  return (
    <Section id="security">
      <div data-theme="dark" className="bg-dots grid gap-12 rounded-[2rem] border px-6 py-14 shadow-float sm:px-12 sm:py-16">
        <SectionHeading
          eyebrow="Security & control"
          title={
            <>
              Powerful, and <span className="text-signal">always on your side</span>
            </>
          }
          intro="Jarvis can act for you, so control is built in from the start."
        />
        <div className="grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item, i) => (
            <Reveal key={item.title} delay={i * 0.04} className="grid gap-2.5">
              <span className="flex size-10 items-center justify-center rounded-xl border-2 border-success/60 bg-surface-1 text-success">
                <item.icon className="size-5" />
              </span>
              <h3 className="text-[16px] font-medium">{item.title}</h3>
              <p className="text-[13.5px] leading-relaxed text-muted-foreground">{item.text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </Section>
  );
}

function Faq() {
  const faqs = [
    { q: "What can Jarvis actually do?", a: "Hold real-time voice or text conversations, search and read the web, read your files, work inside your connected apps (email, calendar, documents, social accounts) and run multi-step workflows with its team of agents." },
    { q: "Do I have to connect my apps?", a: "No. Jarvis works on its own for conversation, research and files. Connect apps when you want it to read your email, post for you or save to your tools. You can disconnect any of them at any time." },
    { q: "Will it post or send anything without asking?", a: "Not unless you tell it to. By default, anything that posts, sends, edits or deletes waits for your approval. Fully automatic workflows are an option you choose per workflow." },
    { q: "Can I use voice and text in the same conversation?", a: "Yes. Switch between talking and typing whenever you like; the conversation and its history carry over." },
    { q: "Which files can Jarvis read?", a: "PDF, Word, Excel, PowerPoint, text and code files, images and audio recordings. You can preview every file inside the app." },
    { q: "Do I need to know how to build workflows?", a: "No. Describe the job in a sentence, start from a template, or drag apps onto the builder. You can even build one by voice with Workflow Jarvis." },
    { q: "Can I change a workflow after it starts?", a: "Yes. Steps that haven’t run yet can be edited, moved, added or removed while it runs, and you can regenerate or skip any result." },
  ];
  return (
    <Section id="faq">
      <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
        <SectionHeading eyebrow="FAQ" title={<>Questions, answered</>} intro="Anything else? Ask Jarvis. It’s good at this." />
        <Reveal className="grid gap-2.5">
          {faqs.map((item) => (
            <details key={item.q} className="group rounded-2xl border bg-surface-1 px-5 py-4 shadow-raised open:shadow-float">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
                {item.q}
                <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <p className="mt-3 text-[14px] leading-relaxed text-muted-foreground">{item.a}</p>
            </details>
          ))}
        </Reveal>
      </div>
    </Section>
  );
}

function FinalCta({ primary, signedIn }: { primary: { href: string; label: string }; signedIn: boolean }) {
  return (
    <section className="px-4 pb-20 sm:px-6 sm:pb-28">
      <Reveal className="mx-auto max-w-6xl">
        <div className="relative grid justify-items-center gap-6 overflow-hidden rounded-[2rem] border bg-surface-1 px-6 py-16 text-center shadow-float sm:py-20">
          <span aria-hidden className="pointer-events-none absolute -top-24 left-1/2 size-80 -translate-x-1/2 rounded-full bg-signal/25 blur-3xl" />
          <span className="relative flex size-16 items-center justify-center rounded-full border bg-surface-2">
            <LogoMark className="size-9" />
          </span>
          <h2 className="relative max-w-2xl text-3xl leading-[1.1] font-medium tracking-tight text-balance sm:text-5xl">
            Meet the assistant that <span className="text-signal">actually does things</span>
          </h2>
          <p className="relative max-w-xl text-[15px] text-muted-foreground">Start talking in under a minute. Connect your apps when you’re ready.</p>
          <div className="relative flex flex-wrap justify-center gap-3">
            <Link href={primary.href} className="flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-[15px] font-medium text-primary-foreground shadow-raised transition-colors hover:bg-primary/85">
              {primary.label} <ArrowRight className="size-4" />
            </Link>
            {!signedIn && (
              <Link href="/login" className="flex h-12 items-center rounded-full border bg-surface-1 px-6 text-[15px] font-medium transition-colors hover:bg-surface-2">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </Reveal>
    </section>
  );
}

function Footer({ signedIn }: { signedIn: boolean }) {
  return (
    <footer className="border-t bg-surface-1/70 px-4 py-12 backdrop-blur sm:px-6">
      <div className="mx-auto grid max-w-6xl gap-10 sm:grid-cols-[1.4fr_1fr_1fr]">
        <div className="grid content-start gap-3">
          <Link href="/" className="flex items-center gap-2.5 text-[15px] font-medium">
            <LogoMark /> Jarvis
          </Link>
          <p className="max-w-xs text-[13.5px] leading-relaxed text-muted-foreground">Your personal AI assistant. Talk, type, and let a team of agents get the work done.</p>
        </div>
        <nav aria-label="Product" className="grid content-start gap-2">
          <p className="label-mono mb-1 text-[10px] text-subtle-foreground">Product</p>
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className="w-fit text-[13.5px] text-muted-foreground hover:text-foreground">
              {item.label}
            </a>
          ))}
        </nav>
        <nav aria-label="Account" className="grid content-start gap-2">
          <p className="label-mono mb-1 text-[10px] text-subtle-foreground">{signedIn ? "Jarvis" : "Get started"}</p>
          {signedIn ? (
            <>
              <Link href="/network" className="w-fit text-[13.5px] text-muted-foreground hover:text-foreground">Open Jarvis</Link>
              <Link href="/dashboard" className="w-fit text-[13.5px] text-muted-foreground hover:text-foreground">Dashboard</Link>
              <Link href="/workflows" className="w-fit text-[13.5px] text-muted-foreground hover:text-foreground">Workflows</Link>
            </>
          ) : (
            <>
              <Link href="/signup" className="w-fit text-[13.5px] text-muted-foreground hover:text-foreground">Create an account</Link>
              <Link href="/login" className="w-fit text-[13.5px] text-muted-foreground hover:text-foreground">Sign in</Link>
            </>
          )}
        </nav>
      </div>
      <p className="label-mono mx-auto mt-10 max-w-6xl text-[10px] text-subtle-foreground">© {new Date().getFullYear()} Jarvis</p>
    </footer>
  );
}
