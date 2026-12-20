# Jarvis Personal AI — SaaS & Starter Workspace

A full-stack **Jarvis AI Personal Assistant** platform featuring real-time voice (WebRTC speech-to-speech), text chat, cloud browser automation, file intelligence, multi-step background AI workflows, and 150+ connected app integrations.

This repository contains both the **production SaaS application** (`jarvis-saas/`) and the **starter scaffold** (`Jarvis-Starter-File-main/`) so you can either run the complete Jarvis SaaS platform directly or follow along from the starter template.

---

## Repository Structure

```text
jarvis-personal-ai/
├── jarvis-saas/                 # Full Jarvis AI Personal Assistant SaaS (Next.js 16 + React 19)
│   ├── src/
│   │   ├── app/
│   │   │   ├── (app)/           # Authenticated workspace: dashboard, chat, apps, connections, files, network, settings, workflows
│   │   │   ├── (auth)/          # Login & signup flows
│   │   │   ├── auth/callback/   # Supabase OAuth/session callback
│   │   │   └── api/             # REST endpoints (realtime, conversations, workflows, schedules, files, browser, integrations, etc.)
│   │   ├── components/          # Landing page, chat/voice UI, workflow builders, file & app components
│   │   ├── hooks/               # Client hooks
│   │   ├── lib/                 # Core engines: openai, realtime, workflows, integrations (Composio), files, audio, memory, supabase
│   │   └── types/               # TypeScript API & database types
│   ├── supabase/
│   │   └── schema.sql           # Complete PostgreSQL schema, RLS policies, Storage bucket & Realtime setup
│   ├── .env.example             # Environment variable template
│   ├── Dockerfile               # Production Node 22 Alpine standalone container
│   └── docker-compose.yml       # Docker Compose service definition
│
└── Jarvis-Starter-File-main/    # Starter scaffold / template (Next.js 14 + React 18)
    ├── src/
    │   ├── app/                 # Starter routes: (auth), (dashboard), (portal), sites/[slug], widget-demo, widget-test
    │   ├── ai/                  # Starter AI tool definitions
    │   ├── hooks/               # useRealtimeVoice hook scaffold
    │   ├── providers/           # BusinessProvider context
    │   ├── services/            # Widget service helpers
    │   └── store/               # Zustand stores (business, voice)
    └── supabase/
        └── schema.sql           # Empty placeholder schema for starter setup
```

### How `jarvis-saas` and `Jarvis-Starter-File-main` Work Together

- **`Jarvis-Starter-File-main/`** is the initial Next.js 14 starter scaffold (`package.json` configured with Tailwind CSS, Zustand, React Query, Stripe, Resend, Recharts, and Supabase SSR) that provides the baseline directory layout, auth/dashboard/portal route groups, and client state/voice hook placeholders.
- **`jarvis-saas/`** is the complete, production-ready Jarvis Personal AI SaaS built on Next.js 16 and React 19. It implements the full backend and frontend: OpenAI Realtime WebRTC voice calls, multimodal text chat, Composio app integrations, Browserbase cloud browsing, file parsing (`unpdf`, `mammoth`, `exceljs`, `sharp`), scheduled multi-step AI workflows, and a full Supabase RLS schema.

---

## Core Features (`jarvis-saas`)

- **Real-Time Voice & Text Chat**:
  - Speech-to-speech voice sessions over WebRTC via OpenAI Realtime (`gpt-realtime`, `gpt-realtime-mini`) with configurable voice (`marin`, `alloy`, `ash`, `ballad`, `coral`, `echo`, `sage`, `shimmer`, `verse`, `cedar`) and VAD turn detection (`semantic_vad` / `server_vad`).
  - Text & multimodal conversations (`gpt-5.4-mini`) with audio file transcription (`gpt-4o-mini-transcribe`).
- **150+ App Integrations (Composio)**:
  - Built-in support for Gmail, Google Calendar, Google Drive, Google Docs, Google Sheets, Notion, YouTube, Instagram, LinkedIn, X (Twitter), Facebook, Reddit, and more.
- **Cloud Browser & Web Automation (Browserbase + Playwright)**:
  - Spin up isolated cloud browser sessions for live web search and page interaction with configurable session and idle timeouts.
- **Multi-Step Background Workflows & Schedules**:
  - Background worker processes multi-step agent workflows (`WORKFLOW_CONCURRENCY`), scheduled runs, and image generation (`gpt-image-2`).
- **Document & File Intelligence**:
  - Upload and parse PDFs, Word documents (`.docx`), Excel spreadsheets (`.xlsx`), ZIP archives, and images, stored in a private Supabase Storage bucket.
- **Security & Multi-Tenant Isolation**:
  - Supabase Auth + PostgreSQL Row Level Security (RLS) across all user tables (`profiles`, `conversations`, `messages`, `assistant_settings`, `files`, `tool_events`, `workflows`, `workflow_steps`, `workflow_templates`, `workflow_schedules`).

---

## Prerequisites

- **Node.js** `20+` (Node `22` recommended; used in the Dockerfile)
- **npm** (bundled with Node.js)
- **Supabase** project ([supabase.com](https://supabase.com))
- **OpenAI API Key** ([platform.openai.com](https://platform.openai.com)) with access to Realtime, Chat, Transcription, and Image models
- *(Optional)* **Composio API Key** ([platform.composio.dev](https://platform.composio.dev)) for connected app integrations
- *(Optional)* **Browserbase API Key & Project ID** ([browserbase.com](https://www.browserbase.com)) for cloud browser automation
- *(Optional)* **Docker & Docker Compose** for containerized deployment

---

## How to Run `jarvis-saas` (Full Application)

### 1. Set Up Supabase Database & Storage

1. Create a new project in [Supabase](https://supabase.com).
2. Open **Database → SQL Editor → New query**.
3. Copy the entire contents of [`jarvis-saas/supabase/schema.sql`](./jarvis-saas/supabase/schema.sql) and click **Run**.
   - This script is idempotent and creates all tables, triggers, RLS policies, private Storage bucket configuration, and Realtime publications.
4. In **Authentication → URL Configuration**, add your redirect URL:
   - Local development: `http://localhost:3000/auth/callback`

### 2. Configure Environment Variables

Copy the template into `.env.local` inside `jarvis-saas/`:

```bash
cd jarvis-saas
cp .env.example .env.local
```

Fill in the required variables in `jarvis-saas/.env.local`:

```env
# Application
NODE_ENV=development
NEXT_PUBLIC_APP_URL=http://localhost:3000
AUTH_REDIRECT_URL=http://localhost:3000/auth/callback

# OpenAI (server-only)
OPENAI_API_KEY=sk-...

# Supabase
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# Optional: Browserbase (live cloud browser & web search)
BROWSERBASE_API_KEY=
BROWSERBASE_PROJECT_ID=

# Optional: Composio (connected apps like Gmail, Notion, LinkedIn, etc.)
COMPOSIO_API_KEY=
```

> **Security Note:** Never commit `.env.local` or expose `OPENAI_API_KEY` or `SUPABASE_SERVICE_ROLE_KEY` to the browser.

### 3. Install Dependencies & Run Locally

```bash
cd jarvis-saas
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

#### Useful Scripts (`jarvis-saas`)

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle (`standalone` output) |
| `npm run start` | Start production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript compiler check (`tsc --noEmit`) |

---

## Running with Docker (`jarvis-saas`)

`jarvis-saas` includes a multi-stage `Dockerfile` and `docker-compose.yml` configured to read `jarvis-saas/.env.local` at runtime:

```bash
cd jarvis-saas
docker compose up --build -d
```

The app will be available on `http://localhost:3000` (or `PORT` if overridden in your environment).

---

## How to Run `Jarvis-Starter-File-main` (Starter Scaffold)

If you want to run or inspect the starter template separately:

```bash
cd Jarvis-Starter-File-main
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. (If running alongside `jarvis-saas`, pass a different port such as `npx next dev -p 3001`.)
