"use client";

import * as React from "react";
import { AlreadySent } from "@/components/common/already-sent";
import { rememberSent, sentOn, useSentState } from "@/lib/ui/sent-forms";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Info, Loader2, Send } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { ALREADY_REQUESTED } from "@/lib/ui/already-sent";
import { notifySubmissionSuccess } from "@/lib/ui/submission-feedback";
import { consultationSchema, type ConsultationInput } from "@/lib/validations/forms";

/** Request for a one-to-one consultation, on the contact page and in the member area. */
export function ConsultationForm({ person }: { person?: { fullName?: string; email?: string; whatsapp?: string; startup?: string } }) {
  const [reference, setReference] = React.useState<string | null>(null);
  const { entry: earlier, state: answer } = useSentState("consultation");
  const [another, setAnother] = React.useState(false);
  const [already, setAlready] = React.useState<string | null>(null);
  const { register, handleSubmit, control, formState: { errors, isSubmitting } } = useForm<ConsultationInput, unknown, ReturnType<typeof consultationSchema.parse>>({
    resolver: zodResolver(consultationSchema),
    defaultValues: {
      fullName: person?.fullName ?? "",
      startup: person?.startup ?? "",
      whatsapp: person?.whatsapp ?? "",
      email: person?.email ?? "",
      challenge: "",
      consent: false as unknown as true,
    },
  });

  const submit = handleSubmit(
    async (values) => {
      try {
        const saved = await requestJson<{ reference: string }>("/api/consultations", jsonInit("POST", values), "Your request could not be saved. Please try again.");
        rememberSent("consultation", { id: saved.reference.replace(/^CON-/, "") });
        setAnother(false);
        setReference(saved.reference);
        notifySubmissionSuccess({
          title: "Consultation request submitted",
          message: "Your request has been received. The CSC team will contact you to schedule a consultation.",
          reference: saved.reference,
        });
      } catch (error) {
        const message = errorText(error, "Your request could not be saved. Please try again.");
        if (message === ALREADY_REQUESTED) setAlready(message);
        else toast.error(message);
      }
    },
    () => toast.error("Please check the marked fields."),
  );

  if (already) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-green-50 p-6 text-center ring-1 ring-green-200" role="status">
        <CheckCircle2 className="size-7 text-green-700" aria-hidden />
        <p className="font-semibold text-green-900">We already have your request</p>
        <p className="max-w-md text-sm text-green-800">{already}</p>
      </div>
    );
  }

  if (earlier && answer === "waiting" && !another && !reference) {
    return (
      <AlreadySent title="We have your consultation request" onOther={() => setAnother(true)} otherLabel="Somebody else wants to send a request on this device">
        <p>You sent a consultation request on {sentOn(earlier)}. The CSC team has it and will contact you. You do not need to send it again.</p>
      </AlreadySent>
    );
  }

  if (reference) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl bg-green-50 p-6 text-center ring-1 ring-green-200" role="status">
        <CheckCircle2 className="size-7 text-green-700" aria-hidden />
        <p className="font-semibold text-green-900">We have received your request</p>
        <p className="text-sm break-all text-green-800">Reference: <span className="font-mono">{reference}</span></p>
        <p className="max-w-md text-sm text-green-800">The CSC team will contact you by email or WhatsApp to schedule your consultation.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div className="flex items-start gap-3 rounded-2xl bg-brand-blue/70 p-4 text-sm text-brand-ink ring-1 ring-brand-border">
        <Info className="mt-0.5 size-4 shrink-0 text-brand-accent" aria-hidden />
        <p>Your request goes to the CSC team for review. A meeting is fixed only when we have confirmed the date and time with you. Your details are used only for this request.</p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="c-name">Full name</FieldLabel>
          <Input id="c-name" autoComplete="name" {...register("fullName")} aria-invalid={!!errors.fullName} />
          {errors.fullName ? <FieldError>{errors.fullName.message}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="c-startup">Startup name or idea</FieldLabel>
          <Input id="c-startup" autoComplete="organization" {...register("startup")} aria-invalid={!!errors.startup} />
          {errors.startup ? <FieldError>{errors.startup.message}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="c-whatsapp">WhatsApp number</FieldLabel>
          <Input id="c-whatsapp" type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" {...register("whatsapp")} aria-invalid={!!errors.whatsapp} />
          {errors.whatsapp ? <FieldError>{errors.whatsapp.message}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="c-email">Email address</FieldLabel>
          <Input id="c-email" type="email" autoComplete="email" {...register("email")} aria-invalid={!!errors.email} />
          {errors.email ? <FieldError>{errors.email.message}</FieldError> : null}
        </Field>
      </div>

      <Field>
        <FieldLabel htmlFor="c-challenge">Your startup challenge or request</FieldLabel>
        <Textarea
          id="c-challenge"
          rows={5}
          {...register("challenge")}
          placeholder="For example finding your first customers, a review of your pitch, or technical guidance"
          aria-invalid={!!errors.challenge}
        />
        {errors.challenge ? <FieldError>{errors.challenge.message}</FieldError> : <FieldDescription>The more you tell us, the more useful the conversation.</FieldDescription>}
      </Field>

      <Controller
        control={control}
        name="consent"
        render={({ field }) => (
          <label className="flex items-start gap-3 text-sm text-brand-secondary">
            <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} aria-invalid={!!errors.consent} />
            <span>I agree to be contacted about my request, and CSC Circle may process my details for this purpose.</span>
          </label>
        )}
      />
      {errors.consent ? <FieldError>{errors.consent.message}</FieldError> : null}

      <Button type="submit" size="lg" disabled={isSubmitting} className="h-11 w-full gap-2">
        {isSubmitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Submit request
      </Button>
    </form>
  );
}
