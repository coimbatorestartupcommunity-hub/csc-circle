import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAdminContext, can } from "@/lib/admin/gate";
import { recordActivity, reservedAccess } from "@/lib/admin/reserved-access";
import { isSafeOrigin } from "@/lib/auth/http";
import { getAuthUser } from "@/lib/supabase/server";
import { csvDateTime, csvResponse, fileDate } from "@/lib/csv";
import { clientIp } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { WHATSAPP_SENDING_ENABLED } from "@/lib/whatsapp/sending";
import {
  getWhatsAppLockConfig,
  setWhatsAppLockConfig,
  getWebsiteMaintenanceConfig,
  setWebsiteMaintenanceConfig,
  getSubsystemMaintenanceConfig,
  setSubsystemMaintenanceConfig,
  getScheduledDowntimeConfig,
  setScheduledDowntimeConfig,
  getMaintenanceAuditLogs,
  recordMaintenanceAuditLog as saveMaintenanceHistory,
  type SubsystemKey,
  type SubsystemStatus,
} from "@/lib/services/system-settings";

export async function GET() {
  const ctx = await getAdminContext();
  if (ctx.mode !== "preview" && !can(ctx, "settings.read")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const [whatsappLock, websiteMaintenance, subsystems, scheduledDowntime, auditLogs] = await Promise.all([
    getWhatsAppLockConfig(),
    getWebsiteMaintenanceConfig(),
    getSubsystemMaintenanceConfig(),
    getScheduledDowntimeConfig(),
    getMaintenanceAuditLogs(),
  ]);

  return NextResponse.json({
    whatsappLock,
    websiteMaintenance,
    subsystems,
    scheduledDowntime,
    auditLogs,
  });
}

export async function POST(request: Request) {
  if (!isSafeOrigin(request)) return NextResponse.json({ error: "Permission denied." }, { status: 403 });
  const { admin, refusal } = await reservedAccess("settings.manage");
  if (refusal) return refusal;

  const user = await getAuthUser();
  const ip = clientIp(request);
  const adminName = admin.displayName || (user?.user_metadata?.name as string) || "Administrator";
  const adminEmail = user?.email ?? "";
  /** Every change goes into the history on this page and into the activity log. */
  const recordMaintenanceAuditLog = async (entry: Parameters<typeof saveMaintenanceHistory>[0]) => {
    await Promise.all([
      saveMaintenanceHistory(entry),
      recordActivity(admin, "settings.changed", { type: "setting", id: entry.subsystem ?? entry.action }, { change: entry.action, details: entry.details }),
    ]);
  };

  try {
    const body = await request.json();
    const action = body?.action;

    // Action 1: Toggle WhatsApp Gateway Lock
    if (action === "update_whatsapp_lock") {
      const { locked, unlockEpochMs, reason, tamilReason } = body;
      const updated = await setWhatsAppLockConfig({
        locked: Boolean(locked),
        unlockEpochMs: typeof unlockEpochMs === "number" ? unlockEpochMs : Date.now() + 24 * 60 * 60 * 1000,
        reason: typeof reason === "string" ? reason : undefined,
        tamilReason: typeof tamilReason === "string" ? tamilReason : undefined,
        updatedBy: adminName,
      });

      await recordMaintenanceAuditLog({
        action: locked ? "Engage WhatsApp Lock" : "Release WhatsApp Lock",
        subsystem: "WhatsApp Gateway",
        adminName,
        adminEmail,
        ip,
        details: locked
          ? `WhatsApp paused until ${new Date(updated.unlockEpochMs).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST. Reason: ${reason || "Maintenance"}`
          : "WhatsApp turned on again.",
      });

      // Notify Leadership Team WhatsApp Group
      const { dispatchTeamWhatsAppAlert } = await import("@/lib/services/team-alerts");
      void dispatchTeamWhatsAppAlert({
        type: "system_maintenance",
        title: locked ? "WhatsApp Service Locked (Maintenance)" : "WhatsApp Service Unlocked",
        fields: {
          "Status": locked ? "Paused" : "On",
          "Reason": reason || (locked ? "Maintenance" : "Turned on by an administrator"),
          "Updated By": adminName,
          "Target Auto-Resume": new Date(updated.unlockEpochMs).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
        },
        actionUrl: "https://csc.logicintelligencetechnologies.in/admin/maintenance",
      }).catch((err) => console.warn("[maintenance-alert] team alert error:", err));

      return NextResponse.json({ ok: true, whatsappLock: updated });
    }

    // Action 2: Toggle Website Global Maintenance
    if (action === "update_website_maintenance") {
      const { enabled, unlockEpochMs, title, message, tamilTitle, tamilMessage, contactEmail, allowAdminBypass } = body;
      const updated = await setWebsiteMaintenanceConfig({
        enabled: Boolean(enabled),
        unlockEpochMs: typeof unlockEpochMs === "number" ? unlockEpochMs : null,
        title: typeof title === "string" ? title : undefined,
        message: typeof message === "string" ? message : undefined,
        tamilTitle: typeof tamilTitle === "string" ? tamilTitle : undefined,
        tamilMessage: typeof tamilMessage === "string" ? tamilMessage : undefined,
        contactEmail: typeof contactEmail === "string" ? contactEmail : undefined,
        allowAdminBypass: allowAdminBypass !== undefined ? Boolean(allowAdminBypass) : true,
        updatedBy: adminName,
      });

      await recordMaintenanceAuditLog({
        action: enabled ? "Enable Website Maintenance" : "Disable Website Maintenance",
        subsystem: "Global Platform",
        adminName,
        adminEmail,
        ip,
        details: enabled
          ? `Website maintenance screen enabled. Target return: ${unlockEpochMs ? new Date(unlockEpochMs).toISOString() : "Manual Toggle"}`
          : "Website maintenance screen disabled. Platform publicly live for all visitors.",
      });

      return NextResponse.json({ ok: true, websiteMaintenance: updated });
    }

    // Action 3: Granular Subsystem Kill-Switches (Feature 1)
    if (action === "update_subsystems") {
      const updates = body?.updates as Partial<Record<SubsystemKey, Partial<SubsystemStatus>>>;
      if (!updates || typeof updates !== "object") {
        return NextResponse.json({ error: "Missing subsystem updates" }, { status: 400 });
      }

      const updated = await setSubsystemMaintenanceConfig(updates, { name: adminName, email: adminEmail });

      const changedKeys = Object.keys(updates) as SubsystemKey[];
      for (const k of changedKeys) {
        const item = updates[k];
        await recordMaintenanceAuditLog({
          action: item?.paused ? `Pause Subsystem: ${k}` : `Resume Subsystem: ${k}`,
          subsystem: k,
          adminName,
          adminEmail,
          ip,
          details: item?.paused
            ? `Subsystem paused. Reason: ${item.reason || "Selective maintenance"}`
            : "Subsystem resumed to normal operational status.",
        });
      }

      return NextResponse.json({ ok: true, subsystems: updated });
    }

    // Action 4: Scheduled Downtime Planner (Feature 3)
    if (action === "update_scheduled_downtime") {
      const { scheduled, startEpochMs, endEpochMs, showNotice24h, title, tamilTitle, message, tamilMessage } = body;
      const validTime = (value: unknown) => typeof value === "number" && !Number.isNaN(new Date(value).getTime());
      if (scheduled && (!validTime(startEpochMs) || !validTime(endEpochMs) || endEpochMs <= startEpochMs)) {
        return NextResponse.json({ error: "Choose a start time and a later end time." }, { status: 400 });
      }
      const updated = await setScheduledDowntimeConfig({
        scheduled: Boolean(scheduled),
        startEpochMs: typeof startEpochMs === "number" ? startEpochMs : null,
        endEpochMs: typeof endEpochMs === "number" ? endEpochMs : null,
        showNotice24h: showNotice24h !== undefined ? Boolean(showNotice24h) : true,
        title: typeof title === "string" ? title : undefined,
        tamilTitle: typeof tamilTitle === "string" ? tamilTitle : undefined,
        message: typeof message === "string" ? message : undefined,
        tamilMessage: typeof tamilMessage === "string" ? tamilMessage : undefined,
        updatedBy: adminName,
      });

      await recordMaintenanceAuditLog({
        action: scheduled ? "Schedule Downtime Window" : "Cancel Scheduled Downtime",
        subsystem: "Downtime Planner",
        adminName,
        adminEmail,
        ip,
        details: scheduled
          ? `Maintenance planned from ${new Date(startEpochMs).toISOString()} to ${new Date(endEpochMs).toISOString()}`
          : "Scheduled maintenance window was cancelled.",
      });

      return NextResponse.json({ ok: true, scheduledDowntime: updated });
    }

    // Action 5: Emergency Cache Purge (Feature 4)
    if (action === "purge_cache") {
      const pathsToRevalidate = ["/", "/events", "/directory", "/about", "/updates", "/membership"];
      for (const path of pathsToRevalidate) {
        try {
          revalidatePath(path);
        } catch {}
      }

      await recordMaintenanceAuditLog({
        action: "Purge Edge ISR Cache",
        subsystem: "Next.js Edge Caching",
        adminName,
        adminEmail,
        ip,
        details: `Purged static ISR caches across ${pathsToRevalidate.join(", ")}`,
      });

      return NextResponse.json({
        ok: true,
        purgedPaths: pathsToRevalidate,
        message: "Successfully purged Next.js ISR edge caches across all core landing and public directory routes.",
      });
    }

    // Action 6: Flush Rate Limits (Feature 4)
    if (action === "flush_rate_limits") {
      const { count, error } = await createAdminClient()
        .from("distributed_rate_limits" as never)
        .delete({ count: "exact" })
        .neq("key", "");
      if (error) throw new Error("Rate limits could not be cleared. Please try again.");
      const cleared = count ?? 0;

      await recordMaintenanceAuditLog({
        action: "Flush Rate Limits",
        subsystem: "Rate Limiter",
        adminName,
        adminEmail,
        ip,
        details: `Cleared ${cleared} rate limit counter(s).`,
      });

      return NextResponse.json({
        ok: true,
        message: `Cleared ${cleared} rate limit counter(s).`,
      });
    }

    // Action 7: Export Audit Logs CSV (Feature 5)
    if (action === "export_audit_csv") {
      const logs = await getMaintenanceAuditLogs();
      await recordActivity(admin, "export.maintenance_history", { type: "export", id: "csv" }, { records: logs.length });
      return csvResponse(`CSC_Maintenance_History_${fileDate()}.csv`, [
        ["When (India Time)", "Name", "Email", "Action", "Service", "IP Address", "Details"],
        ...logs.map((l) => [csvDateTime(l.timestamp), l.adminName, l.adminEmail, l.action, l.subsystem, l.ip, l.details]),
      ]);
    }

    // Action 8: Live Test Broadcast to Leadership Team WhatsApp Group
    if (action === "test_team_alert") {
      if (!WHATSAPP_SENDING_ENABLED) {
        return NextResponse.json({ error: "WhatsApp sending is switched off, so no test message was sent." }, { status: 503 });
      }
      const { dispatchTeamWhatsAppAlert } = await import("@/lib/services/team-alerts");
      const alertRes = await dispatchTeamWhatsAppAlert({
        type: "test_broadcast",
        title: "Admin Maintenance Telemetry Ping",
        fields: {
          "Dispatched By": adminName,
          "Admin Email": adminEmail,
          "Client IP": ip,
          "Timestamp": new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
        },
        actionUrl: "https://csc.logicintelligencetechnologies.in/admin/maintenance",
      });

      await recordMaintenanceAuditLog({
        action: "Test Alert to Administrators",
        subsystem: "WhatsApp Alerts",
        adminName,
        adminEmail,
        ip,
        details: alertRes.success ? "WhatsApp accepted the test alert to the administrators." : `The test alert was not sent: ${alertRes.error || "unknown reason"}`,
      });
      if (!alertRes.success) return NextResponse.json({ error: `The test alert was not sent. ${alertRes.error || ""}`.trim() }, { status: 502 });

      return NextResponse.json({
        ok: true,
        message: "Test alert sent to the administrators on WhatsApp.",
        alertRes,
      });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to execute maintenance operation" },
      { status: 500 }
    );
  }
}
