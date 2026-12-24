import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { adminServices } from "@/lib/admin/services";
import { authResponse } from "@/lib/auth/http";
import { membershipStatusMeta } from "@/lib/content/member-taxonomy";
import { csvDateTime, csvPhone, csvResponse, fileDate } from "@/lib/csv";

/** Every member with contact details and status. */
export async function GET() {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;
  const result = await adminServices.listMembers();
  if (!result.ok) return authResponse({ error: "The member list could not be loaded. Please try again." }, 503);

  await recordActivity(admin, "export.members", { type: "export", id: "csv" }, { records: result.data.length });
  return csvResponse(`CSC_Members_${fileDate()}.csv`, [
    ["Member Number", "Full Name", "Email", "WhatsApp", "Designation", "Startup", "Status", "Joined On (India Time)"],
    ...result.data.map((m) => [
      m.memberNumber || "Not issued",
      m.fullName,
      m.email,
      csvPhone(m.whatsapp),
      m.designation,
      m.startup,
      membershipStatusMeta[m.status]?.label ?? m.status,
      csvDateTime(m.joinedAt),
    ]),
  ]);
}
