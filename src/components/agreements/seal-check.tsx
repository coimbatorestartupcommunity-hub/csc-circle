"use client";

import * as React from "react";
import { CheckCircle2, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatIndianDate, formatSignedTime } from "@/lib/agreements/dates";
import type { VerifiedAgreement } from "@/lib/agreements/record";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";

type Result = { kind: "genuine"; agreement: VerifiedAgreement } | { kind: "unknown" } | { kind: "error"; message: string };

export function SealCheck({ initialCode }: { initialCode: string }) {
  const [code, setCode] = React.useState(initialCode);
  const [checking, setChecking] = React.useState(false);
  const [result, setResult] = React.useState<Result | null>(null);

  const check = React.useCallback(async (value: string) => {
    setChecking(true);
    setResult(null);
    try {
      const { agreement } = await requestJson<{ agreement: VerifiedAgreement | null }>("/api/agreements/verify", jsonInit("POST", { code: value }), "The check failed. Please try again.");
      setResult(agreement ? { kind: "genuine", agreement } : { kind: "unknown" });
    } catch (error) {
      setResult({ kind: "error", message: errorText(error, "The check failed. Please try again.") });
    } finally {
      setChecking(false);
    }
  }, []);

  // Opened with the QR code on the PDF: check at once.
  React.useEffect(() => {
    if (!initialCode) return;
    const start = setTimeout(() => void check(initialCode), 0);
    return () => clearTimeout(start);
  }, [initialCode, check]);

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={(event) => { event.preventDefault(); void check(code); }}
        className="flex flex-col gap-3 rounded-2xl border border-brand-border bg-white p-5 sm:p-6"
      >
        <label htmlFor="seal-code" className="text-sm font-semibold text-brand-ink">Seal code (SHA-256)</label>
        <Textarea
          id="seal-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          rows={2}
          maxLength={200}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          placeholder="Paste the 64 characters here"
          className="break-all font-mono text-xs"
        />
        <Button type="submit" disabled={checking || !code.trim()} className="h-11 w-full gap-2 sm:w-fit sm:px-6">
          {checking ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
          {checking ? "Checking" : "Check Agreement"}
        </Button>
      </form>

      <div aria-live="polite">
        {result?.kind === "error" ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">{result.message}</p> : null}
        {result?.kind === "unknown" ? (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
            <ShieldAlert className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden />
            <p><strong className="block">No agreement has this seal.</strong> Compare the code with your PDF character by character. If it is the same, the document was changed or was not signed through CSC Circle.</p>
          </div>
        ) : null}
        {result?.kind === "genuine" ? <Genuine agreement={result.agreement} /> : null}
      </div>
    </div>
  );
}

function Genuine({ agreement }: { agreement: VerifiedAgreement }) {
  const rows: [string, string][] = [
    ["Agreement", agreement.title],
    ["Reference", agreement.reference],
    ["Signed on", formatSignedTime(agreement.signedAt)],
    ["Signed by", [agreement.signatory, agreement.organisation].filter(Boolean).join(", ")],
  ];
  const note = agreement.replacedAt
    ? `This text was replaced by an amended text on ${formatIndianDate(agreement.replacedAt)}. It is kept as a record.`
    : agreement.amendedAt
      ? `This is the amended text of ${formatIndianDate(agreement.amendedAt)}, which applies now. The text that was signed has its own seal.`
      : null;
  return (
    <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-sm text-emerald-950 sm:p-6">
      <p className="flex items-center gap-2.5 text-base font-bold"><CheckCircle2 className="size-5 shrink-0 text-emerald-700" aria-hidden /> Genuine and unchanged</p>
      <dl className="mt-4 grid gap-2.5">
        {rows.filter(([, value]) => value).map(([label, value]) => (
          <div key={label} className="grid gap-0.5 sm:grid-cols-[120px_minmax(0,1fr)] sm:gap-3">
            <dt className="text-emerald-800">{label}</dt>
            <dd className="min-w-0 break-words font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {note ? <p className="mt-4 rounded-xl bg-white/70 p-3.5 leading-relaxed">{note}</p> : null}
    </div>
  );
}
