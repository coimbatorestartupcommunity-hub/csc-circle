import { ChangePasswordForm } from "@/components/auth/change-password-form";
import Link from "next/link";
import { MemberPageHeader } from "@/components/member/member-page-header";
import { MemberSettingsForm } from "@/components/member/member-settings-form";
import { ContactBindingCard } from "@/components/member/contact-binding-card";
import { DpdpCompliancePanel } from "@/components/member/dpdp-compliance-panel";
import { EmptyState } from "@/components/common/empty-state";
import { Settings, ShieldCheck, CheckCircle2, Phone, Mail, KeyRound, LogOut, User } from "lucide-react";
import { getMemberContext } from "@/lib/services/member/context";
import { memberServices } from "@/lib/services/member/services";

export const metadata = { title: "Settings" };

export default async function MemberSettingsPage() {
  const ctx = await getMemberContext();
  const res = await memberServices.getProfile();

  if (!res.ok) {
    return (
      <>
        <MemberPageHeader title="Settings" />
        <EmptyState icon={Settings} title="Settings unavailable." description={res.error.message} />
      </>
    );
  }

  const profile = res.data;
  const isPhoneVerified = Boolean(
    (profile?.consent as Record<string, unknown> | undefined)?.phone_verified ||
    (profile as { phone_verified?: boolean | null } | null)?.phone_verified ||
    ctx.user?.user_metadata?.phone_verified
  );

  const isProvisionalEmail = Boolean(profile.email && profile.email.endsWith("@login.csc.internal"));
  const isEmailVerified = Boolean(!isProvisionalEmail && profile.email);

  return (
    <>
      <MemberPageHeader
        title="Settings & Account Center"
        description="Manage your verified dual login credentials, directory privacy, and security preferences."
      />

      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 min-w-0 max-w-full overflow-hidden">
        {/* Module 1: Unified Dual Identity & Contact Binding */}
        <ContactBindingCard
          initialPhone={profile.whatsapp}
          initialEmail={profile.email}
          isPhoneVerified={isPhoneVerified}
          isEmailVerified={isEmailVerified}
        />

        {/* Module 2: Account Overview & Directory Preferences */}
        <div className="grid items-stretch gap-5 lg:grid-cols-2 min-w-0">
          <section className="flex h-full flex-col justify-between rounded-2xl bg-brand-white p-5 sm:p-6 ring-1 ring-brand-border shadow-xs min-w-0">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-brand-border/60">
                <div className="flex items-center gap-2">
                  <User className="size-4 text-brand-accent shrink-0" />
                  <h2 className="text-sm font-bold text-brand-ink">Identity & Credentials Status</h2>
                </div>
                <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full ring-1 ring-emerald-600/20">
                  {isPhoneVerified && isEmailVerified ? "Dual-Verified" : "Active Member"}
                </span>
              </div>

              <dl className="mt-4 flex flex-col gap-3.5 text-xs sm:text-sm">
                {/* Mobile Number */}
                <div className="flex items-center justify-between gap-3 min-w-0">
                  <dt className="flex items-center gap-1.5 text-brand-muted shrink-0">
                    <Phone className="size-3.5 text-brand-muted" />
                    <span>WhatsApp Mobile</span>
                  </dt>
                  <dd className="flex items-center gap-2 font-medium text-brand-ink min-w-0 text-right">
                    <span className="font-mono text-xs truncate">
                      {profile.whatsapp ? `+91 ${profile.whatsapp.replace(/\D/g, "").slice(-10)}` : (profile as { phone?: string | null }).phone || "—"}
                    </span>
                    {isPhoneVerified ? (
                      <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-600/20">
                        <CheckCircle2 className="size-3 text-emerald-600" />
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-600/20">
                        Unverified
                      </span>
                    )}
                  </dd>
                </div>

                {/* Email Address */}
                <div className="flex items-center justify-between gap-3 border-t border-brand-border/60 pt-3 min-w-0">
                  <dt className="flex items-center gap-1.5 text-brand-muted shrink-0">
                    <Mail className="size-3.5 text-brand-muted" />
                    <span>Email ID</span>
                  </dt>
                  <dd className="flex items-center gap-2 min-w-0 text-right font-medium text-brand-ink">
                    <span className="min-w-0 truncate text-xs break-all">
                      {isProvisionalEmail ? "Not linked yet" : profile.email || "—"}
                    </span>
                    {isEmailVerified ? (
                      <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-600/20">
                        <CheckCircle2 className="size-3 text-emerald-600" />
                        Verified
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-600/20">
                        Unlinked
                      </span>
                    )}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-6 border-t border-brand-border/60 mt-6">
              <Link
                href="/profile/account"
                prefetch={true}
                className="inline-flex h-9 items-center justify-center rounded-lg border border-brand-border bg-white px-3.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-cloud"
              >
                Edit Public Profile
              </Link>
              <a
                href="#security"
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-brand-border bg-white px-3.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-cloud"
              >
                <KeyRound className="size-3.5 text-brand-accent" />
                Change Password
              </a>
              <form action="/auth/signout" method="post" className="ml-auto">
                <button
                  type="submit"
                  className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50/50 px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                >
                  <LogOut className="size-3.5" />
                  Sign out
                </button>
              </form>
            </div>
          </section>

          <MemberSettingsForm key={profile.id} profile={profile} isDemo={ctx.mode === "preview"} />
        </div>

        {/* Module 3: Security & Password Management */}
        <div id="security" className="scroll-mt-6 min-w-0">
          {ctx.mode === "live" ? <ChangePasswordForm /> : null}
        </div>

        {/* Module 4: Sovereign Data Protection (DPDP Act 2023) */}
        <div className="min-w-0">
          <DpdpCompliancePanel
            email={profile.email}
            fullName={profile.fullName}
            memberNumber={profile.membership?.memberNumber}
          />
        </div>
      </div>
    </>
  );
}
