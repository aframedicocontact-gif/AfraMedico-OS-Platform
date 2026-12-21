import { useState } from "react";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { callSupabaseFunction } from "../../lib/supabaseClient";

type PartnerUnsubscribeProps = { token: string };

type Stage = "ready" | "working" | "done" | "invalid" | "error" | "test";

// Public page behind the unsubscribe link in partner outreach emails (CASL).
// One button press opts the address out; a button (not an automatic call on
// page load) keeps email link scanners from unsubscribing people by accident.
export function PartnerUnsubscribe({ token }: PartnerUnsubscribeProps) {
  const [stage, setStage] = useState<Stage>(token === "test" ? "test" : token ? "ready" : "invalid");

  async function unsubscribe() {
    setStage("working");
    const result = await callSupabaseFunction<{ unsubscribed?: boolean }>("partner-unsubscribe", { t: token });
    if (result.data?.unsubscribed) setStage("done");
    else setStage(result.status === 400 ? "invalid" : "error");
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">AfraMedico</p>
          <h1 className="mt-2 text-3xl font-semibold text-emerald-950">Unsubscribe</h1>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Partner Network emails</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {stage === "ready" || stage === "working" ? (
              <>
                <p>Press the button below and AfraMedico will not send you partner network emails again.</p>
                <Button disabled={stage === "working"} type="button" onClick={() => void unsubscribe()}>
                  {stage === "working" ? "Unsubscribing…" : "Unsubscribe"}
                </Button>
              </>
            ) : null}
            {stage === "done" ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                You have been unsubscribed. We will not contact you again about the partner network.
              </div>
            ) : null}
            {stage === "test" ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-800">
                This link comes from a staff test email, so nothing was changed.
              </div>
            ) : null}
            {stage === "invalid" ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-800">
                This unsubscribe link is not valid. Reply "unsubscribe" to our email, or write to partners@aframedico.com, and we will remove you.
              </div>
            ) : null}
            {stage === "error" ? (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-red-700">
                Something went wrong. Please try again, or reply "unsubscribe" to our email.
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">AfraMedico, 3760 14th Avenue, Unit 600, Markham, ON L3R 3T7, Canada</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
