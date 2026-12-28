"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AtSign, Globe, Loader2, Mail, Pencil, Phone, Plus, Search, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { DownloadButton, Reserved } from "@/components/admin/reserved";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorText, jsonInit, requestJson } from "@/lib/client/request";
import { displayHost, formatEventDate } from "@/lib/format";
import { PARTNER_KINDS, PARTNER_PLACES, PARTNER_STATES, type PartnerContact, type PartnerForm, type PartnerKind, type PartnerState } from "@/lib/partners/rules";
import { TEAM_ADDRESSES, teamAddress } from "@/lib/team/addresses";

const URL = "/api/admin/partners";
const CARD = "rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-6";
const FIELD = "h-11 w-full min-w-0 rounded-lg border border-brand-border bg-white px-3 text-sm text-brand-ink focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const LINK = "inline-flex min-w-0 items-center gap-2 text-brand-ink underline-offset-4 hover:underline";
const FAILED = "This did not work. Please try again.";
const LOOK: Record<PartnerState, string> = { new: "bg-brand-cloud text-brand-secondary", called: "bg-sky-50 text-sky-900", answered: "bg-amber-50 text-amber-900", agreed: "bg-emerald-50 text-emerald-800", declined: "bg-red-50 text-red-800" };
const STATES = Object.keys(PARTNER_STATES) as PartnerState[];

const emptyForm: PartnerForm = { name: "", kind: "community", place: "Coimbatore", about: "", email: "", phone: "", link: "", instagram: "", priority: false, responsible: null, state: "new", nextStep: "", nextStepOn: null };
const formOf = (contact: PartnerContact): PartnerForm => ({
  name: contact.name, kind: contact.kind, place: PARTNER_PLACES.find((one) => one === contact.place) ?? "Other", about: contact.about, email: contact.email, phone: contact.phone, link: contact.link,
  instagram: contact.instagram, priority: contact.priority, responsible: contact.responsible, state: contact.state, nextStep: contact.nextStep, nextStepOn: contact.nextStepOn,
});

export function PartnerContacts({ contacts, today, isDemo }: { contacts: PartnerContact[]; today: string; isDemo: boolean }) {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [place, setPlace] = React.useState("");
  const [state, setState] = React.useState<PartnerState | "">("");
  const [editing, setEditing] = React.useState<{ key: number; contact: PartnerContact | null } | null>(null);
  const [deleting, setDeleting] = React.useState<PartnerContact | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const words = search.trim().toLowerCase();
  const found = contacts.filter((contact) => (!place || contact.place === place) && (!state || contact.state === state) && (!words || [contact.name, contact.about, contact.place, contact.nextStep, contact.responsible ? teamAddress(contact.responsible)?.name : ""].join(" ").toLowerCase().includes(words)));
  const places = PARTNER_PLACES.filter((one) => contacts.some((contact) => contact.place === one));

  async function run(body: object, id: string, done: string) {
    setBusy(id);
    try {
      await requestJson(URL, jsonInit("POST", body), FAILED);
      toast.success(done);
      setDeleting(null);
      router.refresh();
    } catch (error) {
      toast.error(errorText(error, FAILED));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className={cn(CARD, "flex flex-col gap-4")}>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {STATES.map((key) => (
            <li key={key} className="last:col-span-2 sm:last:col-span-1">
              <button type="button" aria-pressed={state === key} onClick={() => setState(state === key ? "" : key)} className={cn("w-full rounded-xl bg-brand-cloud px-4 py-3 text-left ring-1 ring-transparent hover:ring-brand-border focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50", state === key && "bg-white ring-brand-ink hover:ring-brand-ink")}>
                <span className="block text-xs text-brand-secondary">{PARTNER_STATES[key]}</span>
                <span className="mt-0.5 block text-lg font-semibold text-brand-ink tabular-nums">{contacts.filter((contact) => contact.state === key).length}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_12rem_auto_auto]">
          <div className="relative"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-brand-muted" aria-hidden /><Input type="search" aria-label="Search the contacts" placeholder="Search the contacts" className="h-11 pl-9" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <select aria-label="Place" className={FIELD} value={place} onChange={(event) => setPlace(event.target.value)}><option value="">All places</option>{places.map((one) => <option key={one} value={one}>{one}</option>)}</select>
          <DownloadButton href={`${URL}/export`} what="Downloading the partner contacts" className="h-11 px-4" disabled={isDemo || !contacts.length}>Download PDF</DownloadButton>
          <Button type="button" className="h-11 px-5" onClick={() => setEditing({ key: Date.now(), contact: null })}><Plus aria-hidden /> Add a Contact</Button>
        </div>
      </section>

      <p className="text-sm text-brand-secondary" aria-live="polite">{found.length === contacts.length ? `${contacts.length} contacts` : `${found.length} of ${contacts.length} contacts`}</p>
      {found.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {found.map((contact) => (
            <li key={contact.id} className={cn(CARD, "flex min-w-0 flex-col gap-4")}>
              <div className="min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="min-w-0 text-base font-semibold break-words text-brand-ink">{contact.priority ? <Star className="mr-1.5 inline size-4 -translate-y-0.5 fill-amber-400 text-amber-500" aria-label="Call first" /> : null}{contact.name}</h2>
                  <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold", LOOK[contact.state])}>{PARTNER_STATES[contact.state]}</span>
                </div>
                <p className="mt-0.5 text-xs font-medium text-brand-muted">{PARTNER_KINDS[contact.kind]}, {contact.place}</p>
                {contact.about ? <p className="mt-2 text-sm leading-6 break-words text-brand-secondary">{contact.about}</p> : null}
              </div>
              <ul className="flex flex-col gap-1.5 text-sm">
                {contact.phone ? <li><a className={LINK} href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}><Phone className="size-4 shrink-0" aria-hidden />{contact.phone}</a></li> : null}
                {contact.email ? <li className="flex"><a className={LINK} href={`mailto:${contact.email}`}><Mail className="size-4 shrink-0" aria-hidden /><span className="break-all">{contact.email}</span></a></li> : null}
                {contact.link ? <li className="flex"><a className={LINK} href={contact.link} target="_blank" rel="noopener noreferrer"><Globe className="size-4 shrink-0" aria-hidden /><span className="break-all">{displayHost(contact.link) ?? contact.link}</span></a></li> : null}
                {contact.instagram ? <li className="flex"><a className={LINK} href={`https://www.instagram.com/${contact.instagram.replace(/^@/, "")}/`} target="_blank" rel="noopener noreferrer"><AtSign className="size-4 shrink-0" aria-hidden /><span className="break-all">{contact.instagram.replace(/^@/, "")} on Instagram</span></a></li> : null}
                {contact.phone || contact.email || contact.link || contact.instagram ? null : <li className="text-brand-muted">No contact details yet</li>}
              </ul>
              {contact.nextStep || contact.nextStepOn ? <p className={cn("rounded-xl bg-brand-cloud p-3 text-sm break-words text-brand-ink", contact.nextStepOn && contact.nextStepOn < today && !["agreed", "declined"].includes(contact.state) && "bg-amber-50 text-amber-950")}><span className="font-semibold">Next step{contact.nextStepOn ? ` on ${formatEventDate(`${contact.nextStepOn}T12:00:00+05:30`)}` : ""}</span>{contact.nextStep ? `: ${contact.nextStep}` : ""}</p> : null}
              <div className="mt-auto flex items-center gap-2 border-t border-brand-border pt-4 text-sm max-sm:flex-wrap">
                <p className="mr-auto min-w-0 text-brand-secondary max-sm:w-full">{contact.responsible ? <><span className="block text-xs">Responsible</span><span className="font-medium text-brand-ink">{teamAddress(contact.responsible)?.name ?? "Former address"}</span></> : "Nobody is responsible yet"}</p>
                {busy === contact.id ? <Loader2 className="size-4 animate-spin" aria-label="Saving" /> : null}
                <select aria-label={`State of ${contact.name}`} className={cn(FIELD, "h-9 w-auto max-sm:flex-1")} value={contact.state} disabled={isDemo || busy !== null} onChange={(event) => void run({ action: "state", id: contact.id, state: event.target.value }, contact.id, "Saved.")}>{STATES.map((key) => <option key={key} value={key}>{PARTNER_STATES[key]}</option>)}</select>
                <Button type="button" variant="outline" className="h-9 px-3" disabled={isDemo} onClick={() => setEditing({ key: Date.now(), contact })}><Pencil aria-hidden /> Edit</Button>
                <Reserved permission="records.delete" what="Deleting a partner contact"><Button type="button" variant="outline" size="icon" className="size-9" aria-label={`Delete ${contact.name}`} disabled={isDemo} onClick={() => setDeleting(contact)}><Trash2 aria-hidden /></Button></Reserved>
              </div>
            </li>
          ))}
        </ul>
      ) : <p className={cn(CARD, "text-sm text-brand-secondary")}>{contacts.length ? "No contact fits this search." : "There is no contact in the list yet."}</p>}

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-3xl">
          {editing ? <ContactEditor key={editing.key} contact={editing.contact} isDemo={isDemo} onSaved={() => { setEditing(null); router.refresh(); }} /> : null}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => { if (!open && !busy) setDeleting(null); }}>
        <DialogContent className="gap-0 p-0 sm:max-w-md">
          <div className="flex flex-col gap-2 px-6 pt-6 pb-4">
            <DialogTitle className="pr-8 text-lg font-bold text-balance text-brand-ink">Delete this contact?</DialogTitle>
            <DialogDescription className="text-sm leading-6 text-brand-secondary">{deleting?.name} is removed from the list for good.</DialogDescription>
          </div>
          <div className="flex flex-col-reverse gap-2 border-t border-brand-border p-4 sm:flex-row sm:justify-end">
            <DialogClose disabled={busy !== null} render={<Button variant="outline" className="h-10 px-4" />}>Go Back</DialogClose>
            <Button type="button" variant="destructive" className="h-10 px-4" disabled={busy !== null} onClick={() => deleting && void run({ action: "delete", id: deleting.id }, deleting.id, "The contact was deleted.")}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}Delete</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The form for one contact, inside a Dialog. `start` fills in what is known already. */
export function ContactEditor({ contact, start, isDemo, onSaved }: { contact: PartnerContact | null; start?: Partial<PartnerForm>; isDemo: boolean; onSaved: () => void }) {
  const [form, setForm] = React.useState<PartnerForm>(contact ? formOf(contact) : { ...emptyForm, ...start });
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const set = <K extends keyof PartnerForm>(key: K, value: PartnerForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const text = (key: "name" | "email" | "phone" | "link" | "instagram" | "nextStep") => ({ id: `partner-${key}`, className: "h-11", value: form[key], onChange: (event: React.ChangeEvent<HTMLInputElement>) => set(key, event.target.value) });

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await requestJson(URL, jsonInit("POST", { action: "save", id: contact?.id ?? null, form }), FAILED);
      toast.success(contact ? "The contact was changed." : "The contact is in the list.");
      onSaved();
    } catch (error) {
      setProblem(errorText(error, FAILED));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col">
      <div className="px-6 pt-6 pb-4">
        <DialogTitle className="pr-8 text-lg font-bold text-brand-ink">{contact ? "Change the contact" : "Add a contact"}</DialogTitle>
        <DialogDescription className="mt-1 text-sm text-brand-secondary">Only the team sees this list. Nothing is sent to the contact.</DialogDescription>
      </div>
      <div className="grid gap-4 px-6 pb-5 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="partner-name">Name</Label><Input {...text("name")} required maxLength={140} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-kind">Kind</Label><select id="partner-kind" className={FIELD} value={form.kind} onChange={(event) => set("kind", event.target.value as PartnerKind)}>{(Object.keys(PARTNER_KINDS) as PartnerKind[]).map((kind) => <option key={kind} value={kind}>{PARTNER_KINDS[kind]}</option>)}</select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-place">Place</Label><select id="partner-place" className={FIELD} value={form.place} onChange={(event) => set("place", event.target.value as PartnerForm["place"])}>{PARTNER_PLACES.map((place) => <option key={place} value={place}>{place}</option>)}</select></div>
        <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="partner-about">What they do, and what we could do together</Label><Textarea id="partner-about" rows={3} maxLength={500} value={form.about} onChange={(event) => set("about", event.target.value)} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-phone">Phone</Label><Input {...text("phone")} type="tel" maxLength={40} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-email">Email</Label><Input {...text("email")} type="email" maxLength={254} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-link">Website</Label><Input {...text("link")} type="url" maxLength={300} placeholder="https://" /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-instagram">Instagram name</Label><Input {...text("instagram")} maxLength={60} placeholder="@name" /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-responsible">Who takes care of this contact</Label><select id="partner-responsible" className={FIELD} value={form.responsible ?? ""} onChange={(event) => set("responsible", event.target.value || null)}><option value="">Not decided yet</option>{TEAM_ADDRESSES.map((person) => <option key={person.email} value={person.email}>{person.name} ({person.email.split("@")[0].split(".").at(-1)})</option>)}</select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-state">State</Label><select id="partner-state" className={FIELD} value={form.state} onChange={(event) => set("state", event.target.value as PartnerState)}>{STATES.map((state) => <option key={state} value={state}>{PARTNER_STATES[state]}</option>)}</select></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-nextStep">Next step</Label><Input {...text("nextStep")} maxLength={300} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="partner-date">Date of the next step</Label><input id="partner-date" type="date" className={FIELD} value={form.nextStepOn ?? ""} onChange={(event) => set("nextStepOn", event.target.value || null)} /></div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-brand-ink sm:col-span-2"><input type="checkbox" className="size-4 shrink-0 accent-brand-ink" checked={form.priority} onChange={(event) => set("priority", event.target.checked)} />Call this contact first</label>
        {problem ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 sm:col-span-2">{problem}</p> : null}
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-brand-border p-4 sm:flex-row sm:justify-end">
        <DialogClose disabled={busy} render={<Button type="button" variant="outline" className="h-11 px-5" />}>Close</DialogClose>
        <Button type="submit" className="h-11 px-5" disabled={busy || isDemo}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : null}Save</Button>
      </div>
    </form>
  );
}
