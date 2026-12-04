"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { notifySubmissionSuccess } from "@/lib/ui/submission-feedback";
import { Loader2, Eye, CheckCircle2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { EventCard } from "@/components/events/event-card";
import { DeleteContentButton } from "@/components/admin/delete-content-button";
import {
  eventEditorSchema,
  eventEditorDefaults,
  type EventEditorValues,
  type ParsedEventEditorValues,
} from "@/lib/validations/admin";
import type { EventRecord } from "@/types";

const selectClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border">
      <legend className="px-1 text-sm font-semibold text-brand-ink">{title}</legend>
      {children}
    </fieldset>
  );
}

export function EventEditorForm({
  initial,
  mode,
  isDemo,
  eventId,
  canPublishSurfaces,
}: {
  initial?: Partial<EventEditorValues>;
  mode: "create" | "edit";
  isDemo: boolean;
  eventId?: string;
  canPublishSurfaces: boolean;
}) {
  const router = useRouter();
  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<EventEditorValues, unknown, ParsedEventEditorValues>({
    resolver: zodResolver(eventEditorSchema),
    defaultValues: { ...eventEditorDefaults, ...initial },
  });
  const [saving, setSaving] = React.useState(false);
  const [uploadingCover, setUploadingCover] = React.useState(false);
  const [publicationConsent, setPublicationConsent] = React.useState(
    () => initial?.status === "published"
  );
  const [coverPreview, setCoverPreview] = React.useState(() => {
    const value = initial?.coverImage ?? "";
    return value.startsWith("event-covers/") && eventId ? `/api/admin/events/cover?event=${eventId}` : value;
  });
  const coverInput = React.useRef<HTMLInputElement>(null);
  const values = useWatch({ control }) as Partial<EventEditorValues>;

  const isRazorpay = values.paymentGateway === "razorpay";

  React.useEffect(() => {
    if (values.admission === "paid" && !isRazorpay) {
      if (!values.upiPayeeName) {
        setValue("upiPayeeName", "VIKASH S", { shouldDirty: true });
      }
      if (!values.upiVpa) {
        setValue("upiVpa", "9342877474@ptaxis", { shouldDirty: true });
      }
      if (!values.upiQrPath) {
        setValue("upiQrPath", "event-upi-qr/00000000-0000-4000-8000-000000000000.webp", { shouldDirty: true });
      }
      if (values.registrationMode !== "paid_upi") {
        setValue("registrationMode", "paid_upi", { shouldDirty: true });
      }
    }
  }, [values.admission, isRazorpay, values.upiPayeeName, values.upiVpa, values.upiQrPath, values.registrationMode, setValue]);
  const coverImagePreview = values.coverImage?.startsWith("event-covers/")
    ? coverPreview || (eventId ? `/api/admin/events/cover?event=${eventId}` : "")
    : values.coverImage || undefined;

  const previewEvent: EventRecord = {
    id: "preview",
    slug: values.slug || "preview",
    title: values.title || "Event title",
    category: (values.category as EventRecord["category"]) || "meetup",
    description: values.summary || values.description || "Event summary appears here.",
    coverImage: coverImagePreview || undefined,
    startsAt: toIso(values.date, values.startTime),
    endsAt: toIso(values.date, values.endTime),
    location: values.format === "online" ? "Online (Google Meet)" : (values.venueName || "Coimbatore"),
    venue: values.format === "online" ? undefined : (values.venueName || undefined),
    capacity: values.capacity ? Number(values.capacity) || undefined : undefined,
    status: values.status === "published" ? "published" : "draft",
    admission: values.admission || "free",
    registrationState: values.completed ? "completed" : values.status === "published" ? "open" : "coming-soon",
    onlineInfo: values.onlineInfo,
    isFixture: false,
  };

  async function uploadCover(file?: File) {
    if (!file || isDemo) return;
    setUploadingCover(true);
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("alt", getValues("imageAlt")?.trim() || `${getValues("title")?.trim() || "CSC event"} event cover`);
      const response = await fetch("/api/admin/events/cover", { method: "POST", body });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error ?? "Event image could not be uploaded.");
      setValue("coverImage", result.path, { shouldDirty: true, shouldValidate: true });
      setValue("imageAlt", result.alt, { shouldDirty: true });
      setCoverPreview(result.previewUrl);
      toast.success("4:3 event cover uploaded.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Event image could not be uploaded.");
    } finally { setUploadingCover(false); }
  }

  async function onSubmit(v: ParsedEventEditorValues) {
    if (isDemo) { toast.info("DEMO preview. No event was saved or published."); return; }
    if (v.status === "published" && !canPublishSurfaces) { toast.error("You need event publishing and Updates permissions to publish across CSC."); return; }
    if (v.status === "published" && !publicationConsent) { toast.error("Confirm that CSC may publish the event on the Updates surface."); return; }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ event: v, id: eventId }) });
      const data = await res.json();
      if (!res.ok || !data.ok) { toast.error(data.error ?? "Event was not saved."); return; }
      if (v.status === "published") {
        const surfaces = await fetch(`/api/admin/events/${data.id}/publish-surfaces`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ publicationConsent: true }),
        });
        const surfacesResult = await surfaces.json();
        if (!surfaces.ok || !surfacesResult.ok) {
          toast.error(`The event was saved, but its Event Notice and Update were not published: ${surfacesResult.error ?? "Try again from Edit event."}`);
          router.push(`/admin/events/${data.id}`); router.refresh();
          return;
        }
      }
      notifySubmissionSuccess({ title: v.status === "published" ? "Event published across CSC" : "Event draft saved", message: v.status === "published" ? "The event, Featured Event Notice and linked Update are now available from the same event content." : "The event draft was saved." });
      router.push(`/admin/events/${data.id}`); router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the event.");
    } finally {
      setSaving(false);
    }
  }

  const onFormError = (formErrors: Record<string, unknown>) => {
    const errorKeys = Object.keys(formErrors);
    if (errorKeys.length > 0) {
      const firstError = Object.values(formErrors)[0] as { message?: string } | undefined;
      toast.error(`Please review the form: ${errorKeys.join(", ")}. ${firstError?.message || ""}`);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit, onFormError)} className="grid w-full min-w-0 gap-6 lg:grid-cols-[1.6fr_1fr] lg:items-start">
      <div className="flex min-w-0 flex-col gap-5">
        <Section title="A · Basic information">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="e-title">Title</FieldLabel>
              <Input id="e-title" {...register("title")} aria-invalid={!!errors.title} />
              {errors.title ? <FieldError>{errors.title.message}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="e-slug">Slug</FieldLabel>
              <Input id="e-slug" placeholder="founder-meetup" {...register("slug")} aria-invalid={!!errors.slug} />
              {errors.slug ? <FieldError>{errors.slug.message}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="e-cat">Category</FieldLabel>
              <select id="e-cat" className={selectClass} {...register("category")}>
                <option value="meetup">Meetup</option>
                <option value="pitch-session">Pitch Session</option>
                <option value="workshop">Workshop</option>
                <option value="networking">Networking</option>
                <option value="consultation">Consultation</option>
              </select>
            </Field>
            <Field>
              <FieldLabel htmlFor="e-org">Organizer</FieldLabel>
              <Input id="e-org" {...register("organizer")} />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="e-sum">Short summary</FieldLabel>
            <Input id="e-sum" {...register("summary")} />
          </Field>
          <Field>
            <FieldLabel htmlFor="e-desc">Detailed description</FieldLabel>
            <Textarea id="e-desc" rows={4} {...register("description")} aria-invalid={!!errors.description} />
            {errors.description ? <FieldError>{errors.description.message}</FieldError> : null}
          </Field>
        </Section>

        <Section title="B · Media">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="e-cover">Event cover image (Optional)</FieldLabel>
              <Input id="e-cover" placeholder="https://" {...register("coverImage")} aria-invalid={!!errors.coverImage} />
              {errors.coverImage ? <FieldError>{errors.coverImage.message}</FieldError> : null}
              <p className="text-xs text-brand-muted">Or upload a JPEG, PNG or WebP image. It will be safely prepared as a 4:3 banner.</p>
              <input ref={coverInput} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => { void uploadCover(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={uploadingCover || isDemo} onClick={() => coverInput.current?.click()}>{uploadingCover ? <Loader2 className="size-4 animate-spin" /> : null}{uploadingCover ? "Uploading…" : coverPreview || values.coverImage ? "Replace uploaded image" : "Upload 4:3 image"}</Button>
                {(coverPreview || values.coverImage) ? <Button type="button" variant="ghost" disabled={uploadingCover} onClick={() => { setValue("coverImage", "", { shouldDirty: true, shouldValidate: true }); setValue("imageAlt", "", { shouldDirty: true }); setCoverPreview(""); }}>Remove image</Button> : null}
              </div>
              {coverPreview ? <div className="relative mt-2 aspect-4/3 w-full max-w-sm overflow-hidden rounded-xl ring-1 ring-brand-border"><Image src={coverPreview} alt="Event cover preview" fill unoptimized sizes="(max-width: 640px) 100vw, 384px" className="object-cover" /></div> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="e-alt">Image alt text</FieldLabel>
              <Input id="e-alt" {...register("imageAlt")} />
            </Field>
          </div>
        </Section>

        <Section title="C · Scheduling (Asia/Kolkata)">
          <div className="mb-3 flex items-center justify-between rounded-xl border border-brand-border bg-brand-cloud/40 p-3">
            <div>
              <p className="text-xs font-semibold text-brand-ink">Schedule Status: To Be Announced</p>
              <p className="text-[11px] text-brand-muted">Mark event session time as &quot;To be announced&quot; on public cards and registration passes.</p>
            </div>
            <button
              type="button"
              onClick={() => setValue("timeTba", !values.timeTba, { shouldDirty: true })}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                values.timeTba
                  ? "bg-teal-600 text-white shadow-2xs hover:bg-teal-700"
                  : "bg-white border border-brand-border text-brand-ink hover:bg-slate-50"
              }`}
            >
              {values.timeTba ? "✓ To Be Announced Active" : "Set: To Be Announced"}
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="e-date">Date</FieldLabel>
              <Input id="e-date" type="date" {...register("date")} aria-invalid={!!errors.date} />
              {errors.date ? <FieldError>{errors.date.message}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="e-regdl">Registration deadline</FieldLabel>
              <Input id="e-regdl" type="date" {...register("registrationDeadline")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="e-start">Start time</FieldLabel>
              <Input id="e-start" type="time" {...register("startTime")} aria-invalid={!!errors.startTime} />
              {errors.startTime ? <FieldError>{errors.startTime.message}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="e-end">End time</FieldLabel>
              <Input id="e-end" type="time" {...register("endTime")} aria-invalid={!!errors.endTime} />
              {errors.endTime ? <FieldError>{errors.endTime.message}</FieldError> : null}
            </Field>
          </div>
        </Section>

        <Section title="D · Location">
          <Field>
            <FieldLabel htmlFor="e-format">Format</FieldLabel>
            <select
              id="e-format"
              className={selectClass}
              {...register("format", {
                onChange: (e) => {
                  if (e.target.value === "online") {
                    setValue("venueName", "");
                    setValue("venueAddress", "");
                    setValue("mapsUrl", "");
                  }
                },
              })}
            >
              <option value="offline">Offline (In-person venue)</option>
              <option value="online">Online (Google Meet / Virtual)</option>
              <option value="hybrid">Hybrid</option>
            </select>
          </Field>
          {values.format === "online" ? (
            <p className="rounded-xl bg-blue-50/60 p-3 text-xs text-blue-800 ring-1 ring-blue-200">
              Online event selected: Venue name, venue address, and Google Maps URL are omitted. Attendees join directly via the Google meeting link below.
            </p>
          ) : null}
          {values.format !== "online" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="e-venue">Venue name</FieldLabel>
                  <Input id="e-venue" placeholder="e.g. CSC Hub" {...register("venueName")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="e-maps">Google Maps URL</FieldLabel>
                  <Input id="e-maps" placeholder="https://" {...register("mapsUrl")} aria-invalid={!!errors.mapsUrl} />
                  {errors.mapsUrl ? <FieldError>{errors.mapsUrl.message}</FieldError> : null}
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="e-addr">Venue address</FieldLabel>
                <Input id="e-addr" placeholder="Street, area, Coimbatore" {...register("venueAddress")} />
              </Field>
            </>
          ) : null}
          {values.format !== "offline" ? (
            <Field>
              <FieldLabel htmlFor="e-online" className="font-semibold text-brand-ink">
                Online meeting joining link
              </FieldLabel>
              <Input
                id="e-online"
                type="url"
                placeholder="Google Meet or calendar link (https://meet.google.com/…)"
                {...register("onlineInfo")}
              />
              <span className="text-xs text-brand-muted">
                Google Meet link or calendar link visible to participants for joining the online event.
              </span>
              {errors.onlineInfo ? <FieldError>{errors.onlineInfo.message}</FieldError> : null}
            </Field>
          ) : null}
        </Section>

        <Section title="F · Registration">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="e-cap">Capacity</FieldLabel>
              <Input id="e-cap" type="number" min={0} {...register("capacity")} />
            </Field>
            <Field>
              <FieldLabel htmlFor="e-approval">Approval</FieldLabel>
              <select id="e-approval" className={selectClass} {...register("approvalMode")}>
                <option value="automatic">Automatic</option>
                <option value="manual">Manual</option>
              </select>
            </Field>
            <Field>
              <FieldLabel htmlFor="e-canc">Cancellation deadline</FieldLabel>
              <Input id="e-canc" type="date" {...register("cancellationDeadline")} />
            </Field>
            <label className="flex items-center gap-2 pt-7 text-sm text-brand-secondary">
              <input type="checkbox" {...register("allowWaitlist")} className="size-4 accent-[var(--brand-accent)]" />
              Allow waitlist
            </label>
          </div>
          <Field>
            <FieldLabel htmlFor="e-special">Special instructions</FieldLabel>
            <Textarea id="e-special" rows={2} {...register("specialInstructions")} />
          </Field>
        </Section>

        <Section title="G · Payments">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="e-adm">Admission</FieldLabel>
              <select
                id="e-adm"
                className={selectClass}
                {...register("admission", {
                  onChange: (e) => {
                    if (e.target.value === "free") {
                      setValue("price", "0");
                      setValue("currency", "INR");
                      setValue("pricePerAttendee", "0");
                      setValue("registrationMode", "rsvp");
                    } else {
                      setValue("registrationMode", getValues("paymentGateway") === "razorpay" ? "rsvp" : "paid_upi");
                      setValue("currency", "INR");
                    }
                  },
                })}
              >
                <option value="free">Free</option>
                <option value="paid">Paid</option>
              </select>
            </Field>
            {values.admission === "paid" ? (
              <>
                <Field>
                  <FieldLabel htmlFor="e-price">Ticket price (₹)</FieldLabel>
                  <Input
                    id="e-price"
                    type="number"
                    min={0}
                    placeholder="e.g. 299"
                    {...register("price", {
                      onChange: (e) => {
                        setValue("pricePerAttendee", e.target.value, { shouldDirty: true, shouldValidate: true });
                      },
                    })}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="e-cur">Currency</FieldLabel>
                  <Input id="e-cur" defaultValue="INR" {...register("currency")} />
                </Field>
              </>
            ) : null}
          </div>

          {values.admission === "paid" ? (
            <div className="flex flex-col gap-4 rounded-xl border border-brand-border bg-white p-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="e-price-attendee">Price per attendee (₹)</FieldLabel>
                  <Input
                    id="e-price-attendee"
                    type="number"
                    min="1"
                    step="0.01"
                    {...register("pricePerAttendee", {
                      onChange: (e) => {
                        setValue("price", e.target.value, { shouldDirty: true, shouldValidate: true });
                      },
                    })}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="e-max-attendees">Maximum attendees per registration</FieldLabel>
                  <Input id="e-max-attendees" type="number" min="1" max="10" {...register("maxAttendeesPerRegistration", { valueAsNumber: true })} />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="e-gateway">Online payment</FieldLabel>
                <select
                  id="e-gateway"
                  className={selectClass}
                  {...register("paymentGateway", {
                    onChange: (e) => setValue("registrationMode", e.target.value === "razorpay" ? "rsvp" : "paid_upi", { shouldDirty: true }),
                  })}
                >
                  <option value="upi">Manual UPI QR</option>
                  <option value="razorpay">Razorpay checkout (UPI, cards, netbanking, wallets)</option>
                </select>
              </Field>

              {isRazorpay ? (
                <div className="rounded-xl border border-brand-border bg-brand-cloud p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-brand-ink">
                    <CheckCircle2 className="size-4 text-brand-accent" />
                    <span>Razorpay checkout active</span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-brand-secondary">
                    Attendees pay on the event page through Razorpay. Payment is verified server-side before the QR entry pass is issued. No UPI ID or QR is needed.
                  </p>
                </div>
              ) : null}

              {/* Automated Dynamic UPI QR Section */}
              {!isRazorpay ? (
              <>
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 ring-1 ring-teal-300/40">
                <div className="flex items-center gap-2 font-semibold text-teal-950 text-sm">
                  <CheckCircle2 className="size-4 text-teal-600" />
                  <span>Automated Dynamic UPI QR Active</span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-teal-800">
                  Every paid registration automatically generates a secure, order-specific dynamic UPI QR code bound to <strong>VIKASH S</strong> (<code>9342877474@ptaxis</code>). Manual QR upload is not required.
                </p>
                <div className="mt-2.5 flex items-center gap-2 text-[11px] text-teal-900 font-mono bg-white/80 px-2.5 py-1 rounded-lg border border-teal-200 w-fit">
                  <span>Payee: <strong>VIKASH S</strong> · VPA: <strong>9342877474@ptaxis</strong></span>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="e-upi-payee">UPI payee name</FieldLabel>
                  <Input id="e-upi-payee" placeholder="e.g. CSC Community" {...register("upiPayeeName")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="e-upi-vpa">UPI VPA (UPI ID)</FieldLabel>
                  <Input id="e-upi-vpa" placeholder="username@bank" {...register("upiVpa")} />
                </Field>
              </div>
              </>
              ) : null}

              <Field>
                <FieldLabel htmlFor="e-payinfo">Payment instructions</FieldLabel>
                <Textarea id="e-payinfo" rows={2} placeholder="Explain payment steps to attendees" {...register("paymentInstructions")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="e-pay-note">UPI payment note</FieldLabel>
                <Textarea id="e-pay-note" rows={2} placeholder="Transaction reference requirements or remarks" {...register("paymentNote")} />
              </Field>
            </div>
          ) : (
            <div className="rounded-xl bg-brand-cloud p-4 text-sm text-brand-secondary ring-1 ring-brand-border">
              <p className="font-semibold text-brand-ink">Free Admission · ₹0 INR</p>
              <p className="mt-1 text-xs text-brand-muted">
                Price per attendee and online payment details are omitted for free events. Attendees RSVP directly without payment.
              </p>
            </div>
          )}
        </Section>

        <Section title="H · Publication">
          <label className="flex items-center gap-2 text-sm text-brand-ink">
            <input type="checkbox" {...register("completed")} />
            Completed — mark this event as completed and close bookings
          </label>
          <Field>
            <FieldLabel htmlFor="e-status">Status</FieldLabel>
            <select id="e-status" className={selectClass} {...register("status")}>
              <option value="draft">Draft</option>
              <option value="published" disabled={!canPublishSurfaces}>Published</option>
            </select>
          </Field>
          {values.status === "published" ? (
            <label className="flex items-start gap-2 rounded-xl bg-brand-cloud p-3 text-sm leading-5 text-brand-secondary">
              <input
                type="checkbox"
                checked={publicationConsent}
                onChange={(event) => setPublicationConsent(event.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[var(--brand-accent)]"
              />
              <span>
                I confirm CSC may publish this event’s title, summary, description, date and venue on the Updates surface. The event cover will also be used for its Event Notice and Update.
              </span>
            </label>
          ) : null}
          {!canPublishSurfaces ? (
            <p className="text-xs text-brand-muted">
              Publishing across Events, Event Notice and Updates requires event publishing and content management access.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Button type="submit" disabled={saving || uploadingCover} className="h-11 gap-2 sm:px-8">
              {saving ? <Loader2 className="size-4 animate-spin" /> : null}
              {mode === "create" ? "Create event" : "Save changes"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={saving || uploadingCover}
              onClick={() => {
                setValue("completed", true, { shouldDirty: true });
                setValue("status", "published", { shouldDirty: true });
                setPublicationConsent(true);
                void handleSubmit(onSubmit)();
              }}
              className="h-11 gap-2 border-emerald-600 text-emerald-800 hover:bg-emerald-50"
            >
              <CheckCircle2 className="size-4" />
              Completed
            </Button>
            {eventId ? (
              <DeleteContentButton
                kind="event"
                id={eventId}
                slug={initial?.slug || ""}
                title={initial?.title || "Event"}
                redirectTo="/admin/events"
                className="h-11"
              />
            ) : null}
            {isDemo ? (
              <p className="w-full text-xs text-brand-muted">
                DEMO — validates the form; saving/publishing is performed by the trusted backend in Phase 1.
              </p>
            ) : null}
          </div>
        </Section>
      </div>

      {/* Live preview */}
      <div className="lg:sticky lg:top-20">
        <div className="mb-2 flex items-center gap-1.5 text-sm font-medium text-brand-muted">
          <Eye className="size-4" /> Live preview (public EventCard)
        </div>
        <div className="max-w-sm">
          <EventCard event={previewEvent} />
        </div>
      </div>
    </form>
  );
}

function toIso(date?: string, time?: string): string {
  if (!date) return new Date().toISOString();
  const t = time || "00:00";
  const parsed = new Date(`${date}T${t}:00+05:30`);
  return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}
