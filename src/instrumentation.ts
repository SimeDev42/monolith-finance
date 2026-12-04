export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureAutoSyncSchedulerStarted } = await import("@/lib/enable-banking/auto-sync");
    ensureAutoSyncSchedulerStarted();
  }
}
