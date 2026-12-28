import { Star } from "lucide-react";
import { MemberReviewForm } from "@/components/member/member-review-form";
import { StatusBadge } from "@/components/member/status-badge";
import { RatingStars } from "@/components/testimonials/rating-stars";
import { getMemberContext } from "@/lib/services/member/context";
import { memberServices } from "@/lib/services/member/services";
import { dataOrNull } from "@/types/member";
import { reviewModerationMeta } from "@/lib/content/member-taxonomy";
import { formatEventDate } from "@/lib/format";
import { myActivities } from "@/lib/services/member/activities";

export const metadata = { title: "Reviews" };

export default async function MemberReviewsPage() {
  const ctx = await getMemberContext();
  const userId = ctx.user?.id;
  const isLive = ctx.mode === "live" && Boolean(userId);
  // Bookings made before the first sign-in are added to the account here, so the event can be rated.
  if (isLive) await memberServices.listRegistrations();

  const [res, activities] = await Promise.all([memberServices.listReviews(), isLive ? myActivities() : []]);
  const reviews = dataOrNull(res) ?? [];
  const hasGeneral = reviews.some((r) => r.kind === "general");
  // Only events and collaborations in which this member took part.
  const open = activities.filter((activity) => !activity.reviewed);

  return (
    <>
      <header className="mb-6 flex flex-col items-center gap-2 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-brand-ink">My ratings &amp; reviews</h1>
        <p className="text-sm text-brand-muted">Share and manage your CSC community review.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        {open.map((item) => (
          <div key={item.id} id={`${item.kind}-${item.id}`} className="scroll-mt-28">
            <MemberReviewForm isDemo={false} title={item.title} {...(item.kind === "event" ? { eventId: item.id } : { collaborationId: item.id })} />
          </div>
        ))}
        <section className="flex flex-col gap-4">
          <h2 className="text-center text-sm font-semibold tracking-wide text-brand-muted uppercase">
            Your reviews
          </h2>
          {reviews.length > 0 ? (
            <ul className="flex flex-col gap-4">
              {reviews.map((r) => {
                const meta = reviewModerationMeta[r.moderation];
                const activityTitle =
                  r.kind === "event"
                    ? r.eventTitle ? `Event · ${r.eventTitle}` : "Event Review"
                    : r.kind === "collaboration"
                    ? r.collaborationTitle ? `Collaboration · ${r.collaborationTitle}` : "Collaboration Review"
                    : "CSC Community Review";
                return (
                  <li
                    key={r.id}
                    className="flex flex-col gap-3 rounded-3xl bg-brand-white p-6 shadow-sm ring-1 ring-brand-border sm:p-7"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-brand-cloud px-3 py-1 text-xs font-semibold text-brand-secondary">
                        {activityTitle}
                      </span>
                      <StatusBadge label={meta.label} tone={meta.tone} />
                    </div>
                    <blockquote className="my-1 font-serif text-lg leading-relaxed text-brand-ink">
                      “{r.review}”
                    </blockquote>
                    <div className="flex items-center justify-between gap-2 border-t border-brand-border pt-3">
                      <RatingStars rating={r.rating} size="sm" />
                      <span className="text-xs text-brand-muted">
                        {formatEventDate(r.createdAt)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-brand-border bg-brand-cloud/60 p-8 text-center">
              <Star className="size-6 text-brand-accent" aria-hidden />
              <p className="text-sm text-brand-muted">
                You haven&apos;t written a review yet.
              </p>
            </div>
          )}
        </section>

        {!hasGeneral ? (
          <MemberReviewForm isDemo={ctx.mode === "preview"} />
        ) : (
          <div className="rounded-2xl bg-brand-cloud p-6 text-sm text-brand-secondary ring-1 ring-brand-border">
            Your current community review and moderation status are shown above. A member may maintain one general CSC review.
          </div>
        )}
      </div>
    </>
  );
}
