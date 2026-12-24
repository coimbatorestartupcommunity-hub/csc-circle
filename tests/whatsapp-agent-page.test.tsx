import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { refresh, toast } = vi.hoisted(() => ({ refresh: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("sonner", () => ({ toast }));

import { MessageActivity, type ActivityItem } from "../src/components/admin/whatsapp/message-activity";
import { SupportRequestsPanel } from "../src/components/admin/whatsapp/support-requests-panel";
import { formatDateTime } from "../src/lib/format";
import type { SupportRequest } from "../src/lib/services/support-requests";
import { messageLabel } from "../src/lib/whatsapp/message-labels";

const answer = (status: number, body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
const at = "2026-12-24T09:47:00Z";
const message = (over: Partial<ActivityItem>): ActivityItem => ({ id: "1", person: "+91 98765 00001", type: "EventConfirmed", status: "delivered", at, reason: null, ...over });
const request: SupportRequest = {
  id: "r1", name: "Sample Member", sender: "+91 98765 00001", done: false, createdAt: at, updatedAt: at,
  messages: [{ from: "person", text: "Where is my ticket?", at }, { from: "team", text: "We sent it again.", at, by: "Sample Admin", delivery: "failed" }],
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("plain texts", () => {
  it("shows date and time in India, without special spaces", () => {
    expect(formatDateTime(at)).toBe("24 Dec, 3:17 pm");
  });
  it("names every message type in plain words", () => {
    expect(messageLabel("inbound_user_message")).toBe("Message received");
    expect(messageLabel("team_alert_support_escalated")).toBe("Alert to the organisers");
    expect(messageLabel("CollaborationPublished")).toBe("Collaboration published");
    expect(messageLabel("some_new_type")).toBe("Some new type");
    expect(messageLabel(null)).toBe("Notification");
  });
});

describe("the message list", () => {
  const items = [
    message({ id: "in", type: "inbound_user_message" }),
    message({ id: "out", person: "+91 98765 00002" }),
    message({ id: "accepted", type: "MembershipApproved", status: "accepted_by_gateway" }),
    message({ id: "bad", type: "EventReminder", status: "failed", reason: "Message undeliverable" }),
    message({ id: "wait", type: "EventReminder", status: "pending" }),
    message({ id: "stopped", type: "EventReminder", status: "cancelled", reason: "WhatsApp is paused" }),
  ];
  const rows = () => screen.getAllByRole("row").slice(1);

  it("separates received, sent, waiting and failed messages", () => {
    render(<MessageActivity items={items} failedToLoad={false} />);
    for (const [name, rowCount] of [["All (6)", 6], ["Received (1)", 1], ["Sent (2)", 2], ["Waiting (1)", 1], ["Failed (1)", 1]] as const) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(rows(), name).toHaveLength(rowCount);
    }
    expect(rows()[0].textContent).toContain("Message undeliverable");
  });

  it("finds a person by number and a message by its type", () => {
    render(<MessageActivity items={items} failedToLoad={false} />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "98765 00002" } });
    expect(rows()).toHaveLength(1);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "reminder" } });
    expect(rows()).toHaveLength(3);
  });

  it("never reports a failed message as sent", async () => {
    vi.stubGlobal("fetch", answer(502, { error: "Message undeliverable" }));
    render(<MessageActivity items={items} failedToLoad={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Message undeliverable", expect.anything()));
    expect(toast.success).not.toHaveBeenCalled();
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toEqual({ messageId: "bad" });
  });

  it("says when the messages could not be loaded", () => {
    render(<MessageActivity items={[]} failedToLoad />);
    expect(screen.getByText(/could not be loaded/)).toBeTruthy();
  });
});

describe("the support requests", () => {
  const open = () => {
    render(<SupportRequestsPanel data={{ requests: [request, { ...request, id: "r2", name: null, done: true }], openCount: 1 }} />);
    fireEvent.click(screen.getByRole("button", { name: /Sample Member/ }));
  };

  it("shows the whole conversation and how far an answer got", () => {
    open();
    expect(screen.getByText("Where is my ticket?")).toBeTruthy();
    expect(screen.getByText("Not delivered")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done (1)" }));
    fireEvent.click(screen.getByRole("button", { name: /98765 00001/ }));
    expect(screen.queryByLabelText("Your answer on WhatsApp")).toBeNull();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeTruthy();
  });

  it("keeps the written answer when it was not sent, and clears it when it was", async () => {
    vi.stubGlobal("fetch", answer(409, { error: "Not sent. This person last wrote more than 24 hours ago." }));
    open();
    const box = screen.getByLabelText<HTMLTextAreaElement>("Your answer on WhatsApp");
    fireEvent.change(box, { target: { value: "Please check your spam folder." } });
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("Not sent."), expect.anything()));
    expect(box.value).toBe("Please check your spam folder.");
    expect(toast.success).not.toHaveBeenCalled();

    vi.stubGlobal("fetch", answer(200, { ok: true, message: "Your answer was sent on WhatsApp." }));
    fireEvent.click(screen.getByRole("button", { name: "Send answer" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Your answer was sent on WhatsApp."));
    expect(box.value).toBe("");
    expect(refresh).toHaveBeenCalled();
  });

  it("asks before it deletes", async () => {
    const send = answer(200, { ok: true, message: "The request was deleted." });
    vi.stubGlobal("fetch", send);
    open();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete for good" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("The request was deleted."));
    expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({ action: "delete", id: "r1" });
  });

  it("says when the requests could not be loaded instead of showing none", () => {
    const { container } = render(<SupportRequestsPanel data={null} />);
    expect(within(container).getByRole("alert").textContent).toContain("could not be loaded");
  });
});
