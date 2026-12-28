import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import * as React from "react";

const answer = (activities: object[]) => vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, activities }), { status: 200, headers: { "Content-Type": "application/json" } }));
async function show(props: { eventId?: string; collaborationId?: string }) {
  const { ForGuests } = await import("@/components/reviews/for-guests");
  render(<ForGuests {...props} fallback={<p>View details</p>}><button>Ratings and Review</button></ForGuests>);
}

describe("a review is offered only to people who took part", () => {
  beforeEach(() => { vi.resetModules(); document.cookie = "sb-project-auth-token=value"; });
  afterEach(() => { document.cookie = "sb-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT"; vi.unstubAllGlobals(); });

  it("shows the button to a guest of the event", async () => {
    vi.stubGlobal("fetch", answer([{ kind: "event", id: "e1", reviewed: false }]));
    await show({ eventId: "e1" });
    expect(await screen.findByRole("button", { name: "Ratings and Review" })).toBeInTheDocument();
  });

  it("hides it from members who were not there, and after the review is written", async () => {
    const fetchMock = answer([{ kind: "event", id: "other", reviewed: false }, { kind: "collaboration", id: "c1", reviewed: true }]);
    vi.stubGlobal("fetch", fetchMock);
    await show({ eventId: "e1" });
    await show({ collaborationId: "c1" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getAllByText("View details")).toHaveLength(2);
  });

  it("does not ask the server for visitors who are not signed in", async () => {
    document.cookie = "sb-project-auth-token=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    const fetchMock = answer([]);
    vi.stubGlobal("fetch", fetchMock);
    await show({ eventId: "e1" });
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
