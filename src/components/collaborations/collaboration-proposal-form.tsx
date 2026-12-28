"use client";

import * as React from "react";
import { AlreadySent } from "@/components/common/already-sent";
import { rememberSent, sentOn, useSentState } from "@/lib/ui/sent-forms";
import { Send, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/client/request";

const categories = [
  "College, E-Cell or innovation cell",
  "Community in Coimbatore or another city",
  "Incubator or accelerator",
  "Sponsor of an event",
  "Venue for an event",
  "Company or industry association",
  "Investor or angel network",
  "Media partner",
  "Something else",
];
const districts = ["Coimbatore", "Tiruppur", "Erode", "Salem", "Karur", "Another place"];

export function CollaborationProposalForm() {
  const [busy, setBusy] = React.useState(false);
  const [submittedRef, setSubmittedRef] = React.useState<string | null>(null);
  const { entry: earlier, state: answer } = useSentState("collaboration");
  const [another, setAnother] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [orgName, setOrgName] = React.useState("");
  const [repName, setRepName] = React.useState("");
  const [designation, setDesignation] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [district, setDistrict] = React.useState(districts[0]);
  const [category, setCategory] = React.useState(categories[0]);
  const [reason, setReason] = React.useState("");
  const [benefits, setBenefits] = React.useState("");
  const [supportRequested, setSupportRequested] = React.useState("");
  // "Become a Partner or Sponsor" beside a confirmed date opens this page with the name of the event.
  const [about, setAbout] = React.useState("");
  React.useEffect(() => {
    const event = new URLSearchParams(window.location.search).get("event")?.trim().slice(0, 200);
    if (!event) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is known only in the browser
    setAbout(event);
    setCategory("Sponsor of an event");
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!orgName.trim() || !repName.trim() || !email.trim() || !phone.trim() || !reason.trim() || !benefits.trim()) {
      setError("Please fill in all mandatory fields so our team can evaluate your proposal.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const res = await apiFetch("/api/collaborations/propose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationName: orgName.trim(),
          representativeName: repName.trim(),
          designation: designation.trim() || "Lead Representative",
          email: email.trim(),
          phone: phone.trim(),
          website: website.trim() || null,
          category,
          district,
          reason: about ? `Event: ${about}\n\n${reason.trim()}` : reason.trim(),
          benefits: benefits.trim(),
          supportRequested: supportRequested.trim() || "Joint community initiative",
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit collaboration proposal. Please try again.");
      }

      // Success is shown only for a proposal the server saved and gave a reference to.
      if (!data.ok || !data.referenceCode) throw new Error("Your collaboration proposal was not saved. Please try again.");
      rememberSent("collaboration", { id: data.id });
      setAnother(false);
      setSubmittedRef(data.referenceCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your collaboration proposal was not saved. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (earlier && answer === "waiting" && !another && !submittedRef) {
    return (
      <AlreadySent title="We have your proposal" onOther={() => setAnother(true)} otherLabel="Send a different proposal">
        <p>You sent a collaboration proposal on {sentOn(earlier)}. The CSC team has it and will contact you. You do not need to send it again.</p>
      </AlreadySent>
    );
  }

  if (submittedRef) {
    return (
      <div className="flex flex-col items-center justify-center rounded-3xl border border-emerald-200 bg-emerald-50/80 p-8 sm:p-10 text-center shadow-xs">
        <span className="flex size-14 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm">
          <CheckCircle2 className="size-7" />
        </span>
        <span className="mt-4 rounded-full bg-emerald-100 px-3.5 py-1 text-xs font-mono font-semibold text-emerald-800">
          Ref: {submittedRef}
        </span>
        <h3 className="mt-3 text-xl font-bold tracking-tight text-emerald-950 sm:text-2xl">
          Collaboration Proposal Received!
        </h3>
        <p className="mt-2 max-w-lg text-xs sm:text-sm leading-relaxed text-emerald-800">
          Thank you for proposing a partnership with the Coimbatore Startup Community. Your request has been queued in our administrative workspace. Our strategic partnership team will review your objectives and contact you within <strong>24–48 business hours</strong>.
        </p>
        <div className="mt-4 rounded-2xl bg-white/80 p-4 text-xs text-emerald-900 ring-1 ring-emerald-200">
          Direct questions or urgent inquiries? Reach our General Community Desk at{" "}
          <a href="mailto:coimbatorestartup.csc@gmail.com" className="font-semibold underline">
            coimbatorestartup.csc@gmail.com
          </a>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setAnother(true);
            setSubmittedRef(null);
            setOrgName("");
            setRepName("");
            setReason("");
            setBenefits("");
            setSupportRequested("");
          }}
          className="mt-6 text-xs font-semibold"
        >
          Submit Another Proposal
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5 w-full max-w-full overflow-hidden">
      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-900 break-words">
          {error}
        </div>
      )}

      {about ? (
        <p className="flex items-center justify-between gap-3 rounded-2xl bg-brand-purple/40 p-4 text-sm text-brand-ink">
          <span className="min-w-0 break-words"><span className="font-semibold">Your proposal is for:</span> {about}</span>
          <Button type="button" variant="ghost" className="h-9 shrink-0 px-3" onClick={() => setAbout("")}>Remove</Button>
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 w-full min-w-0 max-w-full">
        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-org" className="text-xs font-semibold text-brand-ink">
            Organization or Entity Name <span className="text-red-500">*</span>
          </Label>
          <Input
            id="collab-org"
            value={orgName}
            onChange={(e) => setOrgName(e.target.value)}
            required
            className="rounded-xl border-brand-border text-sm min-w-0 max-w-full w-full"
          />
        </div>

        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-rep" className="text-xs font-semibold text-brand-ink">
            Your Full Name <span className="text-red-500">*</span>
          </Label>
          <Input
            id="collab-rep"
            value={repName}
            onChange={(e) => setRepName(e.target.value)}
            required
            className="rounded-xl border-brand-border text-sm min-w-0 max-w-full w-full"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 w-full min-w-0 max-w-full">
        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-desig" className="text-xs font-semibold text-brand-ink">
            Designation / Role
          </Label>
          <Input
            id="collab-desig"
            value={designation}
            onChange={(e) => setDesignation(e.target.value)}
            className="rounded-xl border-brand-border text-sm min-w-0 max-w-full w-full"
          />
        </div>

        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-email" className="text-xs font-semibold text-brand-ink">
            Official Email Address <span className="text-red-500">*</span>
          </Label>
          <Input
            id="collab-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="rounded-xl border-brand-border text-sm min-w-0 max-w-full w-full"
          />
        </div>

        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-phone" className="text-xs font-semibold text-brand-ink">
            Phone / WhatsApp Number <span className="text-red-500">*</span>
          </Label>
          <Input
            id="collab-phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            className="rounded-xl border-brand-border text-sm min-w-0 max-w-full w-full"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3 w-full min-w-0 max-w-full">
        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-category" className="text-xs font-semibold text-brand-ink">
            What Kind of Collaboration? <span className="text-red-500">*</span>
          </Label>
          <select
            id="collab-category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-9 rounded-xl border border-brand-border bg-white px-3 text-sm text-brand-ink focus:outline-brand-ink min-w-0 max-w-full w-full"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-district" className="text-xs font-semibold text-brand-ink">
            Your District
          </Label>
          <select
            id="collab-district"
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            className="h-9 rounded-xl border border-brand-border bg-white px-3 text-sm text-brand-ink focus:outline-brand-ink min-w-0 max-w-full w-full"
          >
            {districts.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </div>

        <div className="flex flex-col gap-1.5 min-w-0 max-w-full">
          <Label htmlFor="collab-web" className="text-xs font-semibold text-brand-ink">
            Website or LinkedIn URL
          </Label>
          <Input
            id="collab-web"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            className="rounded-xl border-brand-border text-sm min-w-0 max-w-full w-full"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2 min-w-0 max-w-full">
        <Label htmlFor="collab-reason" className="text-sm font-semibold text-brand-ink">
          Collaboration Rationale &amp; Objectives <span className="text-red-500">*</span>
        </Label>
        <textarea
          id="collab-reason"
          rows={4}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required
          className="min-w-0 max-w-full w-full resize-y break-words rounded-2xl border border-brand-border p-3.5 sm:p-4 text-xs sm:text-sm text-brand-ink focus:border-brand-accent focus:ring-2 focus:ring-brand-accent/20 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-2 min-w-0 max-w-full">
        <Label htmlFor="collab-benefits" className="text-sm font-semibold text-brand-ink">
          Benefits &amp; Value to Coimbatore Founders <span className="text-red-500">*</span>
        </Label>
        <textarea
          id="collab-benefits"
          rows={4}
          value={benefits}
          onChange={(e) => setBenefits(e.target.value)}
          required
          className="min-w-0 max-w-full w-full resize-y break-words rounded-2xl border border-brand-border p-3.5 sm:p-4 text-xs sm:text-sm text-brand-ink focus:border-brand-accent focus:ring-2 focus:ring-brand-accent/20 focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-2 min-w-0 max-w-full">
        <Label htmlFor="collab-support" className="text-sm font-semibold text-brand-ink">
          Support Requested from CSC Circle
        </Label>
        <textarea
          id="collab-support"
          rows={3}
          value={supportRequested}
          onChange={(e) => setSupportRequested(e.target.value)}
          className="min-w-0 max-w-full w-full resize-y break-words rounded-2xl border border-brand-border p-3.5 sm:p-4 text-xs sm:text-sm text-brand-ink focus:border-brand-accent focus:ring-2 focus:ring-brand-accent/20 focus:outline-none"
        />
      </div>

      <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 border-t border-brand-border/60 pt-5 min-w-0 max-w-full">
        <span className="text-xs text-brand-muted">
          All proposals are securely reviewed by CSC leadership within 24–48 hours.
        </span>
        <Button
          type="submit"
          disabled={busy}
          className="w-full sm:w-auto sm:min-w-[240px] min-h-12 gap-2.5 rounded-2xl bg-brand-ink px-6 sm:px-8 py-3.5 text-sm sm:text-base font-bold text-white shadow-md transition hover:bg-brand-ink/90 hover:shadow-lg disabled:opacity-50 cursor-pointer"
        >
          {busy ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Submitting Proposal…
            </>
          ) : (
            <>
              <Send className="size-4" /> Submit Collaboration Proposal
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
