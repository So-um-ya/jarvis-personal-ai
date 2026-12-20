/** Runs once when the server starts: begins processing background workflows. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // The Composio SDK warns once per file-capable tool (e.g. GMAIL_SEND_EMAIL)
  // that auto-upload is off. Jarvis stages files itself, so that's expected.
  // Set COMPOSIO_LOG_LEVEL=info (or debug) to see the SDK's own logs.
  process.env.COMPOSIO_LOG_LEVEL ??= "error";
  try {
    const { startWorker } = await import("@/lib/workflows/worker");
    startWorker();
  } catch (error) {
    // Missing configuration shouldn't stop the app; workflows stay off.
    console.error("[workflows] worker not started:", (error as Error).message);
  }
}
