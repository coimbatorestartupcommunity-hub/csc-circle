import { NextResponse } from "next/server";
import { z } from "zod";
import { getAdminContext, can } from "@/lib/admin/gate";
import { authResponse, isSafeOrigin, readAuthBody } from "@/lib/auth/http";
import { createAdminClient } from "@/lib/supabase/admin";

const schema = z.object({
  enabled: z.boolean(),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  const ctx = await getAdminContext();
  if (ctx.mode !== "live" || !can(ctx, "payments.verify")) {
    return authResponse({ error: "Unauthorized" }, 403);
  }
  if (!isSafeOrigin(request)) {
    return authResponse({ error: "Request origin could not be verified." }, 403);
  }
  const parsed = schema.safeParse(await readAuthBody(request));
  if (!parsed.success) return authResponse({ error: "Invalid package setting." }, 422);

  const { eventId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(eventId)) return authResponse({ error: "Not found" }, 404);
  const admin = createAdminClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = admin as unknown as { from: (table: string) => any };
  const { error } = await db
    .from("events")
    .update({
      include_financial_reporting_package: parsed.data.enabled,
      financial_reporting_package_paise: parsed.data.enabled ? 49900 : 0,
    })
    .eq("id", eventId);
  if (error) return authResponse({ error: "Could not update the package setting." }, 503);
  return NextResponse.json({ ok: true, enabled: parsed.data.enabled });
}
