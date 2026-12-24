import { Check, LockKeyhole } from "lucide-react";
import { mayOpen, navGroups } from "@/components/admin/admin-nav";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { TeamGroupCard } from "@/components/admin/team-group-card";
import { can, requireAdminPagePermission } from "@/lib/admin/gate";
import { teamGroupLink } from "@/lib/admin/team-group";
import {
  ALL_PERMISSIONS,
  RESERVED_PERMISSIONS,
  SUPER_ADMIN,
  roleDescriptions,
  roleHasPermission,
  roleLabels,
  permissionLabels,
  rolePermissions,
  type AdminRole,
} from "@/lib/admin/permissions";
import { siteConfig } from "@/lib/content/site";

export const metadata = { title: "Settings" };

const roles = Object.keys(rolePermissions) as AdminRole[];

/** Every admin page with the roles that can open it, taken from the menu itself. */
const pageAccess = navGroups.flatMap((group) =>
  group.items.map((item) => ({
    page: item.label,
    group: group.heading,
    roles: roles.filter((role) => mayOpen(item, (permission) => roleHasPermission(role, permission))).map((role) => roleLabels[role]).join(", "),
  })),
);

export default async function AdminSettingsPage() {
  const ctx = await requireAdminPagePermission("settings.read");
  const groupLink = ctx.mode === "live" ? await teamGroupLink() : null;

  return (
    <>
      <AdminPageHeader
        title="Settings"
        description={can(ctx, "roles.manage") ? "Contact details of the community, and what each administrator role may do." : "Contact details of the community, and what you may do in the admin area."}
        isDemo={ctx.mode === "preview"}
      />

      <div className="flex flex-col gap-6">
        <section className="flex flex-col gap-4 rounded-2xl bg-brand-white p-6 ring-1 ring-brand-border">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-brand-ink">Organisation Details</h2>
          </div>
          <dl className="grid gap-3 sm:grid-cols-2 text-sm">
            <Field label="Name" value={siteConfig.legalName} />
            <Field label="Established" value={String(siteConfig.established)} />
            <Field label="General & Membership" value={siteConfig.social.email} mono />
            <Field label="Events, Passes & Support" value={siteConfig.social.adminEmail} mono />
            <Field label="Website & Technology" value={siteConfig.technologyPartner.email} mono />
            <Field label="Official Technology Partner" value="Logic Intelligence Technologies" />
            <Field label="Location" value={`${siteConfig.city}, ${siteConfig.region}, India`} />
            <Field label="Member ID Format" value="CSC-2026-000001" mono />
            <Field label="Time Zone" value="India Standard Time (Asia/Kolkata)" />
          </dl>
        </section>

        <TeamGroupCard link={groupLink} canEdit={can(ctx, "settings.manage")} />

        {can(ctx, "roles.manage") ? (
          <>
            <section className="flex flex-col gap-3 rounded-2xl bg-brand-white p-6 ring-1 ring-brand-border">
              <h2 className="text-sm font-semibold text-brand-ink">What each role may do</h2>
              <p className="max-w-prose text-sm leading-relaxed text-brand-secondary">
                Full access belongs to one account: {SUPER_ADMIN.name}, {SUPER_ADMIN.title}. The last six rows are reserved for him. {roleLabels.admin} is the role for team members.
              </p>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-brand-border align-bottom">
                      <th className="px-3 py-2 text-left text-xs font-semibold text-brand-muted">Permission</th>
                      {roles.map((r) => (
                        <th key={r} title={roleDescriptions[r]} className="w-20 px-1.5 py-2 text-center text-[11px] leading-tight font-semibold text-brand-muted">{roleLabels[r]}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ALL_PERMISSIONS.map((p) => {
                      const reserved = (RESERVED_PERMISSIONS as string[]).includes(p);
                      return (
                        <tr key={p} className={`border-b border-brand-border/60 last:border-0 ${reserved ? "bg-brand-cloud/60" : ""}`}>
                          <td className="px-3 py-2 text-brand-ink"><span className="flex items-start gap-2">{reserved ? <LockKeyhole className="mt-0.5 size-3.5 shrink-0 text-brand-muted" aria-hidden /> : null}{permissionLabels[p]}</span></td>
                          {roles.map((r) => (
                            <td key={r} className="px-1.5 py-2 text-center">
                              {roleHasPermission(r, p) ? <Check className="mx-auto size-4 text-green-600" aria-label="Yes" /> : <span className="text-brand-border" aria-label="No">–</span>}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-brand-muted">
                The server and the database check every permission themselves, whatever the page shows.
              </p>
            </section>

            <section className="flex flex-col gap-3 rounded-2xl bg-brand-white p-6 ring-1 ring-brand-border">
              <h2 className="text-sm font-semibold text-brand-ink">Who can open which page</h2>
              <p className="text-sm leading-relaxed text-brand-secondary">The Super Admin can open everything. Roles are given on the Roles &amp; Permissions page.</p>
              <dl className="grid gap-x-8 md:grid-cols-2">
                {pageAccess.map((row) => (
                  <div key={row.page} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 border-b border-brand-border/60 py-2.5 text-sm">
                    <dt className="font-medium text-brand-ink">{row.page}<span className="block text-xs font-normal text-brand-muted">{row.group}</span></dt>
                    <dd className="text-brand-secondary">{row.roles}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </>
        ) : (
          <section className="flex flex-col gap-5 rounded-2xl bg-brand-white p-6 ring-1 ring-brand-border">
            <div>
              <h2 className="text-sm font-semibold text-brand-ink">Your access</h2>
              <p className="mt-1 text-sm leading-relaxed text-brand-secondary">Your role: <strong className="font-semibold text-brand-ink">{ctx.roles.map((role) => roleLabels[role]).join(", ")}</strong></p>
            </div>
            <ul className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {ALL_PERMISSIONS.filter((p) => can(ctx, p)).map((p) => <li key={p} className="flex items-start gap-2 text-sm text-brand-ink"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />{permissionLabels[p]}</li>)}
            </ul>
            <div className="border-t border-brand-border pt-5">
              <h3 className="text-sm font-semibold text-brand-ink">Reserved for {SUPER_ADMIN.name}</h3>
              <p className="mt-1 text-sm leading-relaxed text-brand-secondary">{SUPER_ADMIN.title} of the Coimbatore Startup Community. Please ask him when you need one of these.</p>
              <ul className="mt-3 grid gap-x-8 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {RESERVED_PERMISSIONS.map((p) => <li key={p} className="flex items-start gap-2 text-sm text-brand-secondary"><LockKeyhole className="mt-0.5 size-4 shrink-0 text-brand-muted" aria-hidden />{permissionLabels[p]}</li>)}
              </ul>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs tracking-wide text-brand-muted uppercase">{label}</dt>
      <dd className={`break-words ${mono ? "font-mono text-xs text-brand-ink" : "text-brand-ink"}`}>{value}</dd>
    </div>
  );
}
