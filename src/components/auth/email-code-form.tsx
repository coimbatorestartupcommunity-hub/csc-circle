"use client";

import * as React from "react";
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AnimatedOtpInput } from "@/components/common/verification-success-animation";
import { apiFetch, errorText } from "@/lib/client/request";

export type EmailCodeResult = { email: string; joined: boolean; signedIn: boolean };

/** Adds or changes the account's email address in two steps: the address, then the code that was sent to it. */
export function EmailCodeForm({
  idPrefix,
  onDone,
  onCancel,
}: {
  idPrefix: string;
  onDone: (result: EmailCodeResult) => void;
  onCancel?: () => void;
}) {
  const [email, setEmail] = React.useState("");
  const [code, setCode] = React.useState("");
  const [sentTo, setSentTo] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<"sending" | "saving" | null>(null);
  const [countdown, setCountdown] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  async function post(url: string, body: object) {
    const response = await apiFetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok || data?.error) throw new Error(data?.error || "This could not be completed. Please try again.");
    return data;
  }

  async function sendCode() {
    setError(null);
    setBusy("sending");
    try {
      const data = await post("/api/auth/phone/link-email/send-code", { email: sentTo ?? email.trim() });
      setSentTo(data.email);
      setCode("");
      setCountdown(30);
      toast.success("The code is on its way to your email. Please check the spam folder too.");
    } catch (cause) {
      setError(errorText(cause, "The code could not be sent. Please try again."));
    } finally {
      setBusy(null);
    }
  }

  async function confirm() {
    setError(null);
    setBusy("saving");
    try {
      const data = await post("/api/auth/phone/link-email", { email: sentTo, code });
      onDone({ email: data.email, joined: Boolean(data.joined), signedIn: Boolean(data.signedIn) });
    } catch (cause) {
      setError(errorText(cause, "Your email address could not be saved. Please try again."));
    } finally {
      setBusy(null);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void (sentTo ? confirm() : sendCode());
      }}
      className="flex flex-col gap-3"
    >
      {sentTo ? (
        <div className="flex flex-col gap-2">
          <Label className="text-xs font-semibold text-brand-ink">6-digit code from your email</Label>
          <AnimatedOtpInput length={6} value={code} onChange={setCode} disabled={busy !== null} autoFocus />
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-brand-muted">
            <span className="min-w-0 break-all">Sent to {sentTo}</span>
            {countdown > 0 ? (
              <span>Send again in {countdown}s</span>
            ) : (
              <button type="button" onClick={() => void sendCode()} disabled={busy !== null} className="font-semibold text-brand-accent hover:underline">
                Send again
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${idPrefix}-email`} className="text-xs font-semibold text-brand-ink">Email address</Label>
          <Input
            id={`${idPrefix}-email`}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy !== null}
            placeholder="name@example.com"
            className="h-10 bg-white text-base sm:text-sm"
          />
        </div>
      )}

      {error ? <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy !== null || (sentTo ? code.length !== 6 : !email.includes("@"))} className="h-9 gap-1.5 text-xs font-semibold">
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : sentTo ? <CheckCircle2 className="size-3.5" /> : <ArrowRight className="size-3.5" />}
          {sentTo ? "Confirm and Save" : "Send Code"}
        </Button>
        {sentTo ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => {
              setSentTo(null);
              setCode("");
              setError(null);
            }}
            className="h-9 text-xs"
          >
            Use a different address
          </Button>
        ) : null}
        {onCancel ? <Button type="button" variant="ghost" disabled={busy !== null} onClick={onCancel} className="h-9 text-xs">Cancel</Button> : null}
      </div>
    </form>
  );
}
