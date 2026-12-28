import { afterEach, describe, it, expect, vi } from "vitest";
// The featured event ended on 19 Dec 2026; these tests describe the days before it.
vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-10T06:00:00Z") });
import { routeInboundWhatsAppMessage } from "../src/lib/services/whatsapp-inbound-router";
import { sendWhatsAppTextMessage } from "../src/lib/services/whatsapp-gateway";
import { createAdminClient } from "../src/lib/supabase/admin";
import { hasOpenSupportRequest, saveSupportMessage } from "../src/lib/services/support-requests";
import { dispatchTeamWhatsAppAlert } from "../src/lib/services/team-alerts";

vi.mock("../src/lib/services/whatsapp-login-code", async (orig) => ({
  ...(await orig<typeof import("../src/lib/services/whatsapp-login-code")>()),
  handleWhatsAppLoginRequest: vi.fn().mockResolvedValue({ replyText: "code sent", sendReply: false }),
}));

vi.mock("../src/lib/services/support-requests", async (orig) => ({
  ...(await orig<typeof import("../src/lib/services/support-requests")>()),
  saveSupportMessage: vi.fn().mockResolvedValue(true),
  hasOpenSupportRequest: vi.fn().mockResolvedValue(true),
}));

vi.mock("../src/lib/services/team-alerts", () => ({ dispatchTeamWhatsAppAlert: vi.fn().mockResolvedValue({ success: true }) }));

vi.mock("../src/lib/services/whatsapp-booking", async (orig) => ({
  ...(await orig<typeof import("../src/lib/services/whatsapp-booking")>()),
  handleWhatsAppBooking: vi.fn().mockResolvedValue("booking list"),
}));

/** These need a real answer from the AI endpoint, so they only run when its token is set. */
const liveAiIt = it.skipIf(!process.env.LOGIC_API_KEY);

const sendMock = vi.mocked(sendWhatsAppTextMessage);

// Mock external network calls
vi.mock("../src/lib/services/whatsapp-gateway", () => ({
  sendWhatsAppTextMessage: vi.fn().mockResolvedValue({
    success: true,
    message: "Message queued",
  }),
}));

vi.mock("../src/lib/supabase/admin", () => ({
  createAdminClient: vi.fn().mockReturnValue({
    from: vi.fn().mockReturnValue({
      insert: vi.fn().mockResolvedValue({ data: null, error: null }),
    }),
  }),
}));

describe("CSC WhatsApp Inbound Router & Community RAG Knowledge Engine", () => {
  it("answers the user's exact query: 'I need to know about your community and also the whatsapp group guidelines'", async () => {
    const res = await routeInboundWhatsAppMessage({
      phone: "919876501234",
      text: "I need to know about your community and also the whatsapp group guidelines",
    });

    expect(res.handled).toBe(true);
    // Must contain community information
    expect(res.replyText).toContain("Coimbatore Startup Community");
    expect(res.replyText).toMatch(/connect/i);
    // Must contain WhatsApp group guidelines / rules
    expect(res.replyText.toLowerCase()).toMatch(/guidelines|rules|conduct|prohibited/);
    // Must NOT contain the generic fallback
    expect(res.replyText).not.toContain("Reply */menu* for our quick options or */help* for all slash commands");
  }, 15000);

  it("answers 'WhatsApp community guidelines' accurately", async () => {
    const res = await routeInboundWhatsAppMessage({
      phone: "919876501234",
      text: "WhatsApp community guidelines",
    });

    expect(res.handled).toBe(true);
    expect(res.replyText.toLowerCase()).toMatch(/guidelines|rules/);
    expect(res.replyText).toContain("https://csc.logicintelligencetechnologies.in/community-guidelines");
  }, 15000);

  it("handles the new official command /rules and option 7", async () => {
    const res = await routeInboundWhatsAppMessage({
      phone: "919876501234",
      text: "/rules",
    });

    expect(res.handled).toBe(true);
    expect(res.command).toBe("GUIDELINES");
    expect(res.replyText.toLowerCase()).toContain("code of conduct");
    expect(res.replyText).toContain("Stage 1");
    expect(res.replyText).toContain("Stage 3");
  }, 15000);

  liveAiIt("explains the 5 official WhatsApp groups and bios from csc-whatsapp-ecosystem-bios.txt", async () => {
    const res = await routeInboundWhatsAppMessage({
      phone: "919876501234",
      text: "What are the 5 whatsapp groups in your ecosystem?",
    });

    expect(res.handled).toBe(true);
    expect(res.replyText).toContain("CSC Announcements");
    expect(res.replyText).toContain("CSC Circle");
    expect(res.replyText).toContain("CSC Mind Sprint");
    expect(res.replyText).toContain("CSC Business Network");
    expect(res.replyText).toContain("CSC Opportunities");
  }, 15000);

  it("accurately names the leadership desk including Founder, Co-Founder, CTO, CEO, CCO, COO, CBO", async () => {
    const res = await routeInboundWhatsAppMessage({
      phone: "919876501234",
      text: "Who is the CTO of CSC Circle?",
    });

    expect(res.handled).toBe(true);
    expect(res.replyText).toContain("Vikash Saravanan");
    expect(res.replyText).toContain("Logic Intelligence Technologies");
  }, 15000);

  liveAiIt("never refers to the digital ID card as pump set", async () => {
    const res = await routeInboundWhatsAppMessage({
      phone: "919876501234",
      text: "How do I download my membership card or gate pass?",
    });

    expect(res.handled).toBe(true);
    expect(res.replyText).toContain("https://csc.logicintelligencetechnologies.in/profile/id-card");
    expect(res.replyText.toLowerCase()).not.toContain("pump set");
    expect(res.replyText.toLowerCase()).not.toContain("pumpset");
  }, 15000);

  it("strictly ensures bold formatting uses single asterisks (*word*) and NEVER double asterisks (**word**)", async () => {
    const res = await routeInboundWhatsAppMessage({
      phone: "919876501234",
      text: "Who is the CTO of Coimbatore Startup Community?",
    });

    expect(res.handled).toBe(true);
    // Must NOT contain double asterisks anywhere in outbound text
    expect(res.replyText).not.toContain("**");
    // Must contain native single asterisk bolding
    // The answer names the CTO inside a single-asterisk bold span (wording may vary between AI and fallback).
    expect(res.replyText).toMatch(/\*[^*\n]*Vikash[^*\n]*\*/);
  }, 15000);

  it("answers 'agenda' with the full confirmed schedule of the featured event", async () => {
    const res = await routeInboundWhatsAppMessage({ phone: "919876501234", text: "agenda" });
    expect(res.handled).toBe(true);
    expect(res.replyText).toContain("Welcome Address & Welcome Drinks");
    expect(res.replyText).toContain("Group Photography & Gift Hamper Distribution");
    expect(res.replyText).not.toMatch(/[\u0B80-\u0BFF]/);
  }, 15000);
});

describe("Agent replies switch", () => {
  const original = process.env.WHATSAPP_AGENT_REPLIES;
  afterEach(() => {
    if (original === undefined) delete process.env.WHATSAPP_AGENT_REPLIES;
    else process.env.WHATSAPP_AGENT_REPLIES = original;
    sendMock.mockClear();
  });

  it("sends nothing back for a greeting when replies are off", async () => {
    process.env.WHATSAPP_AGENT_REPLIES = "off";
    const res = await routeInboundWhatsAppMessage({ phone: "919342877474", text: "Hi" });
    expect(res.command).toBe("AGENT_REPLIES_OFF");
    expect(sendMock).not.toHaveBeenCalled();
  });

  it("still answers a LOGIN request when replies are off", async () => {
    process.env.WHATSAPP_AGENT_REPLIES = "off";
    const res = await routeInboundWhatsAppMessage({ phone: "919342877474", text: "LOGIN" });
    expect(res.command).toBe("LOGIN");
  });

  it("replies normally when the switch is not set", async () => {
    delete process.env.WHATSAPP_AGENT_REPLIES;
    const res = await routeInboundWhatsAppMessage({ phone: "919342877474", text: "Hi" });
    expect(res.command).not.toBe("AGENT_REPLIES_OFF");
  });
});

describe("Welcome for a first message", () => {
  function clientWithPriorReplies(rows: unknown[]) {
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.eq = () => chain;
    chain.limit = () => Promise.resolve({ data: rows, error: null });
    chain.insert = () => Promise.resolve({ data: null, error: null });
    return { from: () => chain } as unknown as ReturnType<typeof createAdminClient>;
  }

  afterEach(() => {
    sendMock.mockClear();
  });

  it("answers the question directly, with no separate welcome message first", async () => {
    vi.mocked(createAdminClient).mockReturnValue(clientWithPriorReplies([]));
    await routeInboundWhatsAppMessage({ phone: "919000000001", text: "agenda" });
    const texts = sendMock.mock.calls.map((c) => String(c[0].text));
    expect(texts).toHaveLength(1);
    expect(texts[0]).not.toMatch(/Welcome to Coimbatore Startup Community/);
  });

  it("greets and shows the menu in one message", async () => {
    await routeInboundWhatsAppMessage({ phone: "919000000001", text: "Hi" });
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(String(sendMock.mock.calls[0][0].text)).toMatch(/Welcome to Coimbatore Startup Community[\s\S]*Upcoming events/);
  });

  liveAiIt("does not repeat the welcome for a number we have already replied to", async () => {
    vi.mocked(createAdminClient).mockReturnValue(clientWithPriorReplies([{ id: "x" }]));
    await routeInboundWhatsAppMessage({ phone: "919000000002", text: "agenda" });
    const texts = sendMock.mock.calls.map((c) => String(c[0].text));
    expect(texts.some((t) => /Welcome to Coimbatore Startup Community/.test(t))).toBe(false);
  });
});

describe("Event pass on WhatsApp and ice breaker phrases", () => {
  afterEach(() => {
    sendMock.mockClear();
  });

  it("maps the ice breaker phrases to their commands", async () => {
    for (const [text, command] of [
      ["View upcoming events", "EVENTS"],
      ["Get my membership card", "CARD"],
      ["Contact CSC support", "SUPPORT"],
      ["/events", "EVENTS"],
      ["/card", "CARD"],
      ["/support", "SUPPORT"],
      ["/help", "HELP"],
      ["/book", "BOOK"],
      ["/books", "BOOK"],
      ["/books 2", "BOOK"],
      ["Bookings", "BOOK"],
      ["/cards", "CARD"],
      ["Digital ID card", "CARD"],
      ["/passes", "PASS"],
      ["/login", "LOGIN"],
      ["Contact us", "SUPPORT"],
      ["When is the next event?", "EVENTS"],
      ["adutha event eppo?", "EVENTS"],
      ["அடுத்த நிகழ்வு எப்போது?", "EVENTS"],
    ]) {
      expect((await routeInboundWhatsAppMessage({ phone: "919000000003", text })).command, text).toBe(command);
    }
    expect(["PASS", "EVENT_PASS"]).toContain((await routeInboundWhatsAppMessage({ phone: "919000000003", text: "Get my event pass" })).command);
  });
});

describe("support chat", () => {
  /** The newest messages of this chat, newest first. */
  const chatWith = (...messages: { message_type: string; minutesAgo: number; status?: string }[]) => {
    const data = messages.map((m) => ({ message_type: m.message_type, status: m.status ?? "delivered", created_at: new Date(Date.now() - m.minutesAgo * 60_000).toISOString() }));
    const query: Record<string, unknown> = {};
    for (const step of ["select", "eq", "in", "gte", "order", "neq", "not", "ilike", "or"]) query[step] = () => query;
    query.limit = async () => ({ data, error: null });
    query.insert = async () => ({ data: null, error: null });
    vi.mocked(createAdminClient).mockReturnValue({ from: () => query } as unknown as ReturnType<typeof createAdminClient>);
  };
  afterEach(() => {
    sendMock.mockClear();
    vi.mocked(saveSupportMessage).mockReset().mockResolvedValue(true);
    vi.mocked(hasOpenSupportRequest).mockReset().mockResolvedValue(true);
    vi.mocked(dispatchTeamWhatsAppAlert).mockReset().mockResolvedValue({ success: true });
  });

  it("saves what the person writes after /support and confirms it", async () => {
    chatWith({ message_type: "support_prompt", minutesAgo: 3 });
    const res = await routeInboundWhatsAppMessage({ phone: "919000000021", text: "I am Sample Member. My ticket has not arrived." });
    expect(res.command).toBe("SUPPORT_DETAILS");
    expect(saveSupportMessage).toHaveBeenCalledWith("919000000021", "I am Sample Member. My ticket has not arrived.");
    expect(res.replyText).toContain("Your message has been sent to our organising team");
  });

  it("passes on an answer to the team while the request is open", async () => {
    chatWith({ message_type: "support_confirmation", minutesAgo: 2 }, { message_type: "support_reply", minutesAgo: 90 });
    expect((await routeInboundWhatsAppMessage({ phone: "919000000022", text: "Thank you, it works now" })).command).toBe("SUPPORT_DETAILS");
    vi.mocked(hasOpenSupportRequest).mockResolvedValue(false);
    expect((await routeInboundWhatsAppMessage({ phone: "919000000022", text: "/events" })).command).toBe("EVENTS");
  });

  it("keeps commands working in a support chat", async () => {
    chatWith({ message_type: "support_prompt", minutesAgo: 3 });
    expect((await routeInboundWhatsAppMessage({ phone: "919000000023", text: "/help" })).command).toBe("HELP");
    expect(saveSupportMessage).not.toHaveBeenCalled();
  });

  it("never confirms a request that reached nobody", async () => {
    vi.mocked(saveSupportMessage).mockResolvedValue(false);
    vi.mocked(dispatchTeamWhatsAppAlert).mockResolvedValue({ success: false, error: "not sent" });
    chatWith({ message_type: "support_prompt", minutesAgo: 3 });
    for (const text of ["/support", "My ticket has not arrived"]) {
      const res = await routeInboundWhatsAppMessage({ phone: "919000000024", text });
      expect(res.command, text).toBe("SUPPORT_FAILED");
      expect(res.replyText).toContain("We could not pass on your message");
      expect(res.replyText).toContain("coimbatorestartupcommunity@gmail.com");
      expect(res.replyText).not.toContain("We have sent");
    }
  });
});

describe("partnerships, sponsors and promotions", () => {
  // Nobody in these tests has an open support chat.
  const send = (text: string, phone = "919876509999") => {
    vi.mocked(createAdminClient).mockReturnValue({ from: () => ({ insert: async () => ({ data: null, error: null }) }) } as never);
    return routeInboundWhatsAppMessage({ phone, text });
  };
  it("saves the message at once, tells the team and asks for the missing details", async () => {
    vi.mocked(saveSupportMessage).mockClear(); vi.mocked(dispatchTeamWhatsAppAlert).mockClear();
    const res = await send("Can we collaborate with CSC?");
    expect(res.command).toBe("ENQUIRY_PARTNER");
    expect(res.replyText).toMatch(/organisation and city/);
    expect(res.replyText).toContain("/collaborations#propose");
    expect(saveSupportMessage).toHaveBeenCalledWith("919876509999", "Partnership Enquiry: Can we collaborate with CSC?");
    expect(vi.mocked(dispatchTeamWhatsAppAlert).mock.calls[0][0].title).toBe("Partnership Enquiry on WhatsApp");
  });
  it("works as a command, a number and an ice breaker", async () => {
    for (const text of ["/partner", "8", "Partner with CSC"]) expect((await send(text, "919876508888")).command, text).toBe("ENQUIRY_PARTNER");
    expect((await send("/sponsor", "919876508888")).command).toBe("ENQUIRY_SPONSOR");
  });
  it("gives an email address when the message could not be passed on", async () => {
    vi.mocked(saveSupportMessage).mockResolvedValueOnce(false); vi.mocked(dispatchTeamWhatsAppAlert).mockResolvedValueOnce({ success: false });
    const res = await send("We want to sponsor your event", "919876507777");
    expect(res.command).toBe("SUPPORT_FAILED");
    expect(res.replyText).toContain("@gmail.com");
  });
});
