import { describe, it, expect, vi, beforeEach } from "vitest";
import { formatTeamAlertMessage, dispatchTeamWhatsAppAlert } from "../src/lib/services/team-alerts";
import { CSC_WHATSAPP_FOOTER } from "../src/lib/notifications/whatsapp-outbox";

// Mock server-only and dependent services
vi.mock("server-only", () => ({}));

vi.mock("@/lib/notifications/whatsapp-outbox", () => ({
  CSC_WHATSAPP_FOOTER: "*Coimbatore Startup Community*",
  enqueueWhatsAppNotification: vi.fn().mockResolvedValue({
    success: true,
    delivered: true,
    outboxId: "outbox-test-123",
  }),
}));

vi.mock("@/lib/services/system-settings", () => ({
  getSubsystemMaintenanceConfig: vi.fn().mockResolvedValue({
    payments: { paused: false },
    eventRegistrations: { paused: false },
    idCardGeneration: { paused: false },
    whatsappBot: { paused: false },
    messagingAutomations: { paused: false },
  }),
}));

describe("WhatsApp alerts to the administrators", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("Message Formatting & Brand Footer Standards", () => {
    it("formats member ID claimed alerts with all fields and admin action link", () => {
      const formatted = formatTeamAlertMessage({
        type: "member_id_claimed",
        title: "New Member ID Card Application",
        fields: {
          "Applicant": "Sundar Pichai",
          "Email": "sundar@alphabet.com",
          "WhatsApp": "+919876543210",
          "Designation": "Founder & CEO",
          "Startup": "Alphabet Inc",
          "Category": "founder",
        },
        actionUrl: "https://csc.logicintelligencetechnologies.in/admin/members",
      });

      expect(formatted).toContain("🔔 *CSC Admin Alert: New Member ID Card Application*");
      expect(formatted).toContain("• *Applicant:* Sundar Pichai");
      expect(formatted).toContain("• *Email:* sundar@alphabet.com");
      expect(formatted).toContain("• *Startup:* Alphabet Inc");
      expect(formatted).toContain("🔗 *Review in Admin:* https://csc.logicintelligencetechnologies.in/admin/members");
      expect(formatted).toContain(CSC_WHATSAPP_FOOTER);
      expect(formatted).toContain("*Coimbatore Startup Community*");
    });

    it("formats event RSVP alerts with pass reference and ticket counts", () => {
      const formatted = formatTeamAlertMessage({
        type: "event_rsvp",
        title: "New Event Pass Booked",
        fields: {
          "Event": "CSC Connect Edition 3",
          "Attendee": "Ananya Sharma",
          "Email": "ananya@startup.co",
          "Tickets": 2,
          "Pass Ref": "CSC-EVT-7890ABCDEF12",
        },
        actionUrl: "https://csc.logicintelligencetechnologies.in/admin/events",
      });

      expect(formatted).toContain("🔔 *CSC Admin Alert: New Event Pass Booked*");
      expect(formatted).toContain("• *Event:* CSC Connect Edition 3");
      expect(formatted).toContain("• *Attendee:* Ananya Sharma");
      expect(formatted).toContain("• *Tickets:* 2");
      expect(formatted).toContain("• *Pass Ref:* CSC-EVT-7890ABCDEF12");
      expect(formatted).toContain(CSC_WHATSAPP_FOOTER);
    });

    it("formats bank UTR payment claims with verification details", () => {
      const formatted = formatTeamAlertMessage({
        type: "payment_utr_claimed",
        title: "Bank UTR Claim Submitted",
        fields: {
          "Order Ref": "ORD-2026-9901",
          "Claimed UTR": "432109876543",
          "Claim Source": "Authenticated Member",
          "Status": "Processing Bank Ledger Match",
        },
        actionUrl: "https://csc.logicintelligencetechnologies.in/admin/payments",
      });

      expect(formatted).toContain("🔔 *CSC Admin Alert: Bank UTR Claim Submitted*");
      expect(formatted).toContain("• *Order Ref:* ORD-2026-9901");
      expect(formatted).toContain("• *Claimed UTR:* 432109876543");
      expect(formatted).toContain("• *Status:* Processing Bank Ledger Match");
      expect(formatted).toContain(CSC_WHATSAPP_FOOTER);
    });
  });

  describe("Dispatching Pipeline & Dual-Routing", () => {
    it("sends the alert to the administrator on WhatsApp", async () => {
      const { enqueueWhatsAppNotification } = await import("@/lib/notifications/whatsapp-outbox");

      const result = await dispatchTeamWhatsAppAlert({
        type: "test_broadcast",
        title: "Telemetry Ping",
        fields: {
          "Sender": "CTO Vikash Saravanan",
          "Status": "24/7 Verified",
        },
        actionUrl: "https://csc.logicintelligencetechnologies.in/admin/maintenance",
      });

      expect(result.success).toBe(true);
      expect(result.messageId).toBe("outbox-test-123");

      // WhatsApp cannot post into a group invite link, so the administrator is messaged directly
      expect(enqueueWhatsAppNotification).toHaveBeenCalledTimes(1);
      const waArgs = vi.mocked(enqueueWhatsAppNotification).mock.calls[0][0];
      expect(waArgs.recipientPhone).toBe("919342877474");
      expect(waArgs.templateName).toBe("csc_admin_alert");
      expect(waArgs.text).toContain("🔔 *CSC Admin Alert: Telemetry Ping*");
      expect(waArgs.text).toContain(CSC_WHATSAPP_FOOTER);
    });

    it("never reports success when WhatsApp did not accept the alert", async () => {
      const { enqueueWhatsAppNotification } = await import("@/lib/notifications/whatsapp-outbox");
      vi.mocked(enqueueWhatsAppNotification).mockResolvedValueOnce({
        success: true,
        delivered: false,
        outboxId: "outbox-test-124",
        reason: "Not sent: this person has not messaged us in the last 24 hours.",
        code: "NO_OPEN_CHAT",
      });
      const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const result = await dispatchTeamWhatsAppAlert({ type: "test_broadcast", title: "Test", fields: { Sender: "Sample" } });
      quiet.mockRestore();

      expect(result.success).toBe(false);
      expect(result.error).toContain("has not messaged us");
    });

    it("respects the messagingAutomations kill-switch when paused", async () => {
      const { getSubsystemMaintenanceConfig } = await import("@/lib/services/system-settings");
      const { enqueueWhatsAppNotification } = await import("@/lib/notifications/whatsapp-outbox");

      vi.mocked(getSubsystemMaintenanceConfig).mockResolvedValueOnce({
        payments: { paused: false, updatedAt: "" },
        eventRegistrations: { paused: false, updatedAt: "" },
        idCardGeneration: { paused: false, updatedAt: "" },
        whatsappBot: { paused: false, updatedAt: "" },
        messagingAutomations: {
          paused: true,
          reason: "Automations paused during load test",
          updatedAt: "",
        },
      });

      const result = await dispatchTeamWhatsAppAlert({
        type: "system_maintenance",
        title: "Load Test Notice",
        fields: { State: "Paused" },
      });

      expect(result.success).toBe(false);
      expect(result.error).toContain("paused by admin kill-switch");
      expect(enqueueWhatsAppNotification).not.toHaveBeenCalled();
    });
  });
});
