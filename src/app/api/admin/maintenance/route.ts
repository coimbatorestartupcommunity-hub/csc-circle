import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAdminContext, can } from "@/lib/admin/gate";
import { getAuthUser } from "@/lib/supabase/server";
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
  recordMaintenanceAuditLog,
  type SubsystemKey,
  type SubsystemStatus,
} from "@/lib/services/system-settings";

export async function GET() {
  const ctx = await getAdminContext();
  if (ctx.mode !== "preview" && !can(ctx, "settings.manage")) {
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
  const ctx = await getAdminContext();
  if (ctx.mode !== "preview" && !can(ctx, "settings.manage")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 403 });
  }

  const [user, ip] = await Promise.all([getAuthUser(), Promise.resolve(clientIp(request))]);
  const adminName = ctx.displayName || (user?.user_metadata?.name as string) || "Administrator";
  const adminEmail = user?.email || "coimbatorestartupcommunity@gmail.com";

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
          ? `Lock engaged with 24h safety limit. Reason: ${reason || "Anti-Ban Protection"}`
          : "Emergency override engaged: WhatsApp Gateway unlocked for outbound messages.",
      });

      // Notify Leadership Team WhatsApp Group
      const { dispatchTeamWhatsAppAlert } = await import("@/lib/services/team-alerts");
      void dispatchTeamWhatsAppAlert({
        type: "system_maintenance",
        title: locked ? "WhatsApp Service Locked (Maintenance)" : "WhatsApp Service Unlocked",
        fields: {
          "Status": locked ? "LOCKED (Anti-Ban Guard Active)" : "UNLOCKED (Live Delivery Resumed)",
          "Reason": reason || (locked ? "Anti-Ban Safety Cooldown" : "Manual Admin Override"),
          "Updated By": adminName,
          "Target Auto-Resume": new Date(updated.unlockEpochMs).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" }),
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
      const csvHeader = "ID,Timestamp,Admin Name,Admin Email,Action,Subsystem,IP,Details\n";
      const csvRows = logs
        .map((l) =>
          [
            `"${l.id}"`,
            `"${l.timestamp}"`,
            `"${l.adminName.replace(/"/g, '""')}"`,
            `"${(l.adminEmail || "").replace(/"/g, '""')}"`,
            `"${l.action.replace(/"/g, '""')}"`,
            `"${(l.subsystem || "").replace(/"/g, '""')}"`,
            `"${l.ip || ""}"`,
            `"${l.details.replace(/"/g, '""')}"`,
          ].join(",")
        )
        .join("\n");

      return new NextResponse(csvHeader + csvRows, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="csc-maintenance-audit-trail-${Date.now()}.csv"`,
        },
      });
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
        action: "Broadcast Team Group Alert",
        subsystem: "Leadership WhatsApp Group",
        adminName,
        adminEmail,
        ip,
        details: `Dispatched live test alert to Leadership WhatsApp Group (7 members). Result: ${alertRes.success ? "Success" : alertRes.error || "Failed"}`,
      });

      return NextResponse.json({
        ok: true,
        message: "Test alert dispatched to Core Leadership Team WhatsApp Group and viaSocket flow.",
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
