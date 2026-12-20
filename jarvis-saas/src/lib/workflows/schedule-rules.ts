import { z } from "zod";

/**
 * When a scheduled workflow runs. Times are wall-clock times in the user's
 * time zone ("every day at 09:00 in Europe/London"), so they stay right
 * across daylight-saving changes. Shared by the server (to schedule runs)
 * and the browser (to preview them).
 */

export type ScheduleRule =
  | { kind: "once"; at: string }
  | { kind: "daily"; time: string }
  | { kind: "weekdays"; time: string }
  | { kind: "weekly"; time: string; days: number[] }
  | { kind: "monthly"; time: string; day: number }
  | { kind: "hourly"; every: number; time?: string };

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      weekday: "short",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** A valid IANA time zone, or UTC. */
export function safeZone(timeZone: string | null | undefined) {
  try {
    if (timeZone) {
      formatter(timeZone);
      return timeZone;
    }
  } catch {
    // Unknown zone.
  }
  return "UTC";
}

/** The wall-clock date and time in a zone at an instant. */
function localParts(instant: Date, timeZone: string): LocalParts {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(instant).map((p) => [p.type, p.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday as (typeof WEEKDAYS)[number]),
  };
}

/** The instant a wall-clock time happens in a zone (the later one if ambiguous, shifted forward if skipped). */
function zonedTime(year: number, month: number, day: number, hour: number, minute: number, timeZone: string) {
  const target = Date.UTC(year, month - 1, day, hour, minute);
  let guess = target;
  // Two passes settle the zone's offset, including across DST changes.
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(guess), timeZone);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    const diff = target - asUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

const parseTime = (time: string | undefined) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time ?? "");
  const hour = m ? Math.min(23, Number(m[1])) : 9;
  const minute = m ? Math.min(59, Number(m[2])) : 0;
  return { hour, minute };
};

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * The first run strictly after `after`, or null when there's none (a
 * one-off time that has passed).
 */
export function nextRun(rule: ScheduleRule, timeZone: string, after: Date = new Date()): Date | null {
  const zone = safeZone(timeZone);
  if (rule.kind === "once") {
    const at = new Date(rule.at);
    return Number.isFinite(at.getTime()) && at > after ? at : null;
  }
  if (rule.kind === "hourly") {
    const every = Math.max(1, Math.min(24, Math.round(rule.every)));
    // Anchored to the start time of day (default midnight), so "every 4 hours" means 00, 04, 08…
    const { hour, minute } = parseTime(rule.time ?? "00:00");
    const start = localParts(after, zone);
    for (let d = -1; d < 3; d++) {
      const date = new Date(Date.UTC(start.year, start.month - 1, start.day + d));
      for (let h = hour % every; h < 24; h += every) {
        const at = zonedTime(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), h, minute, zone);
        if (at > after) return at;
      }
    }
    return null;
  }

  const { hour, minute } = parseTime(rule.time);
  const start = localParts(after, zone);
  for (let d = 0; d < 400; d++) {
    const date = new Date(Date.UTC(start.year, start.month - 1, start.day + d));
    const y = date.getUTCFullYear();
    const mo = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    const weekday = date.getUTCDay();
    const matches =
      rule.kind === "daily" ||
      (rule.kind === "weekdays" && weekday >= 1 && weekday <= 5) ||
      (rule.kind === "weekly" && rule.days.includes(weekday)) ||
      // Day 31 in a 30-day month runs on the last day.
      (rule.kind === "monthly" && day === Math.min(rule.day, daysInMonth(y, mo)));
    if (!matches) continue;
    const at = zonedTime(y, mo, day, hour, minute, zone);
    if (at > after) return at;
  }
  return null;
}

/** The next few runs, for previews. */
export function upcomingRuns(rule: ScheduleRule, timeZone: string, count = 3, after = new Date()) {
  const runs: Date[] = [];
  let cursor = after;
  for (let i = 0; i < count; i++) {
    const next = nextRun(rule, timeZone, cursor);
    if (!next) break;
    runs.push(next);
    cursor = next;
  }
  return runs;
}

const clock = (time: string | undefined) => {
  const { hour, minute } = parseTime(time);
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
};

/** "Every day at 09:00", "Weekdays at 08:30", "Mon, Wed and Fri at 18:00"… */
export function describeRule(rule: ScheduleRule, timeZone?: string) {
  const zone = timeZone ? ` (${timeZone.replace(/_/g, " ")})` : "";
  switch (rule.kind) {
    case "once": {
      const at = new Date(rule.at);
      if (!Number.isFinite(at.getTime())) return "Once";
      const text = new Intl.DateTimeFormat("en-GB", { timeZone: safeZone(timeZone), dateStyle: "medium", timeStyle: "short" }).format(at);
      return `Once, ${text}${zone}`;
    }
    case "daily":
      return `Every day at ${clock(rule.time)}${zone}`;
    case "weekdays":
      return `Weekdays at ${clock(rule.time)}${zone}`;
    case "weekly": {
      const days = [...rule.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAYS[d]);
      const list = days.length > 1 ? `${days.slice(0, -1).join(", ")} and ${days.at(-1)}` : (days[0] ?? "");
      return `Every ${list} at ${clock(rule.time)}${zone}`;
    }
    case "monthly":
      return `Monthly on day ${rule.day} at ${clock(rule.time)}${zone}`;
    case "hourly":
      return rule.every === 1 ? "Every hour" : `Every ${rule.every} hours`;
  }
}

const time = z.string().regex(/^\d{1,2}:\d{2}$/, "Use a time like 09:00.");

/** Validates a rule from the browser or from Jarvis. */
export const scheduleRuleSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("once"), at: z.string().min(10).max(40) }),
  z.object({ kind: z.literal("daily"), time }),
  z.object({ kind: z.literal("weekdays"), time }),
  z.object({ kind: z.literal("weekly"), time, days: z.array(z.number().int().min(0).max(6)).min(1, "Pick at least one day.").max(7) }),
  z.object({ kind: z.literal("monthly"), time, day: z.number().int().min(1).max(31) }),
  z.object({ kind: z.literal("hourly"), every: z.number().int().min(1).max(24), time: time.optional() }),
]);

/** How Jarvis describes a time: "daily at 09:00", "weekly on mon, thu"… */
export interface WhenInput {
  kind: "once" | "daily" | "weekdays" | "weekly" | "monthly" | "hourly";
  time?: string;
  days?: (number | string)[];
  day?: number;
  every?: number;
  at?: string;
}

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Turns Jarvis's description of a time into a rule. Throws a readable error when something's missing. */
export function ruleFromWhen(when: WhenInput): ScheduleRule {
  const time = when.time ?? "09:00";
  switch (when.kind) {
    case "once":
      if (!when.at || !Number.isFinite(Date.parse(when.at))) throw new Error("For a one-off run, give the date and time.");
      return { kind: "once", at: new Date(when.at).toISOString() };
    case "weekly": {
      const days = (when.days ?? [])
        .map((d) => (typeof d === "number" ? d : DAY_KEYS.indexOf(String(d).trim().toLowerCase().slice(0, 3))))
        .filter((d) => d >= 0 && d <= 6);
      if (!days.length) throw new Error("Which days of the week?");
      return { kind: "weekly", time, days: [...new Set(days)] };
    }
    case "monthly":
      return { kind: "monthly", time, day: when.day ?? 1 };
    case "hourly":
      return { kind: "hourly", every: when.every ?? 1 };
    default:
      return { kind: when.kind, time };
  }
}

/** The JSON schema Jarvis's tools use for a time. */
export const WHEN_PARAMETER = {
  type: "object",
  description:
    "When it runs. kind: once (with at, ISO 8601 including the user's UTC offset), daily or weekdays (with time HH:MM, 24-hour, the user's local time; 'every morning' means daily 09:00 unless they said a time), weekly (time + days, e.g. [\"mon\",\"thu\"]), monthly (time + day 1-31), hourly (every N hours).",
  properties: {
    kind: { type: "string", enum: ["once", "daily", "weekdays", "weekly", "monthly", "hourly"] },
    time: { type: "string" },
    days: { type: "array", items: { type: "string" } },
    day: { type: "integer" },
    every: { type: "integer" },
    at: { type: "string" },
  },
  required: ["kind"],
  additionalProperties: false,
} as const;
