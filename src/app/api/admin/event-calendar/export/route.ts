import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { authResponse } from "@/lib/auth/http";
import { eventCalendarPdf } from "@/lib/event-plan/pdf";
import { listPlans } from "@/lib/event-plan/store";
import { pdfDownload } from "@/lib/pdf/download";

/** The plan of one year as a PDF to print and work with. */
export async function GET(request: Request) {
  const { admin, refusal } = await reservedAccess("data.export");
  if (refusal) return refusal;
  const year = Number(new URL(request.url).searchParams.get("year"));
  if (!Number.isInteger(year) || year < 2026 || year > 2100) return authResponse({ error: "Choose a year." }, 422);
  try {
    const plans = (await listPlans()).filter((plan) => new Date(Date.parse(plan.startsAt) + 330 * 60_000).getUTCFullYear() === year);
    if (!plans.length) return authResponse({ error: "There is no event in this year yet." }, 404);
    const pdf = await eventCalendarPdf(year, plans);
    await recordActivity(admin, "export.event_plan", { type: "export", id: "pdf" }, { records: plans.length });
    return pdfDownload(pdf, `CSC_Event_Calendar_${year}`);
  } catch (error) {
    console.error("[event-calendar] export", error instanceof Error ? error.message : "unknown error");
    return authResponse({ error: "The PDF could not be created. Please try again." }, 503);
  }
}
