"use client";

import * as React from "react";
import {
  ShieldCheck,
  CheckCircle2,
  Zap,
  PieChart,
} from "lucide-react";

interface MemberVisualAnalyticsProps {
  profileCompletion: number;
  totalPasses: number;
  upcomingEvents: number;
  consultationsCount: number;
  reviewsCount: number;
  hasPublishedStartup: boolean;
  isPhoneVerified: boolean;
  isEmailVerified: boolean;
}

export function MemberVisualAnalytics({
  profileCompletion,
  totalPasses,
  upcomingEvents,
  consultationsCount,
  reviewsCount,
  hasPublishedStartup,
  isPhoneVerified,
  isEmailVerified,
}: MemberVisualAnalyticsProps) {
  // Readiness checklist scores
  const readinessItems = [
    {
      label: "Profile Data & Portrait",
      score: profileCompletion,
      isComplete: profileCompletion >= 100,
      note: profileCompletion >= 100 ? "Complete & Published" : `${profileCompletion}% Completed`,
    },
    {
      label: "WhatsApp Mobile Verified",
      score: isPhoneVerified ? 100 : 0,
      isComplete: isPhoneVerified,
      note: isPhoneVerified ? "Verified" : "Pending WhatsApp OTP",
    },
    {
      label: "Email ID Multi-Channel",
      score: isEmailVerified ? 100 : 0,
      isComplete: isEmailVerified,
      note: isEmailVerified ? "Unified Account Active" : "Action Needed in Settings",
    },
    {
      label: "Apple & Google Wallet Ready",
      score: totalPasses > 0 ? 100 : 0,
      isComplete: totalPasses > 0,
      note: totalPasses > 0 ? "Passes Downloadable" : "Available on Event RSVP",
    },
    {
      label: "Founder Directory Listing",
      score: hasPublishedStartup ? 100 : 0,
      isComplete: hasPublishedStartup,
      note: hasPublishedStartup ? "Live in Directory" : "Submit Startup Profile",
    },
  ];

  const overallEcosystemScore = Math.round(
    readinessItems.reduce((acc, curr) => acc + curr.score, 0) / readinessItems.length
  );

  // Portfolio Distribution
  const totalActivities = totalPasses + upcomingEvents + consultationsCount + reviewsCount + (hasPublishedStartup ? 1 : 0);
  const share = (n: number) => (totalActivities > 0 ? Math.round((n / totalActivities) * 100) : 0);
  const passPercent = share(totalPasses + upcomingEvents);
  const consultPercent = share(consultationsCount);
  const reviewPercent = share(reviewsCount);
  const startupPercent = share(hasPublishedStartup ? 1 : 0);

  return (
    <section className="mt-8 flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-brand-border/60 pb-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-brand-accent">
            Your activity
          </span>
          <h2 className="text-lg font-bold text-brand-ink">
            Profile Readiness &amp; Engagement
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
            <Zap className="size-3.5 text-emerald-600" /> Profile readiness: {overallEcosystemScore}%
          </span>
        </div>
      </div>

      <div className="grid gap-6">
        {/* Chart 2: Ecosystem Readiness Checklist */}
        <div className="flex flex-col justify-between rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs ring-1 ring-brand-border/60">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex size-9 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
                  <ShieldCheck className="size-5" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-brand-ink">Ecosystem Readiness Matrix</h3>
                  <p className="text-xs text-brand-secondary">Digital ID, WhatsApp sync, and multi-channel credentials</p>
                </div>
              </div>
              <span className="rounded-full bg-brand-cloud px-2.5 py-0.5 text-xs font-bold text-brand-ink">
                {readinessItems.filter((i) => i.isComplete).length} / {readinessItems.length} Verified
              </span>
            </div>

            <div className="mt-5 flex flex-col gap-3.5">
              {readinessItems.map((item) => (
                <div key={item.label} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-brand-ink flex items-center gap-1.5">
                      {item.isComplete ? (
                        <CheckCircle2 className="size-3.5 text-emerald-600" />
                      ) : (
                        <span className="size-3.5 rounded-full border border-brand-muted/60" />
                      )}
                      {item.label}
                    </span>
                    <span className={`text-[11px] font-medium ${item.isComplete ? "text-emerald-700 font-semibold" : "text-amber-700"}`}>
                      {item.note}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-brand-cloud">
                    <div
                      style={{ width: `${item.score}%` }}
                      className={`h-full rounded-full transition-all duration-500 ${
                        item.isComplete ? "bg-emerald-600" : "bg-amber-500"
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 border-t border-brand-border/60 pt-3 text-xs text-brand-secondary flex items-center justify-between">
            <span>Complete each item to reach 100%</span>
            
          </div>
        </div>
      </div>

      {/* Chart 3: Founder Portfolio Distribution Bar */}
      <div className="rounded-3xl border border-brand-border bg-brand-white p-6 shadow-xs ring-1 ring-brand-border/60">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-brand-border/60 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <PieChart className="size-4" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-brand-ink">Founder Engagement Portfolio Distribution</h3>
              <p className="text-xs text-brand-secondary">Your passes, sessions, startup listing and reviews</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-brand-muted">
            Total Engagements: {totalActivities} Actions
          </span>
        </div>

        {/* Multi-segmented Progress Bar */}
        <div className="mt-4 flex h-3.5 w-full overflow-hidden rounded-full bg-brand-cloud gap-1 p-0.5">
          <div style={{ width: `${passPercent}%` }} className="h-full rounded-full bg-emerald-500" title="Event Passes" />
          <div style={{ width: `${consultPercent}%` }} className="h-full rounded-full bg-purple-500" title="Mentorship" />
          <div style={{ width: `${startupPercent}%` }} className="h-full rounded-full bg-blue-500" title="Ventures" />
          <div style={{ width: `${reviewPercent}%` }} className="h-full rounded-full bg-amber-500" title="Reviews" />
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full bg-emerald-500" />
            <div>
              <span className="block font-semibold text-brand-ink">Event Passes ({passPercent}%)</span>
              <span className="text-[11px] text-brand-muted">{totalPasses + upcomingEvents} passes</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full bg-purple-500" />
            <div>
              <span className="block font-semibold text-brand-ink">Mentorship ({consultPercent}%)</span>
              <span className="text-[11px] text-brand-muted">{consultationsCount} sessions</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full bg-blue-500" />
            <div>
              <span className="block font-semibold text-brand-ink">Directory ({startupPercent}%)</span>
              <span className="text-[11px] text-brand-muted">{hasPublishedStartup ? "1 active" : "0 active"}</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="size-2.5 rounded-full bg-amber-500" />
            <div>
              <span className="block font-semibold text-brand-ink">Reviews ({reviewPercent}%)</span>
              <span className="text-[11px] text-brand-muted">{reviewsCount} reviews</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
