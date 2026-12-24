"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { notifySubmissionSuccess } from "@/lib/ui/submission-feedback";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { memberRequest } from "@/lib/services/member/request";
import { publishingChoices } from "@/lib/content/member-taxonomy";
import type { MemberProfile } from "@/types/member";

type ConsentKey = keyof MemberProfile["consent"];

const groups: { title: string; fields: { key: ConsentKey; label: string; locked?: boolean }[] }[] = [
  {
    title: "Membership and emails",
    fields: [
      { key: "membershipTerms", label: "Accept CSC membership terms", locked: true },
      { key: "operationalEmail", label: "Emails about my membership and events" },
      { key: "marketingEmail", label: "Community updates and news" },
    ],
  },
  {
    title: "Startup Directory and reviews",
    fields: [
      { key: "directoryParticipation", label: publishingChoices.directoryParticipation },
      { key: "displayNamePublicly", label: publishingChoices.displayNamePublicly },
      { key: "displayPhotoPublicly", label: publishingChoices.displayPhotoPublicly },
    ],
  },
];

export function MemberSettingsForm({ profile, isDemo }: { profile: MemberProfile; isDemo: boolean }) {
  const [consent, setConsent] = React.useState(profile.consent);
  const [saving, setSaving] = React.useState(false);

  async function save() {
    setSaving(true);
    try {
      const result = await memberRequest("preferences", consent);
      if (result.error) { toast.error(result.error); return; }
      notifySubmissionSuccess({ title: "Settings updated", message: "Your preferences were saved successfully." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-3xl bg-brand-white p-5 ring-1 ring-brand-border shadow-xs sm:p-6">
      <div>
        <h2 className="text-lg font-bold text-brand-ink">Privacy Preferences</h2>
        <p className="mt-1 text-sm text-brand-secondary">
          What the public Member Directory shows is set on your{" "}
          <Link href="/profile/account#community-sharing" className="font-semibold text-brand-accent underline underline-offset-2">Account Profile</Link> page.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map((group) => (
          <fieldset key={group.title} className="min-w-0 rounded-2xl bg-brand-cloud/40 p-4 ring-1 ring-brand-border">
            <legend className="sr-only">{group.title}</legend>
            <p aria-hidden className="text-sm font-semibold text-brand-ink">{group.title}</p>
            <div className="mt-2 flex flex-col divide-y divide-brand-border">
              {group.fields.map((field) => (
                <label key={field.key} className="flex min-h-11 items-center justify-between gap-4 py-2.5 text-sm text-brand-secondary">
                  <span>{field.label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(consent[field.key])}
                    disabled={field.locked}
                    onChange={(event) => setConsent((current) => ({ ...current, [field.key]: event.target.checked }))}
                    className="size-4 shrink-0 accent-[var(--brand-accent)] disabled:opacity-50"
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <Button onClick={save} disabled={saving || isDemo} className="h-10 gap-2 self-start px-6">
        {saving ? <Loader2 className="size-4 animate-spin" /> : null}
        Save Preferences
      </Button>
      {isDemo ? <p className="text-xs text-brand-muted">This is a preview. Sign in to save your preferences.</p> : null}
    </section>
  );
}
