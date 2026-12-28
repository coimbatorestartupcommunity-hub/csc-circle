import Image from "next/image";
import Link from "next/link";
import { Plus, Rocket, Pencil, ExternalLink } from "lucide-react";
import { DirectoryDecision } from "@/components/directory/directory-decision";
import { MemberPageHeader } from "@/components/member/member-page-header";
import { MemberUnavailable } from "@/components/member/member-unavailable";
import { Button } from "@/components/ui/button";
import { decisionByEmail } from "@/lib/directory/people";
import { getMemberContext } from "@/lib/services/member/context";
import { createAdminClient } from "@/lib/supabase/admin";
import { read } from "@/lib/supabase/read";
import { internalStartupMediaPath } from "@/lib/startups/member-media-paths";

export const metadata = { title: "My Startups" };

export default async function MyStartupsPage() {
  const ctx = await getMemberContext();
  if (ctx.mode !== "live") return <MemberUnavailable />;
  const admin = createAdminClient();
  // Somebody who answered the member survey decides here whether the startup may be shown.
  const decision = ctx.user!.emailVerified && ctx.user!.email ? await decisionByEmail(ctx.user!.email).catch(() => null) : null;
  const { data: startups, error } = await admin.from("directory_startups").select("id,slug,name,industry,description,status,updated_at,logo_url,directory_image_path,details,founder").eq("user_id", ctx.user!.id).neq("status", "archived").order("created_at", { ascending: true }).limit(5);
  if (error) return <section className="rounded-2xl bg-white p-6 text-sm text-red-700 ring-1 ring-brand-border">Your startup records could not be loaded. Refresh and try again.</section>;
  const items = startups ?? [];
  const full = items.length >= 4;
  const revisions = items.length ? await read(admin.from("directory_startup_revisions").select("id,startup_id,status,submitted_at,updated_at,review_reason").in("startup_id", items.map((startup) => startup.id)).in("status", ["draft", "pending", "rejected"]).order("updated_at", { ascending: false })) : [];
  const revisionByStartup = new Map<string, (typeof revisions)[number]>();
  for (const revision of revisions) if (!revisionByStartup.has(revision.startup_id)) revisionByStartup.set(revision.startup_id, revision);
  const rows = await Promise.all(items.map(async (s) => {
    const directoryPath = internalStartupMediaPath(s.directory_image_path);
    const logoPath = internalStartupMediaPath(s.logo_url);
    const [directoryResult, logoResult] = await Promise.all([
      directoryPath ? admin.storage.from("member-portraits").createSignedUrl(directoryPath, 1800) : Promise.resolve({ data: null, error: null }),
      logoPath ? admin.storage.from("member-portraits").createSignedUrl(logoPath, 1800) : Promise.resolve({ data: null, error: null }),
    ]);
    return { ...s, directoryUrl: directoryResult.data?.signedUrl ?? "", logoUrl: logoResult.data?.signedUrl ?? (s.logo_url && /^https:\/\//i.test(s.logo_url) ? s.logo_url : "") };
  }));
  return <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
    <MemberPageHeader title="My Startups" description="Create, manage, and showcase your startups within the CSC community." />
    <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div><h2 className="font-semibold text-brand-ink">Manage up to 4 startup profiles</h2><p className="mt-1 text-sm text-brand-muted">{items.length} / 4 startup profiles</p><div className="mt-3 h-2 w-full max-w-xs overflow-hidden rounded-full bg-brand-cloud"><div className="h-full rounded-full bg-brand-accent" style={{ width: `${Math.min(100, items.length * 25)}%` }} /></div></div>
      {full ? <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">You have reached the maximum of 4 startups.</p> : <Button render={<Link href="/profile/startups/new" />} className="gap-2"><Plus className="size-4" /> Add Startup</Button>}
    </section>
    {rows.length ? <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">{rows.map((s) => {
      const details = (s.details ?? {}) as Record<string, unknown>;
      const pending = s.status === "pending" || s.status === "draft";
          const revision = revisionByStartup.get(s.id);
      const founder = (s.founder ?? {}) as { name?: string; role?: string };
      return <article key={s.id} className="overflow-hidden rounded-2xl bg-white ring-1 ring-brand-border">
        <div className="relative aspect-4/3 bg-brand-cloud">{s.directoryUrl ? <Image src={s.directoryUrl} alt={`${s.name} directory image`} fill unoptimized sizes="(max-width: 768px) 100vw, 33vw" className="object-cover" /> : <div className="flex h-full items-center justify-center"><Rocket className="size-10 text-brand-muted" /></div>}</div>
        <div className="flex flex-col gap-3 p-5"><div className="flex items-start gap-3">{s.logoUrl ? <span className="relative size-12 shrink-0 overflow-hidden rounded-xl bg-white ring-1 ring-brand-border"><Image src={s.logoUrl} alt="" fill unoptimized className="object-contain p-1" /></span> : null}<div className="min-w-0"><h2 className="break-words text-lg font-semibold text-brand-ink">{s.name}</h2><p className="text-sm text-brand-muted">{s.industry} · {String(details.city ?? "City not set")}</p></div></div>
          <p className="line-clamp-3 text-sm leading-6 text-brand-secondary">{s.description}</p><p className="text-xs text-brand-muted">{founder.name ?? "Founder"} · Updated {new Date(s.updated_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}</p>
          <div className="flex flex-wrap items-center gap-2"><span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${s.status === "published" ? "bg-emerald-50 text-emerald-800" : pending ? "bg-amber-50 text-amber-900" : "bg-brand-cloud text-brand-secondary"}`}>{s.status === "published" ? "Published" : s.status === "pending" ? "Awaiting CSC review" : s.status}</span>{revision?.status === "pending" ? <span className="w-fit rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">Changes Pending Approval</span> : revision?.status === "draft" ? <span className="w-fit rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-secondary">Draft changes saved</span> : revision?.status === "rejected" ? <span className="w-fit rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-800">Changes need an update</span> : null}</div>
          {revision?.status === "rejected" && revision.review_reason ? <p className="rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-900">Administrator feedback: {revision.review_reason}</p> : null}
          <div className="mt-1 flex flex-wrap gap-2">{s.status === "published" ? <Button variant="outline" size="sm" render={<Link href={`/directory/${s.slug}`} />}><ExternalLink className="size-4" /> View Startup</Button> : null}{s.status !== "archived" ? <Button variant="outline" size="sm" render={<Link href={`/profile/startups/${s.id}/edit`} />}><Pencil className="size-4" /> Edit Startup</Button> : null}</div>
        </div>
      </article>;
    })}</div> : <section className="rounded-2xl bg-white p-10 text-center ring-1 ring-brand-border"><span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-brand-purple text-brand-ink"><Rocket className="size-6" /></span><h2 className="mt-4 text-lg font-semibold text-brand-ink">No startups yet</h2><p className="mt-2 text-sm text-brand-muted">Add your first startup profile to get started.</p>{!full ? <Button className="mt-5 gap-2" render={<Link href="/profile/startups/new" />}><Plus className="size-4" /> Add your first startup</Button> : null}</section>}
    {decision && !decision.ownListing ? <section className="flex flex-col gap-4 rounded-2xl bg-white p-5 ring-1 ring-brand-border sm:p-6">
      <div><h2 className="font-semibold text-brand-ink">Your answers in the member survey</h2><p className="mt-1 text-sm leading-6 text-brand-secondary">{decision.choice === "yes" ? "You agreed that your card appears in the Founder Directory. You can change the text or remove the card." : "May we show your startup from the survey in the Founder Directory? Founders, investors and partners can then find you."}</p></div>
      <DirectoryDecision card={decision.card} choice={decision.choice} isMember={decision.isMember} />
    </section> : null}
  </div>;
}
