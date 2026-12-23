// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CollaborationProposalForm } from "../src/components/collaborations/collaboration-proposal-form";
import { EventProposalForm } from "../src/components/events/event-proposal-form";
import { ResourceSubmissionForm } from "../src/components/resources/resource-submission-form";
import { apiFetch, OFFLINE_MESSAGE, requestJson } from "../src/lib/client/request";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const html = (status: number) => new Response("<!DOCTYPE html><h1>Error</h1>", { status, headers: { "Content-Type": "text/html" } });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

/** Every way a save can go wrong. None of them may look like a success. */
const failures: Array<[string, () => Promise<Response>, RegExp]> = [
  ["the connection is lost", () => Promise.reject(new TypeError("Failed to fetch")), /could not reach the server/i],
  ["the server refuses", async () => json({ error: "Your proposal could not be saved. Please try again." }, 503), /could not be saved/i],
  ["an error page comes back", async () => html(500), /could not complete this request/i],
  ["a page comes back with status 200", async () => html(200), /could not complete this request/i],
  ["the answer has no reference", async () => json({ ok: true }), /was not saved/i],
];

function fillAndSubmit(container: HTMLElement) {
  for (const el of container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) {
    if (["checkbox", "radio", "hidden", "file"].includes(el.type) || el.tabIndex === -1) continue;
    const value = el.type === "email" ? "test@example.com" : el.type === "url" ? "https://example.com" : el.type === "date" ? "2027-02-01"
      : el.type === "number" ? "20" : el.type === "tel" ? "9000000000" : "A clear and complete answer with enough words for the form to accept it.";
    fireEvent.change(el, { target: { value } });
  }
  for (const box of container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) if (!box.checked) fireEvent.click(box);
  fireEvent.submit(container.querySelector("form")!);
}

describe.each([
  ["collaboration proposal", CollaborationProposalForm],
  ["event proposal", EventProposalForm],
  ["resource submission", ResourceSubmissionForm],
])("%s form", (_name, Form) => {
  it.each(failures)("shows only the failure when %s", async (_case, respond, message) => {
    const fetchMock = vi.fn(respond);
    vi.stubGlobal("fetch", fetchMock);
    const { container } = render(<Form />);
    fillAndSubmit(container);
    expect(await screen.findByText(message)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/received|CONFIRMED/)).toBeNull();
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("shows the server's reference after a real save", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ok: true, referenceCode: "REF-REAL-1" })));
    const { container } = render(<Form />);
    fillAndSubmit(container);
    expect(await screen.findByText(/REF-REAL-1/)).toBeTruthy();
  });
});

describe("shared request helpers", () => {
  it.each([["apiFetch", async () => (await apiFetch("/x")).ok], ["requestJson", async () => requestJson("/x", {}, "Not saved.")]])("%s hides the browser's own error text", async (_n, run) => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(run()).rejects.toThrow(OFFLINE_MESSAGE);
  });
  it("never reports success for an unreadable answer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => html(200)));
    const response = await apiFetch("/x");
    expect(response.ok).toBe(false);
    expect((await response.json()).error).toBeTruthy();
    await expect(requestJson("/x", {}, "Not saved.")).rejects.toThrow("Not saved.");
  });
});
