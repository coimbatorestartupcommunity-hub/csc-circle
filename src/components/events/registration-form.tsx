"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, CheckCircle2, Loader2, Lock, ShieldCheck } from "lucide-react";
import { useForm, useWatch, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { toast } from "sonner";
import type { WaitlistInvite } from "@/components/events/event-registration";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { checkInNotice, isOnlineEvent, isPaidEvent, priceText, registrationCopy } from "@/lib/events/registration-copy";
import { createClient } from "@/lib/supabase/client";
import { registrationFormSchema, registrationReferrals, registrationRoles, type RegistrationInput } from "@/lib/validations/registration";
import type { EventRecord } from "@/types";

const selectClass =
  "h-10 w-full rounded-lg border border-input bg-brand-white px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

const draftKey = (slug: string) => `csc_event_draft_${slug}`;

const checkForm = zodResolver(registrationFormSchema);

/** What was typed before signing in with Google, for this browser tab only. Never the confirmation of the terms: that is given each time. */
function readDraft(slug: string): Partial<RegistrationInput> {
  try {
    const { fullName, email, whatsapp, organization, role, attendeeCount, additionalAttendees, referralSource, notes, consentContact } =
      JSON.parse(sessionStorage.getItem(draftKey(slug)) ?? "{}") as Partial<RegistrationInput>;
    const draft = { fullName, email, whatsapp, organization, role, attendeeCount, additionalAttendees, referralSource, notes, consentContact };
    return Object.fromEntries(Object.entries(draft).filter(([, value]) => value !== undefined && value !== null && value !== ""));
  } catch {
    return {};
  }
}

function writeDraft(slug: string, values: unknown) {
  try {
    if (values) sessionStorage.setItem(draftKey(slug), JSON.stringify(values));
    else sessionStorage.removeItem(draftKey(slug));
  } catch {}
}

interface FreeResult { reference: string; passHref: string; message: string }

export function RegistrationForm({
  event,
  accountEmail,
  seatsLeft,
  waitlistInvite,
}: {
  event: EventRecord;
  /** The email address of the signed-in account. The pass is sent there. Null when nobody is signed in. */
  accountEmail: string | null;
  seatsLeft: number | null;
  waitlistInvite: WaitlistInvite | null;
}) {
  const router = useRouter();
  const paid = isPaidEvent(event);
  const copy = registrationCopy(event);
  const [saving, setSaving] = React.useState(false);
  const [confirmed, setConfirmed] = React.useState<FreeResult | null>(null);
  const seats = waitlistInvite ? 1 : Math.max(1, Math.min(event.maxAttendeesPerRegistration ?? 10, seatsLeft ?? 10, 10));

  const { register, control, handleSubmit, reset, formState: { errors } } = useForm<RegistrationInput, unknown, ReturnType<typeof registrationFormSchema.parse>>({
    // Only the people who are on the booking now. The details of somebody who was taken off again must not block it.
    resolver: (input, context, options) => {
      const others = Math.max(0, (Number(input.attendeeCount) || 1) - 1);
      return checkForm({ ...input, additionalAttendees: others ? input.additionalAttendees?.slice(0, others) : undefined }, context, options);
    },
    defaultValues: { attendeeCount: 1, consentContact: true },
  });
  const values = useWatch({ control });
  const count = Math.min(Number(values.attendeeCount ?? 1) || 1, seats);
  const total = (Math.round((event.pricePerAttendee ?? 0) * 100) * count) / 100;

  // The details typed earlier, then what a waitlist offer or the signed-in account already says.
  const restored = React.useRef(false);
  React.useEffect(() => {
    const draft = readDraft(event.slug);
    const offered = waitlistInvite
      ? { fullName: waitlistInvite.fullName, whatsapp: waitlistInvite.whatsapp, email: waitlistInvite.email, ...(waitlistInvite.organization ? { organization: waitlistInvite.organization } : {}), attendeeCount: 1, additionalAttendees: undefined }
      : {};
    const attendeeCount = Math.min(Number(draft.attendeeCount ?? 1) || 1, seats);
    reset({
      consentContact: true,
      ...draft,
      attendeeCount,
      additionalAttendees: draft.additionalAttendees?.slice(0, attendeeCount - 1),
      ...offered,
      ...(accountEmail ? { email: accountEmail } : {}),
    });
    restored.current = true;

    const params = new URLSearchParams(window.location.search);
    if (accountEmail && params.get("resume_registration") === "1") {
      params.delete("resume_registration");
      window.history.replaceState({}, "", `${window.location.pathname}${params.size ? `?${params}` : ""}`);
      document.getElementById("registration-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
      toast.success("You are signed in. Please check your details and continue.");
    }
  }, [accountEmail, event.slug, reset, seats, waitlistInvite]);

  React.useEffect(() => {
    if (restored.current && (values.fullName || values.whatsapp || values.organization)) writeDraft(event.slug, values);
  }, [event.slug, values]);

  async function signInFirst() {
    const back = `/events/${event.slug}?resume_registration=1`;
    toast.info("Please sign in with Google. Your details are kept.");
    try {
      const { error } = await createClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(back)}` },
      });
      if (!error) return;
    } catch {}
    window.location.assign(`/login?next=${encodeURIComponent(back)}`);
  }

  const submit = handleSubmit(
    async (data) => {
      setSaving(true);
      let leaving = false;
      try {
        if (!accountEmail) {
          leaving = true;
          await signInFirst();
          return;
        }
        const body = { ...data, eventId: event.id, ...(waitlistInvite ? { waitlistInviteToken: waitlistInvite.token } : {}) };
        if (!paid) {
          const result = await requestJson<FreeResult>("/api/events/register-free", jsonInit("POST", body), "Your registration could not be saved. Please try again.");
          writeDraft(event.slug, null);
          setConfirmed(result);
          toast.success(result.message);
          return;
        }
        const { order } = await requestJson<{ order: { orderReference: string } }>("/api/payments/create-order", jsonInit("POST", body), "We could not start the payment. Please try again.");
        leaving = true;
        router.push(`/pay/${encodeURIComponent(order.orderReference)}`);
      } catch (error) {
        toast.error(errorText(error, "This could not be completed. Please try again."));
      } finally {
        // The button stays busy while the browser moves on, so it cannot be tapped twice.
        if (!leaving) setSaving(false);
      }
    },
    () => toast.error("Please check the marked fields."),
  );

  if (confirmed) {
    return (
      <div className="rounded-2xl border border-brand-border bg-brand-purple/60 p-6 text-slate-800 ring-1 ring-brand-accent/20" aria-live="polite">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-brand-accent" aria-hidden />
          <div className="min-w-0 flex-1">
            <h4 className="text-lg font-bold text-slate-900">Registration Confirmed</h4>
            <p className="mt-1 font-mono text-xs font-bold break-all text-brand-ink">Pass reference: {confirmed.reference}</p>
            <p className="mt-2 text-sm leading-relaxed text-slate-700">{confirmed.message}</p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link href={confirmed.passHref} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand-accent px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-accent/90">
                View Your Event Pass <ArrowRight className="size-3.5" />
              </Link>
              {isOnlineEvent(event) ? (
                <Link href="/events/google-meet/check-in" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-accent/40 bg-white px-4 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-purple/60">
                  Online Check-in <ArrowRight className="size-3.5" />
                </Link>
              ) : null}
            </div>
            <p className="mt-3 text-xs text-slate-500">{checkInNotice(event)}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form id="registration-form" onSubmit={submit} noValidate className="flex scroll-mt-24 flex-col gap-4">
      {count > 1 ? <AttendeeHeading number={1} text="You (the person who books)" /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <PersonFields id="reg" register={register} prefix="" errors={errors} lockedEmail={accountEmail} />
        <Field>
          <FieldLabel htmlFor="reg-count">Number of attendees</FieldLabel>
          <select id="reg-count" className={selectClass} {...register("attendeeCount", { valueAsNumber: true })} aria-invalid={!!errors.attendeeCount} disabled={seats === 1}>
            {Array.from({ length: seats }, (_, i) => <option value={i + 1} key={i + 1}>{i + 1}</option>)}
          </select>
          {errors.attendeeCount ? <FieldError>{errors.attendeeCount.message}</FieldError> : null}
        </Field>
      </div>

      {Array.from({ length: count - 1 }, (_, index) => (
        <div key={index} className="flex flex-col gap-3 rounded-2xl border border-brand-border/80 bg-brand-cloud/40 p-4 sm:p-5">
          <AttendeeHeading number={index + 2} text={`Attendee ${index + 2}`} />
          <p className="text-xs text-brand-muted">This person gets their own entry pass by email.</p>
          <div className="grid gap-4 pt-1 sm:grid-cols-2">
            <PersonFields id={`reg-${index + 2}`} register={register} prefix={`additionalAttendees.${index}.`} errors={errors.additionalAttendees?.[index]} />
          </div>
        </div>
      ))}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-cloud p-4 text-lg font-semibold text-brand-ink" aria-live="polite">
        <span>{paid ? `Total payable: ₹${total.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "Admission: Free"}</span>
        <span className="text-xs font-normal text-slate-500">{paid ? `${priceText(event)} × ${count} ${count === 1 ? "attendee" : "attendees"}` : `${count} ${count === 1 ? "attendee" : "attendees"}`}</span>
      </div>

      <Field>
        <FieldLabel htmlFor="reg-referral">How did you hear about us? (optional)</FieldLabel>
        <select id="reg-referral" className={selectClass} {...register("referralSource")}>
          <option value="">Select</option>
          {registrationReferrals.map((referral) => <option key={referral}>{referral}</option>)}
        </select>
      </Field>

      <Field>
        <FieldLabel htmlFor="reg-notes">What are you currently building or looking for? (optional)</FieldLabel>
        <Textarea id="reg-notes" rows={2} maxLength={1000} placeholder="Your product, your startup, or the co-founders and collaborators you are looking for" {...register("notes")} />
        {errors.notes ? <FieldError>{errors.notes.message}</FieldError> : null}
      </Field>

      <label className="flex items-start gap-3 text-sm text-brand-secondary">
        <input type="checkbox" {...register("consentContact")} className="mt-1 size-4 shrink-0 accent-[var(--brand-accent)]" />
        <span>CSC may contact me about this event registration.</span>
      </label>
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-3 text-sm text-brand-secondary">
          <input type="checkbox" {...register("consentTerms")} aria-invalid={!!errors.consentTerms} className="mt-1 size-4 shrink-0 accent-[var(--brand-accent)]" />
          <span>
            I confirm that the details are correct and accept the{" "}
            <Link href="/terms" target="_blank" className="font-medium text-brand-accent underline underline-offset-2">terms</Link>
            {paid ? ". My pass is issued once the payment is verified." : " and the community guidelines."}
          </span>
        </label>
        {errors.consentTerms ? <FieldError>{errors.consentTerms.message}</FieldError> : null}
      </div>

      <div className="rounded-xl border border-brand-border bg-brand-cloud p-4 text-sm leading-relaxed text-brand-secondary">
        <p className="mb-2 flex items-center gap-2 font-semibold text-brand-ink"><ShieldCheck className="size-4 text-brand-accent" aria-hidden /> {copy.title}</p>
        <ul className="space-y-1.5">
          {copy.items.map((item) => (
            <li key={item.label} className="flex gap-2">
              <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand-accent" aria-hidden />
              <span><strong className="font-semibold text-brand-ink">{item.label}:</strong> {item.text}</span>
            </li>
          ))}
        </ul>
      </div>

      <Button
        type="submit"
        disabled={saving}
        className="mt-1 h-auto min-h-12 w-full gap-2 rounded-xl bg-brand-accent py-2 text-sm font-semibold whitespace-normal text-white shadow-sm transition hover:bg-brand-accent/90 focus-visible:ring-2 focus-visible:ring-brand-accent/40 focus-visible:ring-offset-2"
      >
        {saving ? <Loader2 className="size-4 animate-spin" /> : paid ? <Lock className="size-4" /> : <CheckCircle2 className="size-4" />}
        {saving
          ? !accountEmail ? "Opening Google…" : paid ? "Opening the payment…" : "Confirming your registration…"
          : !accountEmail
            ? paid ? "Continue with Google to Pay Securely" : "Register Now · Continue with Google"
            : paid ? `Pay ₹${total.toLocaleString("en-IN")} Securely` : "Register Now · Free Admission"}
        {!saving ? <ArrowRight className="size-4" /> : null}
      </Button>
      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
        <ShieldCheck className="size-3.5 shrink-0 text-brand-accent" aria-hidden />
        {paid ? "Secure checkout · UPI, cards and netbanking" : "Confirmed at once · Your QR pass is emailed to you"}
      </p>
    </form>
  );
}

function AttendeeHeading({ number, text }: { number: number; text: string }) {
  return (
    <div className="flex items-center gap-2 border-b border-brand-border/70 pt-1 pb-2 text-sm font-semibold text-brand-ink">
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-accent text-xs font-bold text-white">{number}</span>
      <span>{text}</span>
    </div>
  );
}

type PersonErrors = Pick<FieldErrors<RegistrationInput>, "fullName" | "email" | "whatsapp" | "organization" | "role">;

/** Name, email, WhatsApp number, company and role, for the person who books and for everybody they bring along. */
function PersonFields({
  id,
  register,
  prefix,
  errors,
  lockedEmail,
}: {
  id: string;
  register: UseFormRegister<RegistrationInput>;
  prefix: "" | `additionalAttendees.${number}.`;
  errors: PersonErrors | undefined;
  lockedEmail?: string | null;
}) {
  const self = prefix === "";
  const name = <K extends "fullName" | "email" | "whatsapp" | "organization" | "role">(key: K) => `${prefix}${key}` as K;
  const message = (key: keyof PersonErrors) => (errors?.[key]?.message ? <FieldError>{errors[key].message}</FieldError> : null);
  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${id}-name`}>Full name</FieldLabel>
        <Input id={`${id}-name`} autoComplete={self ? "name" : "off"} {...register(name("fullName"))} aria-invalid={!!errors?.fullName} />
        {message("fullName")}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-email`}>Email</FieldLabel>
        <Input id={`${id}-email`} type="email" autoComplete={self ? "email" : "off"} readOnly={Boolean(lockedEmail)} {...register(name("email"))} aria-invalid={!!errors?.email} className={lockedEmail ? "bg-brand-cloud" : undefined} />
        {lockedEmail ? <p className="text-xs text-brand-muted">Your account. The entry pass is sent to this address.</p> : null}
        {message("email")}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-whatsapp`}>WhatsApp number</FieldLabel>
        <Input id={`${id}-whatsapp`} type="tel" inputMode="tel" autoComplete={self ? "tel" : "off"} placeholder="+91 98765 43210" {...register(name("whatsapp"))} aria-invalid={!!errors?.whatsapp} />
        {message("whatsapp")}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-org`}>Startup, company or college</FieldLabel>
        <Input id={`${id}-org`} autoComplete={self ? "organization" : "off"} {...register(name("organization"))} aria-invalid={!!errors?.organization} />
        {message("organization")}
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
        <select id={`${id}-role`} className={selectClass} defaultValue="" {...register(name("role"))} aria-invalid={!!errors?.role}>
          <option value="" disabled>Select a role</option>
          {registrationRoles.map((role) => <option key={role} value={role}>{role}</option>)}
        </select>
        {message("role")}
      </Field>
    </>
  );
}
