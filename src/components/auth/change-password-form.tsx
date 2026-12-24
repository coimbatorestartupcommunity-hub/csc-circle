"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { CheckCircle2, Loader2 } from "lucide-react";
import { changePasswordSchema, type ChangePasswordValues } from "@/lib/validations/auth";
import { authRequest } from "@/lib/auth/request";
import { PasswordField } from "@/components/auth/password-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** Sets or changes the password. A code that is sent to the account's own email address allows the change. */
export function ChangePasswordForm({ email, onCancel }: { email: string; onCancel: () => void }) {
  const { register, handleSubmit, control, formState: { errors, isSubmitting } } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
  });
  const password = useWatch({ control, name: "newPassword", defaultValue: "" });
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  async function sendCode() {
    setError(null);
    setSending(true);
    const result = await authRequest("reauthenticate", {});
    setSending(false);
    if (result.error) return setError(result.error);
    setSent(true);
    setCountdown(30);
    toast.success("The security code is on its way to your email. Please check the spam folder too.");
  }

  async function submit(values: ChangePasswordValues) {
    setError(null);
    if (!/^\d{6}$/.test(code)) return setError("Please enter the 6-digit security code from your email.");
    const result = await authRequest("change-password", { ...values, nonce: code });
    if (result.error) return setError(result.error);
    setDone(true);
  }

  if (done) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
        <CheckCircle2 className="size-8 text-emerald-600" />
        <div>
          <h3 className="text-base font-bold text-emerald-950">Your Password Is Saved</h3>
          <p className="mt-1 text-sm text-emerald-900">For your security you were signed out on every device. Please sign in with your new password.</p>
        </div>
        {/* A full page load, because this session has ended. */}
        <Button type="button" onClick={() => window.location.assign("/login")}>Sign In</Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(submit)} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="security-code" className="text-xs font-semibold text-brand-ink">Security code</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="security-code"
            placeholder="6-digit code"
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            className="h-10 flex-1 bg-white font-mono text-base tracking-wider sm:text-sm"
          />
          <Button type="button" variant="outline" onClick={() => void sendCode()} disabled={sending || countdown > 0} className="h-10 shrink-0 bg-white text-xs font-semibold sm:min-w-44">
            {sending ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {sending ? "Sending…" : countdown > 0 ? `Send again in ${countdown}s` : sent ? "Send Again" : "Send Security Code"}
          </Button>
        </div>
        <p className="text-xs text-brand-muted">We send the code to <span className="break-all font-medium text-brand-secondary">{email}</span>.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <PasswordField id="change-password-new" label="New password" autoComplete="new-password" {...register("newPassword")} value={password} showStrength error={errors.newPassword?.message} />
        <PasswordField id="change-password-confirm" label="Confirm password" autoComplete="new-password" {...register("confirmPassword")} error={errors.confirmPassword?.message} />
      </div>

      {error ? <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={isSubmitting || code.length !== 6} className="h-9 gap-1.5 text-xs font-semibold">
          {isSubmitting ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
          {isSubmitting ? "Saving…" : "Save Password"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isSubmitting} className="h-9 text-xs">Cancel</Button>
      </div>
    </form>
  );
}
