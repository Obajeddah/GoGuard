/**
 * Are the public backend credentials present?
 *
 * The marketing pages (landing, pricing) do not need a backend, so a preview or
 * a fresh self-hosted checkout should render them instead of falling into the
 * error boundary just because `.env` is still empty.
 */
export function isBackendConfigured(): boolean {
  const url =
    import.meta.env["VITE_SUPABASE_URL"] ||
    (typeof process !== "undefined" ? process.env["SUPABASE_URL"] : undefined);
  const key =
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
    (typeof process !== "undefined" ? process.env["SUPABASE_PUBLISHABLE_KEY"] : undefined);
  return Boolean(url && key);
}

/** True when an error is the "no credentials" throw from the Supabase client. */
export function isMissingBackendError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /Missing Supabase environment variable/i.test(message);
}
