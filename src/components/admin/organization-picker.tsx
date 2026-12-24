"use client";

import * as React from "react";
import Image from "next/image";
import { ImagePlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { organizationLogoUrl } from "@/lib/collaborations/logo-url";
import { apiFetch } from "@/lib/client/request";
import { fitForUpload } from "@/lib/client/upload";
import { notifySubmissionSuccess } from "@/lib/ui/submission-feedback";

export type OrganizationOption = { id: string; name: string; slug: string; logoPath?: string | null; organizationType?: string; description?: string | null; websiteUrl?: string | null };

const inputClass = "min-w-0 max-w-full w-full break-words [overflow-wrap:anywhere] rounded-xl border border-brand-border bg-white px-3 py-2.5 text-sm text-brand-ink outline-none focus-visible:ring-2 focus-visible:ring-brand-accent";
const labelClass = "flex min-w-0 max-w-full flex-col gap-1.5 text-sm font-medium text-brand-ink";

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");

const initialsOf = (name: string) => name.split(/\s+/).filter((word) => /^[\p{L}\p{N}]/u.test(word) && !/^(of|the|and)$/i.test(word)).slice(0, 2).map((word) => [...word][0].toUpperCase()).join("");

/**
 * Chooses participating organizations, and adds or edits one without leaving the page.
 * Shared by the collaboration editor and the event editor, so both work from the same list. The parent supplies a
 * two-column grid.
 */
export function OrganizationPicker({
  legend,
  hint,
  error,
  organizations,
  selected,
  onChange,
  mode,
  disabled = false,
  canManage = true,
  wrapNames = false,
  single = false,
  onOrganizationsChange,
}: {
  legend: string;
  hint?: string;
  error?: string;
  organizations: OrganizationOption[];
  selected: string[];
  onChange: (ids: string[]) => void;
  mode: "live" | "preview";
  /** Locks the choice, for example once an event's payments are closed. */
  disabled?: boolean;
  /** Adding and editing organizations needs content management access. */
  canManage?: boolean;
  /** Shows long names in full on narrow screens instead of cutting them short. */
  wrapNames?: boolean;
  /** Only one organization can be chosen. */
  single?: boolean;
  /** Tells the parent about organizations that were added or renamed here. */
  onOrganizationsChange?: (organizations: OrganizationOption[]) => void;
}) {
  const [organizationOptions, setOrganizationOptions] = React.useState(organizations);
  const [addingOrganization, setAddingOrganization] = React.useState(false);
  const [editingOrganizationId, setEditingOrganizationId] = React.useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = React.useState(false);
  const [logoMessage, setLogoMessage] = React.useState("");
  const [logoPreview, setLogoPreview] = React.useState("");
  const logoInputRef = React.useRef<HTMLInputElement>(null);
  const [newOrganization, setNewOrganization] = React.useState({
    name: "", slug: "", organizationType: "community", description: "",
    logoPath: "", websiteUrl: "", publicationApproved: false,
  });

  async function uploadPartnerLogo(file?: File) {
    if (!file || mode !== "live") return;
    setUploadingLogo(true);
    setLogoMessage("");
    try {
      const body = new FormData(); body.append("file", await fitForUpload(file));
      const response = await apiFetch("/api/admin/collaboration-organizations/logo", { method: "POST", body });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error ?? "Could not upload the partner logo.");
      setNewOrganization((current) => ({ ...current, logoPath: result.path }));
      setLogoPreview(result.previewUrl);
      setLogoMessage("Logo uploaded and ready to save with this organization.");
    } catch (error) {
      setLogoMessage(error instanceof Error ? error.message : "Could not upload the partner logo.");
    } finally { setUploadingLogo(false); }
  }

  async function removePartnerLogo() {
    const path = newOrganization.logoPath;
    if (!path) { setLogoPreview(""); return; }
    if (path.startsWith("collaboration-logos/") && !editingOrganizationId) {
      const response = await apiFetch("/api/admin/collaboration-organizations/logo", {
        method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }),
      }).catch(() => null);
      if (!response?.ok) {
        const result = await response?.json().catch(() => ({})) ?? {};
        setLogoMessage(result.error ?? "The uploaded logo could not be removed.");
        return;
      }
    }
    setNewOrganization((current) => ({ ...current, logoPath: "" }));
    setLogoPreview("");
    setLogoMessage("Logo removed from this organization.");
  }

  function editOrganization(org: OrganizationOption) {
    const path = org.logoPath ?? "";
    setEditingOrganizationId(org.id);
    setNewOrganization({
      name: org.name, slug: org.slug, organizationType: org.organizationType ?? "other",
      description: org.description ?? "", logoPath: path, websiteUrl: org.websiteUrl ?? "", publicationApproved: true,
    });
    setLogoPreview(organizationLogoUrl(path) ?? "");
    setLogoMessage("");
  }

  function resetOrganizationEditor() {
    setEditingOrganizationId(null);
    setNewOrganization({ name: "", slug: "", organizationType: "community", description: "", logoPath: "", websiteUrl: "", publicationApproved: false });
    setLogoPreview("");
    setLogoMessage("");
  }

  async function saveOrganization() {
    if (mode !== "live") return;
    setAddingOrganization(true);
    const previous = editingOrganizationId ? organizationOptions.find((item) => item.id === editingOrganizationId)?.logoPath : null;
    try {
      const response = await apiFetch("/api/admin/collaboration-organizations", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...newOrganization, ...(editingOrganizationId ? { id: editingOrganizationId } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save organization.");
      const option: OrganizationOption = {
        id: result.id, name: result.name, slug: result.slug, logoPath: result.logoPath || null,
        organizationType: result.organizationType, description: result.description, websiteUrl: result.websiteUrl,
      };
      const updated = [...organizationOptions.filter((item) => item.id !== option.id), option].sort((a, b) => a.name.localeCompare(b.name));
      setOrganizationOptions(updated);
      onOrganizationsChange?.(updated);
      if (!editingOrganizationId && !disabled) onChange(single ? [option.id] : [...selected, option.id]);
      if (previous && previous !== option.logoPath && previous.startsWith("collaboration-logos/")) {
        await apiFetch("/api/admin/collaboration-organizations/logo", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: previous }) }).catch(() => undefined);
      }
      resetOrganizationEditor();
      notifySubmissionSuccess({ title: editingOrganizationId ? "Partner organization updated" : "Partner organization added", message: "The organization details were saved." });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save organization.");
    } finally { setAddingOrganization(false); }
  }

  return (
    <>
        <fieldset className="sm:col-span-2">
          <legend className="mb-2 text-sm font-medium text-brand-ink">{legend}</legend>
          {organizationOptions.length ? <div className="grid gap-2 sm:grid-cols-2">{organizationOptions.map((org) => {
            const logoSrc = organizationLogoUrl(org.logoPath);
            return <div key={org.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-brand-border p-3 text-sm">
              <input type="checkbox" checked={selected.includes(org.id)} disabled={disabled} aria-label={`Select ${org.name}`} onChange={(e) => onChange(e.target.checked ? (single ? [org.id] : [...selected, org.id]) : selected.filter((id) => id !== org.id))} />
              <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-cloud p-1 ring-1 ring-brand-border">
                {logoSrc ? <Image src={logoSrc} alt="" width={40} height={40} unoptimized className="size-full object-contain" /> : <span aria-hidden="true" className="text-xs font-bold text-brand-muted">{initialsOf(org.name)}</span>}
              </span>
              <span className={`min-w-0 flex-1 ${wrapNames ? "break-words" : "truncate"}`}>{org.name}</span>
              {canManage ? <Button type="button" variant="ghost" size="sm" onClick={() => editOrganization(org)}>Edit</Button> : null}
            </div>;
          })}</div> : <p className="text-sm text-brand-muted">No organization records are available.</p>}
          {hint ? <p className="mt-2 text-xs leading-5 text-brand-muted">{hint}</p> : null}
          {error ? <p role="alert" className="mt-1 text-xs text-red-700">{error}</p> : null}
        </fieldset>
        {canManage ? <fieldset
          className="grid gap-3 rounded-xl bg-brand-cloud p-4 sm:col-span-2 sm:grid-cols-2"
          // Enter in these boxes must not submit the surrounding form.
          onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}
        >
          <legend className="px-1 text-sm font-semibold text-brand-ink">{editingOrganizationId ? "Edit partner organization" : "Add a partner organization"}</legend>
          <label className={labelClass}>Organization name<input className={inputClass} value={newOrganization.name} onChange={(e) => {
            const name = e.target.value;
            // The slug follows the name of a new organization until someone types another one.
            const follows = !editingOrganizationId && newOrganization.slug === slugOf(newOrganization.name);
            setNewOrganization({ ...newOrganization, name, ...(follows ? { slug: slugOf(name) } : {}) });
          }} /></label>
          <label className={labelClass}>Unique slug<input className={inputClass} placeholder="partner-name" value={newOrganization.slug} onChange={(e) => setNewOrganization({ ...newOrganization, slug: e.target.value })} /></label>
          <label className={labelClass}>Organization type<select className={inputClass} value={newOrganization.organizationType} onChange={(e) => setNewOrganization({ ...newOrganization, organizationType: e.target.value })}><option value="community">Community</option><option value="startup">Startup</option><option value="company">Company</option><option value="college">College</option><option value="incubator">Incubator</option><option value="accelerator">Accelerator</option><option value="other">Other</option></select></label>
          <div className={`${labelClass} sm:col-span-2`}>
            <span>Partner organization logo <span className="font-normal text-brand-muted">(optional)</span></span>
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-brand-border bg-white p-3">
              <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-cloud p-2 ring-1 ring-brand-border">
                {logoPreview ? <Image src={logoPreview} alt="Partner logo preview" width={80} height={80} unoptimized className="size-full object-contain" /> : <ImagePlus className="size-6 text-brand-muted" aria-hidden="true" />}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" disabled={uploadingLogo || mode !== "live"} onClick={() => logoInputRef.current?.click()}>{uploadingLogo ? <Loader2 className="size-4 animate-spin" /> : null}{logoPreview ? "Replace logo" : "Upload logo"}</Button>
                {logoPreview ? <Button type="button" variant="ghost" disabled={uploadingLogo || addingOrganization} onClick={() => void removePartnerLogo()}>Remove logo</Button> : null}
                <input ref={logoInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={uploadingLogo || mode !== "live"} onChange={(event) => { void uploadPartnerLogo(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
              </div>
              <p className="basis-full text-xs leading-5 text-brand-muted">JPEG, PNG or WebP up to 5 MB. Rectangular artwork is preserved inside a clean circular preview without stretching or cropping.</p>
              {logoMessage ? <p role="status" aria-live="polite" className="basis-full text-xs text-brand-secondary">{logoMessage}</p> : null}
            </div>
          </div>
          <label className={`${labelClass} sm:col-span-2`}>Description<textarea rows={2} className={inputClass} value={newOrganization.description} onChange={(e) => setNewOrganization({ ...newOrganization, description: e.target.value })} /></label>
          <label className={`${labelClass} sm:col-span-2`}>Verified official website (optional)<input className={inputClass} placeholder="https://example.org" value={newOrganization.websiteUrl} onChange={(e) => setNewOrganization({ ...newOrganization, websiteUrl: e.target.value })} /></label>
          <label className="flex items-start gap-2 text-xs leading-relaxed text-brand-secondary sm:col-span-2"><input type="checkbox" checked={newOrganization.publicationApproved} onChange={(e) => setNewOrganization({ ...newOrganization, publicationApproved: e.target.checked })} /><span>I confirm this organization name and supplied logo/website are approved for public display.</span></label>
          <div className="flex flex-wrap gap-2 sm:col-span-2"><Button type="button" variant="outline" disabled={addingOrganization || uploadingLogo || mode !== "live" || !newOrganization.publicationApproved} onClick={() => void saveOrganization()}>{addingOrganization ? <Loader2 className="size-4 animate-spin" /> : null}{editingOrganizationId ? "Save organization changes" : "Add approved organization"}</Button>{editingOrganizationId ? <Button type="button" variant="ghost" disabled={addingOrganization} onClick={resetOrganizationEditor}>Cancel edit</Button> : null}</div>
        </fieldset> : null}
    </>
  );
}
