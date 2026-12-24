import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConsultationForm } from "@/components/consultations/consultation-form";
import { EventRegistration } from "@/components/events/event-registration";
import type { RegistrationStatusAnswer } from "@/lib/events/registration-copy";
import type { EventRecord } from "@/types";

/** What a visitor sees and can do on the event page, and the consultation form. */
const push = vi.fn();
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
const signIn = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signInWithOAuth: signIn } }) }));

let status: Partial<RegistrationStatusAnswer> | "down";
let answer: { code: number; body: unknown };
const sent: { url: string; body: Record<string, unknown> }[] = [];
const event = (over: Partial<EventRecord> = {}): EventRecord => ({
  id: "948bfc48-c627-4b06-a665-5c2cd8226505", slug: "founders-evening", title: "Founders Evening", category: "networking", description: "", startsAt: "2027-02-10T18:00:00+05:30", endsAt: "2027-02-10T20:00:00+05:30",
  location: "Coimbatore", status: "published", admission: "paid", pricePerAttendee: 799, registrationState: "open", format: "offline", maxAttendeesPerRegistration: 4, ...over,
});

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, "", "/events/founders-evening");
  sent.length = 0;
  push.mockReset();
  signIn.mockReset().mockResolvedValue({ error: null });
  Object.values(toast).forEach((fn) => fn.mockReset());
  status = { seatsLeft: 20, signedIn: true, email: "priya@example.test", registered: null };
  answer = { code: 200, body: { ok: true, order: { orderReference: "CSC-ORD-ABCDEF123456" } } };
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const reply = (code: number, body: unknown) => new Response(JSON.stringify(body), { status: code });
    if (url.endsWith("/registration-status")) return status === "down" ? reply(503, { ok: false }) : reply(200, { ok: true, seatsLeft: null, signedIn: false, email: null, registered: null, ...status });
    if (url.startsWith("/api/events/waitlist-invite")) return reply(200, { ok: true, invite: { fullName: "Priya Sharma", email: "priya@example.test", whatsapp: "+919876543210", organization: "Sharma Labs", expiresAt: "2027-02-09T12:00:00Z" } });
    sent.push({ url, body: JSON.parse(String(init?.body)) });
    return reply(answer.code, answer.body);
  });
});

const type = (label: string | RegExp, value: string, scope: ReturnType<typeof within> | typeof screen = screen) => fireEvent.change(scope.getByLabelText(label), { target: { value } });
async function fillIn() {
  await screen.findByLabelText("Full name");
  type("Full name", "Priya Sharma");
  type("WhatsApp number", "+91 98765 43210");
  type("Startup, company or college", "Sharma Labs");
  type("Role", "Student");
  fireEvent.click(screen.getByLabelText(/I confirm that the details are correct/));
}

describe("booking a ticket", () => {
  it("opens the payment with everything that was entered, for the email address of the account", async () => {
    render(<EventRegistration event={event()} />);
    await fillIn();
    expect(screen.getByLabelText("Email")).toHaveValue("priya@example.test");
    expect(screen.getByLabelText("Email")).toHaveAttribute("readonly");
    fireEvent.click(screen.getByRole("button", { name: /Pay ₹799 Securely/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/pay/CSC-ORD-ABCDEF123456"));
    expect(sent).toEqual([{ url: "/api/payments/create-order", body: expect.objectContaining({ eventId: event().id, fullName: "Priya Sharma", email: "priya@example.test", whatsapp: "+91 98765 43210", organization: "Sharma Labs", role: "Student", attendeeCount: 1, consentTerms: true }) }]);
  });

  it("asks for every person's details, shows the total, and forgets a person who is taken off again", async () => {
    render(<EventRegistration event={event()} />);
    await fillIn();
    type("Number of attendees", "3");
    expect(await screen.findByText("Total payable: ₹2,397.00")).toBeInTheDocument();
    expect(screen.getAllByLabelText("Full name")).toHaveLength(3);
    type("Number of attendees", "2");
    fireEvent.click(screen.getByRole("button", { name: /Pay ₹1,598 Securely/ }));
    expect(await screen.findByText("Please enter the full name (at least 2 characters).")).toBeInTheDocument();
    expect(sent).toEqual([]);
    type("Number of attendees", "1");
    fireEvent.click(await screen.findByRole("button", { name: /Pay ₹799 Securely/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).not.toHaveProperty("additionalAttendees");
  });

  it("marks what is missing and sends nothing", async () => {
    render(<EventRegistration event={event()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Pay ₹799 Securely/ }));
    expect(await screen.findByText("Please select a role from the list.")).toBeInTheDocument();
    expect(screen.getByText("Please confirm the details and the terms to continue.")).toBeInTheDocument();
    expect(sent).toEqual([]);
  });

  it("shows only the failure when the payment cannot be opened", async () => {
    answer = { code: 409, body: { ok: false, error: "All seats for this event are taken." } };
    render(<EventRegistration event={event()} />);
    await fillIn();
    fireEvent.click(screen.getByRole("button", { name: /Pay ₹799 Securely/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("All seats for this event are taken."));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Pay ₹799 Securely/ })).toBeEnabled();
  });

  it("keeps the details while the visitor signs in with Google, and uses the address of that account", async () => {
    status = { signedIn: false, email: null };
    const first = render(<EventRegistration event={event()} />);
    await fillIn();
    type("Email", "typed@example.test");
    fireEvent.click(screen.getByRole("button", { name: /Continue with Google to Pay Securely/ }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(1));
    expect(signIn.mock.calls[0][0].options.redirectTo).toContain(encodeURIComponent("/events/founders-evening?resume_registration=1"));
    expect(sent).toEqual([]);
    first.unmount();

    status = { signedIn: true, email: "priya@example.test" };
    window.history.replaceState({}, "", "/events/founders-evening?resume_registration=1");
    render(<EventRegistration event={event()} />);
    await waitFor(() => expect(screen.getByLabelText("Full name")).toHaveValue("Priya Sharma"));
    expect(screen.getByLabelText("Email")).toHaveValue("priya@example.test");
    // The terms are confirmed each time.
    expect(screen.getByLabelText(/I confirm that the details are correct/)).not.toBeChecked();
    expect(window.location.search).toBe("");
  });
});

describe("a free event", () => {
  it("confirms the place and leads to the pass", async () => {
    answer = { code: 200, body: { ok: true, reference: "CSC-EVT-1", passHref: "/profile/events/pass-1", message: "Your registration is confirmed." } };
    render(<EventRegistration event={event({ admission: "free", pricePerAttendee: undefined })} />);
    await fillIn();
    fireEvent.click(screen.getByRole("button", { name: /Register Now · Free Admission/ }));
    expect(await screen.findByText("Registration Confirmed")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /View Your Event Pass/ })).toHaveAttribute("href", "/profile/events/pass-1");
    expect(sent[0].url).toBe("/api/events/register-free");
    expect(sessionStorage.getItem("csc_event_draft_founders-evening")).toBeNull();
  });
});

describe("when there is nothing to fill in", () => {
  it("shows the pass of somebody who is registered, also when registration is closed", async () => {
    status = { signedIn: true, email: "priya@example.test", registered: { state: "pass", passHref: "/profile/events/pass-1" } };
    render(<EventRegistration event={event({ registrationState: "closed" })} />);
    expect(await screen.findByRole("link", { name: /View and download your event pass/ })).toHaveAttribute("href", "/profile/events/pass-1");
    expect(screen.queryByLabelText("Full name")).toBeNull();
  });

  it("tells somebody whose payment is being checked not to pay again", async () => {
    status = { signedIn: true, email: "priya@example.test", registered: { state: "payment_review" } };
    render(<EventRegistration event={event()} />);
    expect(await screen.findByText(/Please do not pay again/)).toBeInTheDocument();
  });

  it("offers the waitlist when all seats are taken", async () => {
    status = { seatsLeft: 0 };
    answer = { code: 200, body: { ok: true } };
    render(<EventRegistration event={event({ allowWaitlist: true })} />);
    expect(await screen.findByText("All seats for this event are taken")).toBeInTheDocument();
    type(/Full name/, "Priya Sharma");
    type(/Email/, "priya@example.test");
    type(/WhatsApp number/, "98765 43210");
    fireEvent.click(screen.getByRole("button", { name: "Join the waitlist" }));
    expect(await screen.findByText("You are on the waitlist.")).toBeInTheDocument();
    expect(sent[0].url).toBe(`/api/events/${event().id}/waitlist`);
  });

  it("has no waitlist when the organisers did not allow one", async () => {
    render(<EventRegistration event={event({ registrationState: "closed" })} />);
    expect(await screen.findByText("Registration for this event is closed")).toBeInTheDocument();
    expect(screen.queryByText("Join the waitlist")).toBeNull();
  });

  it("opens the form for one seat with an offer from the waitlist, although registration is closed", async () => {
    window.history.replaceState({}, "", "/events/founders-evening?invite=" + "w".repeat(43));
    render(<EventRegistration event={event({ registrationState: "closed", allowWaitlist: true })} />);
    expect(await screen.findByText(/Your seat from the waitlist is ready, Priya/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Full name")).toHaveValue("Priya Sharma"));
    expect(screen.getByLabelText("Number of attendees")).toBeDisabled();
    type("Role", "Student");
    fireEvent.click(screen.getByLabelText(/I confirm that the details are correct/));
    fireEvent.click(screen.getByRole("button", { name: /Pay ₹799 Securely/ }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ waitlistInviteToken: "w".repeat(43), attendeeCount: 1 });
  });

  it("asks an account without an email address for one", async () => {
    status = { signedIn: true, email: null };
    render(<EventRegistration event={event()} />);
    expect(await screen.findByText("Add your email address to register")).toBeInTheDocument();
  });

  it("can be tried again when the status could not be loaded", async () => {
    status = "down";
    render(<EventRegistration event={event()} />);
    const again = await screen.findByRole("button", { name: "Try again" });
    status = { seatsLeft: 3, signedIn: true, email: "priya@example.test", registered: null };
    fireEvent.click(again);
    expect(await screen.findByText("Only 3 seats left")).toBeInTheDocument();
  });
});

describe("the consultation form", () => {
  it("really sends the request, and shows the reference", async () => {
    answer = { code: 200, body: { ok: true, reference: "CON-1" } };
    render(<ConsultationForm person={{ fullName: "Priya Sharma", email: "priya@example.test", whatsapp: "+919876543210" }} />);
    type("Startup name or idea", "Sharma Labs");
    type("Your startup challenge or request", "How do I find my first ten customers?");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
    expect(await screen.findByText("We have received your request")).toBeInTheDocument();
    expect(sent).toEqual([{ url: "/api/consultations", body: { fullName: "Priya Sharma", startup: "Sharma Labs", whatsapp: "+919876543210", email: "priya@example.test", challenge: "How do I find my first ten customers?", consent: true } }]);
  });

  it("says so when it could not be saved, and keeps what was typed", async () => {
    answer = { code: 500, body: { ok: false, error: "Could not save your request. Please try again." } };
    render(<ConsultationForm person={{ fullName: "Priya Sharma", email: "priya@example.test", whatsapp: "+919876543210", startup: "Sharma Labs" }} />);
    type("Your startup challenge or request", "How do I find my first ten customers?");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Could not save your request. Please try again."));
    expect(screen.queryByText("We have received your request")).toBeNull();
    expect(screen.getByLabelText("Your startup challenge or request")).toHaveValue("How do I find my first ten customers?");
  });
});
