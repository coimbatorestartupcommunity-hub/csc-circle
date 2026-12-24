import { NextResponse } from "next/server";
import { z } from "zod";
import { authResponse, readAuthBody } from "@/lib/auth/http";
import { auditFinance, financeAccess } from "@/lib/finance/finance-api";

const schema = z.object({ enabled: z.boolean() });

export async function PATCH(request: Request, { params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const access = await financeAccess(request, eventId, { reserved: "finance.close" });
  if (access.response) return access.response;
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Invalid package setting." }, 422);

  const { error } = await access.db
    .from("events")
    .update({
      include_financial_reporting_package: parsed.data.enabled,
      financial_reporting_package_paise: parsed.data.enabled ? 49900 : 0,
    })
    .eq("id", eventId);
  if (error) return authResponse({ error: "Could not update the package setting." }, 503);
  await auditFinance(access, "event.finance.settings_updated", eventId, { reportingPackage: parsed.data.enabled });
  return NextResponse.json({ ok: true, enabled: parsed.data.enabled });
}
