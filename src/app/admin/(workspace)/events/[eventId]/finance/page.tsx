import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { EventFinanceCard } from "@/components/admin/payments/event-finance-panel";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { loadEventFinance, toFinancePanelEvent } from "@/lib/finance/event-report";

export const metadata = { title: "Event finance" };
export const instant = false;

export default async function EventFinancePage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  await requireAdminPagePermission("payments.verify");
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return <p className="text-brand-muted">Event not found.</p>;

  const finance = await loadEventFinance(eventId).catch((err) => {
    console.error("[admin/finance] load failed:", err);
    return undefined;
  });
  if (finance === undefined) return <p className="text-brand-muted">Could not load the finances right now. Please try again.</p>;
  if (finance === null) return <p className="text-brand-muted">Event not found.</p>;

  return (
    <div className="space-y-6">
      <Link href={`/admin/events/${eventId}/registrations`} className="inline-flex items-center gap-2 text-xs font-semibold text-brand-muted hover:text-brand-ink">
        <ArrowLeft className="size-4" /> Back to registrations
      </Link>
      <AdminPageHeader title="Event finance" description="Collections, expenses, the equal split between organizations, and the report PDFs." />
      <EventFinanceCard event={toFinancePanelEvent(finance)} canEdit startOpen />
    </div>
  );
}
