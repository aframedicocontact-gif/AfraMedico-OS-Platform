// Shown instead of the whole app when a deployed build has no valid Supabase
// configuration. Without it there is no way to check who is signed in, so the
// app must stay closed rather than open the internal workspace to anyone.
export function ConfigurationError({ detail }: { detail: string | null }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-lg border bg-white p-6 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
          AfraMedico OS Platform
        </p>
        <h1 className="mt-2 text-2xl font-semibold text-emerald-950">Temporarily unavailable</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Growth OS is locked because its sign-in service is not configured on this deployment.
          No data can be viewed until this is fixed.
        </p>
        <p className="mt-4 text-xs text-muted-foreground">
          Administrators: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the hosting
          environment and redeploy.{detail ? ` (${detail})` : ""}
        </p>
      </div>
    </div>
  );
}
