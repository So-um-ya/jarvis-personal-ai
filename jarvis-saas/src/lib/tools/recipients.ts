/** Who a message an app action sends goes to (email, DM, draft), for the action log and read-backs. */

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Recipients and subject of an action that sends a message (email, DM…), or null. */
export function describeMessage(action: string, args: Record<string, unknown>) {
  if (!/SEND|REPLY|FORWARD|DRAFT/i.test(action)) return null;
  const recipients = new Set<string>();
  const visit = (value: unknown, key = "") => {
    if (typeof value === "string" && /^(to|cc|bcc|recipient|recipients|recipient_email|extra_recipients|email|to_email|address)$/i.test(key)) {
      for (const m of value.match(EMAIL) ?? []) recipients.add(m.toLowerCase());
    } else if (Array.isArray(value)) value.forEach((v) => visit(v, key));
    else if (value && typeof value === "object") Object.entries(value).forEach(([k, v]) => visit(v, k));
  };
  visit(args);
  if (!recipients.size) return null;
  const subject = typeof args.subject === "string" ? args.subject.slice(0, 120) : undefined;
  const list = [...recipients];
  return { recipients: list, subject, summary: `to ${list.join(", ")}${subject ? ` · “${subject}”` : ""}`.slice(0, 200) };
}
