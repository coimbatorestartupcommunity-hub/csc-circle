"use client";

import * as React from "react";
import { CheckCircle2, Loader2, PlayCircle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/client/request";

interface SelfTestResult {
  ok: boolean;
  keyMode: "live" | "test" | "unknown";
  keyConfigured: boolean;
  webhookSecretConfigured: boolean;
  orderCreated: boolean;
  orderReadBack: boolean;
  orderId?: string;
  error?: string;
}

function Row({ pass, label }: { pass: boolean; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      {pass ? <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden /> : <XCircle className="size-3.5 text-rose-600" aria-hidden />}
      <span>{label}</span>
    </li>
  );
}

/** Runs the server-side checkout self-test. It never charges anyone: it only creates and reads back an unpaid order. */
export function CheckoutSelfTestButton() {
  const [running, setRunning] = React.useState(false);
  const [result, setResult] = React.useState<SelfTestResult | null>(null);
  const [failure, setFailure] = React.useState<string | null>(null);

  async function run() {
    setRunning(true);
    setFailure(null);
    try {
      const res = await apiFetch("/api/admin/payments/selftest", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "The self-test could not run.");
      setResult(data as SelfTestResult);
    } catch (err) {
      setResult(null);
      setFailure(err instanceof Error ? err.message : "The self-test could not run.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="mt-3">
      <Button type="button" size="sm" variant="outline" onClick={run} disabled={running} className="h-8 gap-1.5 text-[11px]">
        {running ? <Loader2 className="size-3.5 animate-spin" /> : <PlayCircle className="size-3.5" />}
        Run checkout self-test
      </Button>
      <p className="mt-1 text-[10px] text-slate-400">Creates an unpaid ₹1 order to prove the keys work. No money moves.</p>
      {failure ? <p className="mt-2 text-[11px] text-rose-700" role="alert">{failure}</p> : null}
      {result ? (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-700" role="status">
          <ul className="space-y-1">
            <Row pass={result.keyConfigured} label={`Payment keys present (${result.keyMode} mode)`} />
            <Row pass={result.orderCreated} label="Order created with the provider" />
            <Row pass={result.orderReadBack} label="Order read back, amount and currency match" />
            <Row pass={result.webhookSecretConfigured} label="Webhook signing secret present" />
          </ul>
          <p className={`mt-1.5 font-semibold ${result.ok ? "text-emerald-700" : "text-rose-700"}`}>
            {result.ok ? "Checkout is working." : result.error ?? "Checkout needs attention."}
          </p>
        </div>
      ) : null}
    </div>
  );
}
