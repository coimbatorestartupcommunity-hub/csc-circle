"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PersonCard } from "@/components/directory/person-card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import type { DirectoryPerson } from "@/lib/directory/types";

const LONGEST = 400;
const FAILED = "Your answer was not saved. Please try again.";

/** Shows the card as it will look and asks for the permission. Used with the link from the email and in the member's own profile. */
export function DirectoryDecision({ card, choice, token = null, isMember }: { card: DirectoryPerson; choice: "yes" | "no" | null; token?: string | null; isMember: boolean }) {
  const router = useRouter();
  const [about, setAbout] = React.useState((card.about ?? "").slice(0, LONGEST));
  const [saved, setSaved] = React.useState(choice);
  const [busy, setBusy] = React.useState<"yes" | "no" | null>(null);

  async function decide(next: "yes" | "no") {
    setBusy(next);
    try {
      await requestJson("/api/directory-choice", jsonInit("POST", { token, choice: next, about: next === "yes" ? about : null }), FAILED);
      setSaved(next);
      toast.success(next === "yes" ? "Thank you. Your card is in the Founder Directory." : "Saved. We do not show your survey answers.");
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-2 lg:items-start">
      <div className="flex min-w-0 flex-col gap-3">
        <h2 className="text-sm font-semibold text-brand-ink">Your card</h2>
        <PersonCard preview person={{ ...card, about: about.trim() || null }} />
        <p className="text-xs leading-5 text-brand-muted">People who are signed in can see it. Your phone number, your email address and your other survey answers are never shown.</p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <h2 className="text-sm font-semibold text-brand-ink">Your decision</h2>
        <div className="flex min-w-0 flex-col gap-4 rounded-3xl bg-brand-white p-6 ring-1 ring-brand-border">
          <div className="flex flex-col gap-2">
            <Label htmlFor="directory-about">Your description</Label>
            <Textarea id="directory-about" rows={6} value={about} maxLength={LONGEST} onChange={(event) => setAbout(event.target.value)} />
            <p className="text-xs text-brand-muted">You can change the text. {about.length} of {LONGEST} characters.</p>
          </div>
          {saved ? (
            <p role="status" className={`flex items-start gap-2 rounded-xl p-3 text-sm ${saved === "yes" ? "bg-emerald-50 text-emerald-900" : "bg-brand-cloud text-brand-secondary"}`}>
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
              {saved === "yes" ? "You agreed. Your card is in the Founder Directory." : "You said no. We do not show your survey answers."}
            </p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="button" className="h-11 sm:flex-1" disabled={busy !== null || about.trim().length < 10} onClick={() => void decide("yes")}>{busy === "yes" ? <Loader2 className="animate-spin" aria-hidden /> : null}{saved === "yes" ? "Save My Changes" : "Yes, Show My Card"}</Button>
            <Button type="button" variant="outline" className="h-11 sm:flex-1" disabled={busy !== null || saved === "no"} onClick={() => void decide("no")}>{busy === "no" ? <Loader2 className="animate-spin" aria-hidden /> : null}{saved === "yes" ? "Remove My Card" : "No, Thank You"}</Button>
          </div>
          {isMember ? null : <p className="text-sm leading-6 text-brand-secondary">Membership of CSC is free. <Link href="/membership" className="font-semibold text-brand-accent underline underline-offset-2">Join with the same email address</Link>, and your card also shows your photo and the CSC Member badge.</p>}
        </div>
      </div>
    </div>
  );
}
