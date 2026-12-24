import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { adminServices } from "@/lib/admin/services";
import { authResponse } from "@/lib/auth/http";
import { registrationStatusMeta } from "@/lib/content/member-taxonomy";
import { csvDateTime, csvResponse, fileDate } from "@/lib/csv";
import type { AttendanceStatus, PaymentStatus } from "@/types/member";

const PAYMENT: Record<PaymentStatus, string> = { not_required: "Free", paid: "Paid", pending: "Pending", refunded: "Refunded" };
const ATTENDANCE: Record<AttendanceStatus, string> = { checked_in: "Attended", no_show: "Did not attend", not_attended: "Not checked in" };

/** Every registration with its attendance, for all events. */
export async function GET() {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;
  const result = await adminServices.listRegistrations();
  if (!result.ok) return authResponse({ error: "The attendance list could not be loaded. Please try again." }, 503);

  await recordActivity(admin, "export.attendance", { type: "export", id: "csv" }, { records: result.data.length });
  return csvResponse(`CSC_Attendance_${fileDate()}.csv`, [
    ["Event", "Event Starts (India Time)", "Venue", "Registration Reference", "Attendee", "Registration Status", "Payment", "Attendance", "Registered On (India Time)"],
    ...result.data.map((row) => [
      row.eventTitle,
      csvDateTime(row.startsAt),
      row.venue ?? row.location,
      row.reference,
      row.memberName,
      registrationStatusMeta[row.status]?.label ?? row.status,
      PAYMENT[row.payment] ?? row.payment,
      ATTENDANCE[row.attendance] ?? row.attendance,
      csvDateTime(row.createdAt),
    ]),
  ]);
}
