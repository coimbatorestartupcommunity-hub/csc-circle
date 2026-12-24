"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, KeyRound, Loader2, Mail, Pencil, Phone, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CircularSocialIcon } from "@/components/common/brand-icons";
import { AnimatedOtpInput } from "@/components/common/verification-success-animation";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { EmailCodeForm } from "@/components/auth/email-code-form";
import { apiFetch, errorText } from "@/lib/client/request";
import { displayPhone, indianMobileDigits } from "@/lib/phone/key";

type Editing = "phone" | "email" | "password" | null;

/** Links from other pages and older emails that lead straight to the password form. */
const PASSWORD_HASHES = ["#change-password", "#security", "#account-security"];

/**
 * The mobile number, email address and password a member signs in with. What is shown as saved always comes from the
 * server; something that is only being typed is never shown as the member's number or address.
 */
export function SignInDetailsCard({ phone, phoneConfirmed, email }: { phone: string | null; phoneConfirmed: boolean; email: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = React.useState<Editing>(null);

  React.useEffect(() => {
    if (!email) return;
    const openFromLink = () => {
      if (PASSWORD_HASHES.includes(window.location.hash)) setEditing("password");
    };
    const timer = setTimeout(openFromLink, 0);
    window.addEventListener("hashchange", openFromLink);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("hashchange", openFromLink);
    };
  }, [email]);

  function closePassword() {
    setEditing(null);
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }

  return (
    <section aria-labelledby="sign-in-details-title" className="flex min-w-0 flex-col gap-5 rounded-2xl bg-brand-white p-5 shadow-xs ring-1 ring-brand-border sm:p-6">
      <div className="flex items-start gap-3 border-b border-brand-border/60 pb-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
          <ShieldCheck className="size-5" />
        </span>
        <div className="min-w-0">
          <h2 id="sign-in-details-title" className="text-base font-bold text-brand-ink sm:text-lg">Sign-In Details</h2>
          <p className="text-xs leading-relaxed text-brand-secondary sm:text-sm">Sign in with your mobile number or your email address. Both open this same account.</p>
        </div>
      </div>

      <div className="grid items-stretch gap-4 md:grid-cols-2">
        <Tile
          icon={<CircularSocialIcon network="whatsapp" size={20} />}
          title="Mobile Number"
          badge={!phone ? <Badge tone="amber">Not added</Badge> : phoneConfirmed ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not verified</Badge>}
        >
          {editing === "phone" ? (
            <PhoneForm
              initialDigits={phoneConfirmed ? "" : indianMobileDigits(phone)}
              onCancel={() => setEditing(null)}
              onSaved={() => {
                setEditing(null);
                toast.success("Your mobile number is verified and saved.");
                router.refresh();
              }}
            />
          ) : (
            <Saved
              value={phone ? displayPhone(phone) : "No mobile number yet"}
              note="Used for WhatsApp sign-in codes, event passes and event updates."
              actions={<TileButton icon={<Pencil className="size-3.5" />} onClick={() => setEditing("phone")}>{!phone ? "Add Mobile Number" : phoneConfirmed ? "Change Mobile Number" : "Verify or Change Number"}</TileButton>}
            />
          )}
        </Tile>

        <Tile
          icon={<Mail className="size-5 text-brand-accent" />}
          title="Email ID and Password"
          badge={email ? <Badge tone="green">Verified</Badge> : <Badge tone="amber">Not added</Badge>}
        >
          {editing === "email" ? (
            <EmailCodeForm
              idPrefix="settings"
              onCancel={() => setEditing(null)}
              onDone={(result) => {
                toast.success(result.joined ? "Your mobile number is now part of your existing account." : "Your email address is changed.");
                // A full page load, because the browser received a new session.
                window.location.assign(result.signedIn ? "/profile/settings" : "/login");
              }}
            />
          ) : (
            <Saved
              value={email ?? "No email address yet"}
              note="Used for email and Google sign-in, receipts and official messages."
              actions={
                <>
                  <TileButton icon={<Pencil className="size-3.5" />} onClick={() => setEditing("email")}>{email ? "Change Email ID" : "Add Email ID"}</TileButton>
                  {email ? <TileButton icon={<KeyRound className="size-3.5" />} onClick={() => setEditing("password")}>Change Password</TileButton> : null}
                </>
              }
            />
          )}
        </Tile>
      </div>

      {email && editing === "password" ? (
        <div id="change-password" ref={(node) => node?.scrollIntoView({ block: "nearest", behavior: "smooth" })} className="scroll-mt-6 rounded-2xl border border-brand-border bg-brand-cloud/30 p-4 sm:p-5">
          <h3 className="mb-1 text-sm font-bold text-brand-ink">Change Password</h3>
          <p className="mb-4 text-xs leading-relaxed text-brand-secondary">If you signed up with Google, you can set a password here and use both.</p>
          <ChangePasswordForm email={email} onCancel={closePassword} />
        </div>
      ) : null}
    </section>
  );
}

function Tile({ icon, title, badge, children }: { icon: React.ReactNode; title: string; badge: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex h-full min-w-0 flex-col gap-4 rounded-2xl border border-brand-border bg-brand-cloud/30 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-brand-ink">{icon}<span className="truncate">{title}</span></h3>
        {badge}
      </div>
      {children}
    </div>
  );
}

function Badge({ tone, children }: { tone: "green" | "amber"; children: React.ReactNode }) {
  const color = tone === "green" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${color}`}>
      {tone === "green" ? <CheckCircle2 className="size-3" /> : null}
      {children}
    </span>
  );
}

function Saved({ value, note, actions }: { value: string; note: string; actions: React.ReactNode }) {
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="break-all text-base font-bold text-brand-ink">{value}</p>
        <p className="text-xs leading-relaxed text-brand-muted">{note}</p>
      </div>
      <div className="flex flex-wrap gap-2 border-t border-brand-border/60 pt-3">{actions}</div>
    </>
  );
}

function TileButton({ icon, onClick, children }: { icon: React.ReactNode; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button type="button" variant="outline" onClick={onClick} className="h-9 gap-1.5 bg-white text-xs font-semibold">
      {icon}
      {children}
    </Button>
  );
}

function PhoneForm({ initialDigits, onSaved, onCancel }: { initialDigits: string; onSaved: () => void; onCancel: () => void }) {
  const [digits, setDigits] = React.useState(initialDigits);
  const [code, setCode] = React.useState("");
  const [sent, setSent] = React.useState(false);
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
  }

  async function sendCode() {
    setError(null);
    setBusy("sending");
    try {
      await post("/api/member/phone/send-otp", { phone: digits });
      setSent(true);
      setCode("");
      setCountdown(30);
      toast.success("The code is on its way to your WhatsApp.");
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
      await post("/api/member/phone/verify-otp", { phone: digits, code });
      onSaved();
    } catch (cause) {
      setError(errorText(cause, "Your number could not be saved. Please try again."));
      setBusy(null);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void (sent ? confirm() : sendCode());
      }}
      className="flex flex-col gap-3"
    >
      {sent ? (
        <div className="flex flex-col gap-2">
          <Label className="text-xs font-semibold text-brand-ink">6-digit code from WhatsApp</Label>
          <AnimatedOtpInput length={6} value={code} onChange={setCode} disabled={busy !== null} autoFocus />
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-brand-muted">
            <span>Sent to {displayPhone(digits)}</span>
            {countdown > 0 ? (
              <span>Send again in {countdown}s</span>
            ) : (
              <button type="button" onClick={() => void sendCode()} disabled={busy !== null} className="font-semibold text-brand-accent hover:underline">Send again</button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <Label htmlFor="settings-phone" className="text-xs font-semibold text-brand-ink">Mobile number with WhatsApp</Label>
          <div className="relative">
            <span className="absolute top-1/2 left-3 -translate-y-1/2 text-sm font-semibold text-brand-muted">+91</span>
            <Input
              id="settings-phone"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              value={digits}
              onChange={(event) => setDigits(indianMobileDigits(event.target.value) || event.target.value.replace(/\D/g, "").slice(0, 10))}
              disabled={busy !== null}
              placeholder="98765 43210"
              className="h-10 bg-white pl-12 text-base sm:text-sm"
            />
          </div>
        </div>
      )}

      {error ? <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs text-red-700">{error}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy !== null || (sent ? code.length !== 6 : digits.length !== 10)} className="h-9 gap-1.5 text-xs font-semibold">
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : sent ? <CheckCircle2 className="size-3.5" /> : <Phone className="size-3.5" />}
          {sent ? "Confirm and Save" : "Send Code on WhatsApp"}
        </Button>
        {sent ? (
          <Button
            type="button"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => {
              setSent(false);
              setCode("");
              setError(null);
            }}
            className="h-9 text-xs"
          >
            Use a different number
          </Button>
        ) : null}
        <Button type="button" variant="ghost" disabled={busy !== null} onClick={onCancel} className="h-9 text-xs">Cancel</Button>
      </div>
    </form>
  );
}
