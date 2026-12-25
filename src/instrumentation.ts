/** Runs once before the server accepts requests. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { refuseLiveKey } = await import("./instrumentation-node");
    refuseLiveKey();
  }
}
