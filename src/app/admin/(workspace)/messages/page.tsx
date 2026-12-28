import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ContactMessages } from "@/components/admin/contact-messages";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import { loadContactMessages } from "@/lib/services/contact-messages";

export const metadata = { title: "Contact Messages" };

/** The messages sent with the form on the contact page. */
export default async function AdminMessagesPage() {
  const context = await requireAdminPagePermission("consultations.manage");
  const live = context.mode === "live";
  const messages = live
    ? await loadContactMessages().catch((error: unknown) => {
        console.error("[admin/messages]", error instanceof Error ? error.message : "unknown error");
        return null;
      })
    : [];
  return (
    <>
      <AdminPageHeader title="Contact Messages" description="Messages sent with the form on the contact page. Answer them, then mark them as answered." isDemo={!live} />
      {messages
        ? <ContactMessages messages={messages} />
        : <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">The messages could not be loaded. Please reload the page.</p>}
    </>
  );
}
