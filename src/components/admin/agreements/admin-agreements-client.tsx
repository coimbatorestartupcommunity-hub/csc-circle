"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  FileSignature,
  Loader2,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { DownloadButton, Reserved } from "@/components/admin/reserved";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AGREEMENT_TYPE_META,
  LEADERSHIP_PROFILES,
  type AgreementType,
  type LeadershipRoleKey,
} from "@/lib/agreements/templates";
import type { DigitalAgreementRow } from "@/lib/agreements/db";
import type { AgreementEvent } from "@/lib/agreements/choices";
import { formatEventSchedule, getTodayIstDate } from "@/lib/agreements/dates";
import { OrganizationPicker, type OrganizationOption } from "@/components/admin/organization-picker";
import { apiFetch, errorText } from "@/lib/client/request";

const AGREEMENT_TYPES = Object.values(AGREEMENT_TYPE_META);
const LEADER_OPTIONS = Object.values(LEADERSHIP_PROFILES);
/** Agreements with an organisation, whose logo stands beside CSC's. Leaders and speakers sign as persons. */
const WITH_ORGANIZATION: readonly AgreementType[] = ["strategic_mou", "event_collaboration", "sponsorship", "custom"];
const selectClass = "h-9 w-full min-w-0 rounded-lg border border-brand-border bg-white px-3 text-xs";

export function AdminAgreementsClient({
  initialAgreements,
  siteUrl,
  organizations: savedOrganizations = [],
  events = [],
}: {
  initialAgreements: DigitalAgreementRow[];
  siteUrl: string;
  organizations?: OrganizationOption[];
  events?: AgreementEvent[];
}) {
  const router = useRouter();
  const [agreements, setAgreements] = React.useState(initialAgreements);
  const [showBuilder, setShowBuilder] = React.useState(false);
  const [selectedType, setSelectedType] = React.useState<AgreementType>("tech_partner");
  const [leadershipRole, setLeadershipRole] = React.useState<LeadershipRoleKey>("cto");

  const [recipientName, setRecipientName] = React.useState("Vikash Saravanan");
  const [recipientEmail, setRecipientEmail] = React.useState("");
  const [recipientRole, setRecipientRole] = React.useState("Founder & CEO");
  const [recipientOrg, setRecipientOrg] = React.useState("Logic Intelligence Technologies");
  const [recipientWhatsapp, setRecipientWhatsapp] = React.useState("");
  const [effectiveDate, setEffectiveDate] = React.useState(() =>
    getTodayIstDate(),
  );
  const [durationLabel, setDurationLabel] = React.useState(
    AGREEMENT_TYPE_META.tech_partner.defaultDuration,
  );
  const [customTitle, setCustomTitle] = React.useState("");
  const [customBody, setCustomBody] = React.useState("");
  const [formData, setFormData] = React.useState<Record<string, string>>({});
  const [organizations, setOrganizations] = React.useState(savedOrganizations);
  const [chosen, setChosen] = React.useState<string[]>([]);
  const [signingOrganization, setSigningOrganization] = React.useState("");
  const [eventId, setEventId] = React.useState("");
  const [sendEmail, setSendEmail] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  function selectType(type: AgreementType) {
    setSelectedType(type);
    setDurationLabel(AGREEMENT_TYPE_META[type].defaultDuration);
    setFormData({});
    setChosen([]);
    setSigningOrganization("");
    setEventId("");
    if (type === "tech_partner") {
      setRecipientName("Vikash Saravanan");
      setRecipientRole("Founder & CEO");
      setRecipientOrg("Logic Intelligence Technologies");
    } else if (type === "leadership_charter") {
      const p = LEADERSHIP_PROFILES[leadershipRole];
      setRecipientName(p.defaultName);
      setRecipientRole(p.roleTitle);
      setRecipientOrg("Coimbatore Startup Community");
      setFormData({ externalVenture: p.externalVenture });
    } else {
      setRecipientName("");
      setRecipientRole("");
      setRecipientOrg("");
      // The choices shown in the form are saved with the agreement, also when nobody changes them.
      if (type === "event_collaboration") {
        setFormData({ financialMode: "paid_revenue_share", revenueSplit: "equal", receiptsRequired: "where_available", finalReport: "yes" });
      }
    }
  }

  function selectLeader(role: LeadershipRoleKey) {
    setLeadershipRole(role);
    const p = LEADERSHIP_PROFILES[role];
    setRecipientName(p.defaultName);
    setRecipientRole(p.roleTitle);
    setRecipientOrg("Coimbatore Startup Community");
    setFormData((prev) => ({ ...prev, externalVenture: p.externalVenture }));
  }

  const event = events.find((e) => e.id === eventId);
  const partnerId = chosen.includes(signingOrganization) ? signingOrganization : chosen.length === 1 ? chosen[0] : "";
  const nameOf = (id: string) => organizations.find((o) => o.id === id)?.name ?? "";
  const organiserCount = Math.max(2, chosen.length + 1);

  /** The organisers of the event are chosen along with it. They can still be changed. */
  function selectEvent(id: string) {
    setEventId(id);
    const next = events.find((e) => e.id === id);
    if (!next) return;
    setChosen(next.organizationIds.filter((org) => organizations.some((o) => o.id === org && o.slug !== "csc-circle")));
    setSigningOrganization("");
    setFormData((p) => ({ ...p, financialMode: next.isFree ? "zero_cost" : "paid_revenue_share" }));
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const needsChoice = selectedType === "event_collaboration" && chosen.length > 1 && !partnerId;
    if (needsChoice) {
      toast.error("Please choose which organization signs this agreement.");
      return;
    }
    setSubmitting(true);
    try {
      const agreementFormData = { ...formData };
      if (selectedType === "event_collaboration" && !event) {
        agreementFormData.eventDate = formatEventSchedule(agreementFormData.eventDateOnly ?? "", agreementFormData.eventStartTime, agreementFormData.eventEndTime);
      }
      const payload: Record<string, unknown> = {
        agreementType: selectedType,
        recipientName: recipientName.trim(),
        recipientEmail: recipientEmail.trim(),
        recipientRole: recipientRole.trim(),
        recipientOrg: recipientOrg.trim(),
        recipientWhatsapp: recipientWhatsapp.trim(),
        effectiveDate,
        durationLabel: durationLabel.trim(),
        formData: agreementFormData,
        sendEmail,
        ...(partnerId ? { organizationId: partnerId, otherOrganizationIds: chosen.filter((id) => id !== partnerId) } : {}),
        ...(event ? { eventId: event.id } : {}),
      };
      if (selectedType === "leadership_charter") {
        payload.leadershipRole = leadershipRole;
      }
      if (selectedType === "custom") {
        if (customTitle.trim()) payload.title = customTitle.trim();
        if (customBody.trim()) {
          payload.customSections = [
            {
              heading: "Agreed Terms",
              clauses: customBody.split(/\n+/).map((s) => s.trim()).filter(Boolean),
            },
          ];
        }
      }

      const res = await apiFetch("/api/admin/agreements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to create agreement.");
        return;
      }

      setAgreements((prev) => [data.agreement as DigitalAgreementRow, ...prev]);
      setShowBuilder(false);
      selectType(selectedType);
      if (!sendEmail) toast.success("Draft saved. Nothing has been sent. Review it, then use Send for Signing on the agreement page.");
      else if (data.emailed) toast.success("Agreement created and the signing link was sent by email.");
      else toast.error("The agreement was created, but the email could not be sent. Open it and use Resend Email, or copy the signing link.");
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, "The agreement could not be created. Please try again."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(agr: DigitalAgreementRow) {
    const ok = window.confirm(
      `Are you sure you want to permanently delete agreement ${agr.reference_code} (${agr.title})? This will delete all records and cannot be undone.`
    );
    if (!ok) return;

    setDeletingId(agr.id);
    try {
      const res = await apiFetch(`/api/admin/agreements/${agr.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Failed to delete agreement");
        return;
      }
      setAgreements((prev) => prev.filter((a) => a.id !== agr.id));
      toast.success(`Agreement ${agr.reference_code} deleted successfully.`);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, "The agreement could not be deleted. Please try again."));
    } finally {
      setDeletingId(null);
    }
  }

  function copyLink(id: string, token: string) {
    const url = `${siteUrl}/agreements/sign/${token}`;
    void navigator.clipboard.writeText(url);
    setCopiedId(id);
    toast.success("Signing link copied to clipboard.");
    window.setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 2000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Reserved permission="agreements.manage" what="Creating and sending agreements">
            <Button onClick={() => setShowBuilder((v) => !v)} className="gap-2">
              <Plus className="size-4" />
              {showBuilder ? "Close Agreement Builder" : "New Digital Agreement"}
            </Button>
          </Reserved>
          <Button variant="outline" render={<Link href="/admin/studio?view=agreements" />} className="gap-2">
            <FileSignature className="size-4" />
            Open Agreement PDF Studio
          </Button>
        </div>
        <p className="text-xs text-brand-muted">
          Total agreements: <strong>{agreements.length}</strong>
        </p>
      </div>

      {showBuilder ? (
        <form
          onSubmit={handleCreate}
          className="space-y-6 rounded-2xl border border-brand-border bg-white p-5 shadow-xs sm:p-7"
        >
          <div>
            <h2 className="text-base font-bold text-brand-ink">1. Select Agreement Type</h2>
            <p className="mt-1 text-xs text-brand-muted">
              Each type has its own text and its own PDF.
            </p>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {AGREEMENT_TYPES.map((meta) => {
                const active = selectedType === meta.type;
                return (
                  <button
                    key={meta.type}
                    type="button"
                    onClick={() => selectType(meta.type)}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      active
                        ? "border-brand-ink bg-brand-cloud/70 ring-1 ring-brand-ink"
                        : "border-brand-border bg-white hover:bg-brand-cloud/30"
                    }`}
                  >
                    <p className="text-xs font-bold text-brand-ink">{meta.label}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-brand-muted">
                      {meta.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedType === "leadership_charter" ? (
            <div className="rounded-xl border border-brand-border bg-brand-cloud/40 p-4">
              <p className="text-xs font-bold text-brand-ink">
                Select Core Leader Role (Auto-Fills Mandate &amp; Conflict Disclosure)
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {LEADER_OPTIONS.map((leader) => (
                  <button
                    key={leader.key}
                    type="button"
                    onClick={() => selectLeader(leader.key)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      leadershipRole === leader.key
                        ? "bg-brand-ink text-white"
                        : "bg-white text-brand-secondary ring-1 ring-brand-border hover:bg-brand-cloud"
                    }`}
                  >
                    {leader.key.toUpperCase().replace("_", "-")} · {leader.defaultName}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-4">
            <h2 className="text-base font-bold text-brand-ink">2. Recipient &amp; Counterparty Details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                Recipient Full Name *
                <Input
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Full legal name"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                Recipient Email (Required for Sign-in Lock) *
                <Input
                  required
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="name@company.com"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                Role / Designation
                <Input
                  value={recipientRole}
                  onChange={(e) => setRecipientRole(e.target.value)}
                  placeholder="e.g. Founder / Director"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                {selectedType === "speaker_mentor" ? "Works At (Optional)" : "Organization / Company Name"}
                <Input
                  value={partnerId ? nameOf(partnerId) : recipientOrg}
                  readOnly={Boolean(partnerId)}
                  onChange={(e) => setRecipientOrg(e.target.value)}
                  placeholder={WITH_ORGANIZATION.includes(selectedType) ? "Choose it below, or type the name" : "Organization name"}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                WhatsApp Number (Optional)
                <Input
                  value={recipientWhatsapp}
                  onChange={(e) => setRecipientWhatsapp(e.target.value)}
                  placeholder="+91 98765 43210"
                  inputMode="tel"
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                Effective Date *
                <Input
                  required
                  type="date"
                  value={effectiveDate}
                  onChange={(e) => setEffectiveDate(e.target.value)}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                Term / Duration
                <Input
                  value={durationLabel}
                  onChange={(e) => setDurationLabel(e.target.value)}
                  placeholder="e.g. 12 Months"
                />
              </label>
            </div>
          </div>

          {WITH_ORGANIZATION.includes(selectedType) ? (
            <div className="space-y-4">
              <h2 className="text-base font-bold text-brand-ink">3. Organizations &amp; Logos</h2>
              {selectedType === "event_collaboration" ? (
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Event
                  <select value={eventId} onChange={(e) => selectEvent(e.target.value)} className={selectClass}>
                    <option value="">Not on the website yet: I will type the details</option>
                    {events.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.date}</option>)}
                  </select>
                </label>
              ) : null}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <OrganizationPicker
                  legend={selectedType === "event_collaboration" ? "Organizations hosting this event with CSC" : "Organization this agreement is with"}
                  hint="The logos appear on every page of the agreement and its PDF, beside the logo of Coimbatore Startup Community. Coimbatore Startup Community is always included. Logic Intelligence Technologies always appears at the right as Technology Partner."
                  organizations={organizations.filter((o) => o.slug !== "csc-circle")}
                  selected={chosen}
                  onChange={setChosen}
                  onOrganizationsChange={setOrganizations}
                  single={selectedType !== "event_collaboration"}
                  mode="live"
                  wrapNames
                />
              </div>
              {selectedType === "event_collaboration" && chosen.length > 1 ? (
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  This agreement is signed by *
                  <select required value={partnerId} onChange={(e) => setSigningOrganization(e.target.value)} className={selectClass}>
                    <option value="">Choose the organization</option>
                    {chosen.map((id) => <option key={id} value={id}>{nameOf(id)}</option>)}
                  </select>
                  <span className="font-normal text-brand-muted">Every other organizer needs an agreement of its own.</span>
                </label>
              ) : null}
            </div>
          ) : null}

          {/* Type-specific fields */}
          <div className="space-y-4">
            <h2 className="text-base font-bold text-brand-ink">{WITH_ORGANIZATION.includes(selectedType) ? 4 : 3}. Agreement-Specific Details</h2>

            {selectedType === "tech_partner" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Platform Domain
                  <Input
                    value={formData.platformDomain ?? "csc.logicintelligencetechnologies.in"}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, platformDomain: e.target.value }))
                    }
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Special Clauses (Optional)
                  <Input
                    value={formData.specialClauses ?? ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, specialClauses: e.target.value }))
                    }
                    placeholder="Additional technical partner terms"
                  />
                </label>
              </div>
            ) : null}

            {selectedType === "leadership_charter" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Disclosed External Venture(s)
                  <Input
                    value={formData.externalVenture ?? ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, externalVenture: e.target.value }))
                    }
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Additional Mandate Notes (Optional)
                  <Input
                    value={formData.mandateNotes ?? ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, mandateNotes: e.target.value }))
                    }
                  />
                </label>
              </div>
            ) : null}

            {selectedType === "strategic_mou" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink sm:col-span-2">
                  Kind of Organization (Optional)
                  <Input
                    value={formData.orgType ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, orgType: e.target.value }))}
                    placeholder="e.g. engineering college, startup incubator"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink sm:col-span-2">
                  What the Collaboration Covers *
                  <Textarea
                    required
                    rows={3}
                    value={formData.collaborationScope ?? ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, collaborationScope: e.target.value }))
                    }
                    placeholder="What you agreed to do together, in full sentences"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Partner Will (Optional)
                  <Textarea rows={3} value={formData.partnerResponsibilities ?? ""} onChange={(e) => setFormData((p) => ({ ...p, partnerResponsibilities: e.target.value }))} placeholder="Empty: what the parties agree in writing for each activity" />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  CSC Will (Optional)
                  <Textarea rows={3} value={formData.cscResponsibilities ?? ""} onChange={(e) => setFormData((p) => ({ ...p, cscResponsibilities: e.target.value }))} placeholder="Empty: what the parties agree in writing for each activity" />
                </label>
              </div>
            ) : null}

            {selectedType === "event_collaboration" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {event ? (
                  <dl className="grid gap-3 rounded-xl border border-brand-border bg-brand-cloud/40 p-4 text-xs sm:col-span-2 sm:grid-cols-2">
                    {[["Event", event.name], ["Date and Time", event.date], ["Venue", event.venue || "Missing: add the venue to the event first"], ["Entry Fee", event.isFree ? "Free event" : event.entryFee || "Missing: add the price to the event first"]].map(([label, value]) => (
                      <div key={label} className="min-w-0">
                        <dt className="font-semibold text-brand-ink">{label}</dt>
                        <dd className="mt-0.5 break-words text-brand-secondary">{value}</dd>
                      </div>
                    ))}
                    <p className="text-brand-muted sm:col-span-2">These details come from the event page.</p>
                  </dl>
                ) : (
                  <>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Event Name *
                  <Input
                    required
                    value={formData.eventName ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, eventName: e.target.value }))}
                    placeholder="e.g. CSC Founder Meetup Edition 3"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Event Date *
                  <Input
                    required
                    type="date"
                    value={formData.eventDateOnly ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, eventDateOnly: e.target.value }))}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Start Time (IST)
                  <Input
                    type="time"
                    value={formData.eventStartTime ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, eventStartTime: e.target.value }))}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  End Time (IST)
                  <Input
                    type="time"
                    value={formData.eventEndTime ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, eventEndTime: e.target.value }))}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Entry Fee per Attendee{formData.financialMode === "zero_cost" ? "" : " *"}
                  <Input
                    required={formData.financialMode !== "zero_cost"}
                    disabled={formData.financialMode === "zero_cost"}
                    value={formData.entryFee ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, entryFee: e.target.value }))}
                    placeholder="e.g. INR 799, food included"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink sm:col-span-2">
                  Venue *
                  <Input
                    required
                    value={formData.eventVenue ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, eventVenue: e.target.value }))}
                    placeholder="e.g. Living Room, Coimbatore"
                  />
                </label>
                  </>
                )}
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink sm:col-span-2">
                  Audience
                  <Input
                    value={formData.eventAudience ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, eventAudience: e.target.value }))}
                    placeholder="e.g. Women founders, entrepreneurs and changemakers"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Partner Will *
                  <Textarea
                    required
                    rows={4}
                    value={formData.partnerResponsibilities ?? ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, partnerResponsibilities: e.target.value }))
                    }
                    placeholder="Describe promotion, venue, equipment, volunteers, or other partner obligations..."
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  CSC Will
                  <Textarea
                    rows={4}
                    value={formData.cscResponsibilities ?? ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, cscResponsibilities: e.target.value }))
                    }
                    placeholder="Empty: event page, ticketing, passes, attendee messages, check-in, ledger and final report"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink sm:col-span-2">
                  Financial Terms
                  <select
                    value={formData.financialMode ?? "paid_revenue_share"}
                    disabled={Boolean(event)}
                    onChange={(e) => setFormData((p) => ({ ...p, financialMode: e.target.value }))}
                    className={selectClass}
                  >
                    <option value="paid_revenue_share">Paid event: revenue is shared, 4.0% platform fee applies</option>
                    <option value="zero_cost">Free event: no entry fee, no revenue to share</option>
                  </select>
                  <Textarea
                    className="mt-2"
                    rows={3}
                    value={formData.financialTerms ?? ""}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, financialTerms: e.target.value }))
                    }
                    placeholder="Optional: anything else you agreed about money, in full sentences"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Revenue Split
                  <select
                    value={formData.revenueSplit ?? "equal"}
                    onChange={(e) => setFormData((p) => ({ ...p, revenueSplit: e.target.value }))}
                    className={selectClass}
                  >
                    <option value="equal">Equal shares for all {organiserCount} organisers ({(100 / organiserCount).toFixed(organiserCount === 2 ? 0 : 2)}% each)</option>
                    <option value="custom">Another split, agreed in writing</option>
                  </select>
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Receipts for Expenses
                  <select
                    value={formData.receiptsRequired ?? "where_available"}
                    onChange={(e) => setFormData((p) => ({ ...p, receiptsRequired: e.target.value }))}
                    className={selectClass}
                  >
                    <option value="where_available">Added wherever there is one</option>
                    <option value="yes">Needed for every expense</option>
                    <option value="custom">Other rule (describe it below)</option>
                  </select>
                  <Textarea className="mt-2" rows={2} value={formData.receiptsNotes ?? ""} onChange={(e) => setFormData((p) => ({ ...p, receiptsNotes: e.target.value }))} placeholder="Only for Other rule" />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Final Financial Report
                  <select
                    value={formData.finalReport ?? "yes"}
                    onChange={(e) => setFormData((p) => ({ ...p, finalReport: e.target.value }))}
                    className={selectClass}
                  >
                    <option value="yes">Yes, within seven business days</option>
                    <option value="opted_out">No report, only the net amount in writing</option>
                    <option value="custom">Other arrangement (describe it below)</option>
                  </select>
                  <Textarea className="mt-2" rows={2} value={formData.finalReportNotes ?? ""} onChange={(e) => setFormData((p) => ({ ...p, finalReportNotes: e.target.value }))} placeholder="Only for Other arrangement" />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Settlement Timeline
                  <Input
                    value={formData.settlementTimeline ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, settlementTimeline: e.target.value }))}
                    placeholder="Empty: T+2 settlement, payout within seven business days after the event"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink sm:col-span-2">
                  Tax Position
                  <Textarea
                    rows={2}
                    value={formData.taxPosition ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, taxPosition: e.target.value }))}
                    placeholder="Empty: each organisation is responsible for its own taxes on the share it receives"
                  />
                </label>
              </div>
            ) : null}

            {selectedType === "sponsorship" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Sponsored Event / Programme *
                  <Input
                    required
                    value={formData.eventName ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, eventName: e.target.value }))}
                    placeholder="The exact name"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Sponsor Title (Optional)
                  <Input
                    value={formData.sponsorshipTier ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, sponsorshipTier: e.target.value }))}
                    placeholder="e.g. Gold Sponsor"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Contribution *
                  <Input
                    required
                    value={formData.sponsorshipAmount ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, sponsorshipAmount: e.target.value }))}
                    placeholder="e.g. INR 25,000, or what is provided in kind"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Payment (Optional)
                  <Input
                    value={formData.paymentTerms ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, paymentTerms: e.target.value }))}
                    placeholder="Empty: by bank transfer or UPI before the promotion starts"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink sm:col-span-2">
                  What the Sponsor Receives *
                  <Textarea
                    required
                    rows={3}
                    value={formData.deliverables ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, deliverables: e.target.value }))}
                    placeholder="Only what you really promised, in full sentences"
                  />
                </label>
              </div>
            ) : null}

            {selectedType === "speaker_mentor" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Session / Programme Name *
                  <Input
                    required
                    value={formData.sessionName ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, sessionName: e.target.value }))}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Session Date *
                  <Input
                    required
                    type="date"
                    value={formData.sessionDate ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, sessionDate: e.target.value }))}
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Format (Optional)
                  <Input
                    value={formData.sessionFormat ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, sessionFormat: e.target.value }))}
                    placeholder="e.g. 45-minute talk with questions"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Fee (Optional)
                  <Input
                    value={formData.honorarium ?? ""}
                    onChange={(e) => setFormData((p) => ({ ...p, honorarium: e.target.value }))}
                    placeholder="Empty: takes part without a fee"
                  />
                </label>
              </div>
            ) : null}

            {selectedType === "custom" ? (
              <div className="grid grid-cols-1 gap-4">
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Title of the Agreement *
                  <Input
                    required
                    value={customTitle}
                    onChange={(e) => setCustomTitle(e.target.value)}
                    placeholder="e.g. COMMUNITY INCUBATION AGREEMENT"
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-xs font-medium text-brand-ink">
                  Terms (One Clause per Line) *
                  <Textarea
                    required
                    rows={5}
                    value={customBody}
                    onChange={(e) => setCustomBody(e.target.value)}
                    placeholder="What you agreed, in full sentences. The parties, logos, confidentiality, data protection and law are added automatically."
                  />
                </label>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-brand-border pt-4">
            <label className="flex items-center gap-2.5 text-xs text-brand-secondary">
              <Checkbox checked={sendEmail} onCheckedChange={(c) => setSendEmail(c === true)} />
              <span>Email the signing link immediately (leave unchecked to review the draft first)</span>
            </label>
            <Button type="submit" disabled={submitting} className="gap-2">
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              {sendEmail ? "Create and Send for Signing" : "Create Draft"}
            </Button>
          </div>
        </form>
      ) : null}

      {/* Agreements Table */}
      <div className="overflow-x-auto rounded-2xl border border-brand-border bg-white shadow-2xs">
        <table className="w-full text-left text-xs">
          <thead className="bg-brand-cloud text-[11px] font-semibold uppercase tracking-wider text-brand-muted">
            <tr>
              <th className="p-3.5">Reference</th>
              <th className="p-3.5">Agreement</th>
              <th className="p-3.5">Recipient</th>
              <th className="p-3.5">Status</th>
              <th className="p-3.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-border">
            {agreements.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-8 text-center text-brand-muted">
                  No digital agreements created yet. Click &ldquo;New Digital Agreement&rdquo; to issue your first one.
                </td>
              </tr>
            ) : (
              agreements.map((agr) => (
                <tr key={agr.id} className="hover:bg-brand-cloud/30">
                  <td className="p-3.5 font-mono text-[11px] font-semibold text-brand-ink">
                    {agr.reference_code}
                  </td>
                  <td className="p-3.5">
                    <p className="font-semibold text-brand-ink">{agr.title}</p>
                    <p className="text-[11px] text-brand-muted">
                      {AGREEMENT_TYPE_META[agr.agreement_type]?.shortLabel ?? agr.agreement_type} ·{" "}
                      {agr.effective_date}
                    </p>
                  </td>
                  <td className="p-3.5">
                    <p className="font-medium text-brand-ink">{agr.recipient_name}</p>
                    <p className="text-[11px] text-brand-muted">{agr.recipient_email}</p>
                  </td>
                  <td className="p-3.5">
                    {agr.status === "signed" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 ring-1 ring-emerald-600/30">
                        <CheckCircle2 className="size-3 text-emerald-600" />
                        {agr.amendments?.length ? "Signed, amended" : "Signed"}
                      </span>
                    ) : agr.status === "opened" ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-800 ring-1 ring-sky-600/30"
                        title={agr.opened_at ? `Opened at ${new Date(agr.opened_at).toLocaleString()}` : "Opened by recipient"}
                      >
                        <Eye className="size-3 text-sky-600" />
                        Opened, not signed
                      </span>
                    ) : agr.status === "sent" ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-600/30">
                        Sent, not opened yet
                      </span>
                    ) : agr.status === "voided" ? (
                      <span className="inline-flex rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-800 ring-1 ring-red-600/30">
                        Cancelled
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                        {agr.status === "draft" ? "Draft" : "Link expired"}
                      </span>
                    )}
                  </td>
                  <td className="p-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Reserved permission="agreements.manage" what="Sharing a signing link">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => copyLink(agr.id, agr.signing_token)}
                          className="h-8 gap-1 px-2.5 text-[11px]"
                        >
                          {copiedId === agr.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                          Link
                        </Button>
                      </Reserved>
                      <DownloadButton size="sm" href={`/api/admin/agreements/${agr.id}/pdf`} what="Downloading an agreement" className="h-8 gap-1 px-2.5 text-[11px]">PDF</DownloadButton>
                      <Button
                        size="sm"
                        variant="outline"
                        render={<Link href={`/admin/agreements/${agr.id}`} />}
                        className="h-8 gap-1 px-2.5 text-[11px]"
                      >
                        <ExternalLink className="size-3.5" />
                        Open
                      </Button>
                      {agr.status !== "signed" ? <Reserved permission="agreements.manage" what="Deleting an agreement"><Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={deletingId === agr.id}
                        onClick={() => void handleDelete(agr)}
                        className="h-8 gap-1 px-2 text-[11px] text-red-600 hover:bg-red-50 hover:text-red-700 border-red-200"
                        title="Delete this agreement permanently"
                      >
                        {deletingId === agr.id ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="size-3.5" />
                        )}
                        Delete
                      </Button></Reserved> : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
