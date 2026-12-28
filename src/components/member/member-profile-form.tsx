"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { notifySubmissionSuccess } from "@/lib/ui/submission-feedback";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { TopicChoice } from "@/components/member/topic-choice";
import { memberRequest } from "@/lib/services/member/request";
import { profileSchema, type ProfileFormValues } from "@/lib/validations/member";
import type { MemberProfile } from "@/types/member";

export function MemberProfileForm({
  profile,
  isDemo,
}: {
  profile: MemberProfile;
  isDemo: boolean;
}) {
  const router = useRouter();
  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: profile.fullName,
      displayName: profile.displayName,
      whatsapp: profile.whatsapp ?? "",
      city: profile.city ?? "",
      startupName: profile.startup?.name ?? "",
      startupWebsite: profile.startup?.website ?? "",
      startupDescription: profile.startup?.description ?? "",
      aboutMe: profile.aboutMe ?? "",
      skills: (profile.skills ?? []).join(", "),
      lookingFor: profile.lookingFor ?? [],
      canHelpWith: profile.canHelpWith ?? [],
    },
  });
  const [saving, setSaving] = React.useState(false);

  async function onSubmit(values: ProfileFormValues) {
    setSaving(true);
    try {
      const result = await memberRequest("profile", values);
      if (result.error) { toast.error(result.error); return; }
      notifySubmissionSuccess({ title: "Profile saved", message: "Your profile information was successfully saved." });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-4 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6">
        <legend className="px-1 text-sm font-semibold text-brand-ink">
          Personal Details
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="p-full">Full name</FieldLabel>
            <Input id="p-full" {...register("fullName")} aria-invalid={!!errors.fullName} />
            {errors.fullName ? <FieldError>{errors.fullName.message}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="p-display">Display name</FieldLabel>
            <Input id="p-display" {...register("displayName")} aria-invalid={!!errors.displayName} />
            {errors.displayName ? <FieldError>{errors.displayName.message}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="p-wa">WhatsApp number</FieldLabel>
            <Input id="p-wa" type="tel" {...register("whatsapp")} aria-invalid={!!errors.whatsapp} />
            {errors.whatsapp ? <FieldError>{errors.whatsapp.message}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor="p-city">City</FieldLabel>
            <Input id="p-city" {...register("city")} />
          </Field>
        </div>
      </fieldset>

      <fieldset id="connect" className="flex scroll-mt-24 flex-col gap-5 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6">
        <legend className="px-1 text-sm font-semibold text-brand-ink">
          What Others Should Know
        </legend>
        <p className="text-sm text-brand-muted">This is shown on your CSC profile, so that the right people find you.</p>
        <Controller control={control} name="lookingFor" render={({ field }) => <TopicChoice label="I am looking for" value={field.value ?? []} onChange={field.onChange} />} />
        <Controller control={control} name="canHelpWith" render={({ field }) => <TopicChoice label="I can help with" value={field.value ?? []} onChange={field.onChange} />} />
        <Field>
          <FieldLabel htmlFor="p-about">About me</FieldLabel>
          <Textarea id="p-about" rows={4} maxLength={2000} placeholder="Who you are, what you are building and what you enjoy talking about" {...register("aboutMe")} aria-invalid={!!errors.aboutMe} />
          {errors.aboutMe ? <FieldError>{errors.aboutMe.message}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="p-skills">Skills, separated by commas</FieldLabel>
          <Input id="p-skills" placeholder="Sales, Photography, Python" {...register("skills")} aria-invalid={!!errors.skills} />
          {errors.skills ? <FieldError>{errors.skills.message}</FieldError> : null}
        </Field>
      </fieldset>

      <fieldset className="flex flex-col gap-4 rounded-2xl bg-brand-white p-5 ring-1 ring-brand-border sm:p-6">
        <legend className="px-1 text-sm font-semibold text-brand-ink">
          Founder Profile
        </legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="p-sname">Startup name</FieldLabel>
            <Input id="p-sname" {...register("startupName")} />
          </Field>
          <Field>
            <FieldLabel htmlFor="p-sweb">Startup website</FieldLabel>
            <Input id="p-sweb" placeholder="https://" {...register("startupWebsite")} aria-invalid={!!errors.startupWebsite} />
            {errors.startupWebsite ? <FieldError>{errors.startupWebsite.message}</FieldError> : null}
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="p-sdesc">Startup description</FieldLabel>
          <Textarea id="p-sdesc" rows={3} {...register("startupDescription")} />
        </Field>
      </fieldset>

      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={saving} className="h-11 gap-2 sm:w-fit sm:px-8">
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          Save changes
        </Button>
        {isDemo ? (
          <p className="text-xs text-brand-muted">
            DEMO preview — sign in with a real account to save profile changes.
          </p>
        ) : null}
      </div>
    </form>
  );
}
