import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { requireAdminPagePermission } from "@/lib/admin/gate";
import {
  getWebsiteMaintenanceConfig,
  getWhatsAppLockConfig,
  getSubsystemMaintenanceConfig,
  getScheduledDowntimeConfig,
  getMaintenanceAuditLogs,
} from "@/lib/services/system-settings";
import { ReservedNotice } from "@/components/admin/reserved";
import { MaintenanceCommandCenter } from "@/components/admin/maintenance/maintenance-command-center";

export const metadata = { title: "Maintenance Controls" };

export default async function AdminMaintenancePage() {
  const ctx = await requireAdminPagePermission("settings.read");

  const [websiteConfig, waConfig, subsystemsConfig, downtimeConfig, auditLogs] = await Promise.all([
    getWebsiteMaintenanceConfig(),
    getWhatsAppLockConfig(),
    getSubsystemMaintenanceConfig(),
    getScheduledDowntimeConfig(),
    getMaintenanceAuditLogs(),
  ]);

  return (
    <div className="space-y-6 sm:space-y-8 pb-12 w-full max-w-full overflow-x-hidden min-w-0">
      <AdminPageHeader
        title="Maintenance Controls"
        description="Close the website for maintenance, pause single services, plan maintenance, and see whether every service is working."
        isDemo={ctx.mode === "preview"}
      />
      <ReservedNotice permission="settings.manage" />

      <MaintenanceCommandCenter
        websiteConfig={websiteConfig}
        waConfig={waConfig}
        subsystemsConfig={subsystemsConfig}
        downtimeConfig={downtimeConfig}
        auditLogs={auditLogs}
      />
    </div>
  );
}
