import { describe, expect, it } from "vitest";
import { detectEnquiry, ENQUIRIES, enquiryReply, hasDetails, type EnquiryKind } from "@/lib/services/whatsapp-enquiry";

const DETAILED = "I am Ravi from Karpagam College, Coimbatore. We want to do a joint event with your community in March for 200 students.";

describe("somebody wants something from the team", () => {
  it.each<[EnquiryKind, string[]]>([
    ["partner", ["Hi, we would like to partner with CSC for a hackathon", "Can we collaborate?", "Collaboration", DETAILED, "Naanga unga kooda partnership pannanum", "What should I do to become a partner?", "we want to collaborate with a startup community like yours"]],
    ["sponsor", ["We want to sponsor your next event", "How can I sponsor?", "sponsorship", "Sponsor panna mudiyuma"]],
    ["promotion", ["Can you promote our event in your group?", "Please share our poster in your WhatsApp groups", "Unga group-la namma event promote panna mudiyuma", "How to promote my startup in CSC", "Hello team, this is Priya from XYZ Technologies. We are looking for communities to run a paid marketing campaign for our new app."]],
    ["venue", ["We have a hall in Peelamedu that you can use", "hall irukku unga events ku free ah tharom", "We can provide our auditorium for your events", "We are a coworking space and would like to host your meetups"]],
    ["speaker", ["I would like to speak at your event as a guest speaker", "I can conduct a workshop on GST for founders"]],
    ["press", ["I am a journalist from The Hindu, can I interview you"]],
    ["volunteer", ["I want to volunteer for CSC", "Can I do an internship at CSC"]],
  ])("recognises %s", (kind, messages) => {
    for (const message of messages) expect(detectEnquiry(message), message).toBe(kind);
  });

  it("leaves questions to the assistant, and bookings to the booking", () => {
    for (const message of [
      "Who are your partners?", "Which collaborations have you done?", "What are the sponsors of the women's meet?", "who is your technology partner", "I need a co-founder", "Can I collaborate with other founders here?",
      "Where is the venue?", "Enga venue iruku", "can you share the venue address", "I want to know the venue", "what is the venue address of our event",
      "I paid but did not get my ticket", "Refund for my booking please", "How do I join the community", "When is the next event", "I want to book a ticket for CSC CONNECT", "What is TANSEED", "I want to list my startup", "hi", "ok",
    ]) expect(detectEnquiry(message), message).toBeNull();
  });
});

describe("the answer", () => {
  it("asks only for what is missing, and never promises anything", () => {
    expect(hasDetails(DETAILED)).toBe(true);
    expect(hasDetails("Can we collaborate?")).toBe(false);
    for (const kind of Object.keys(ENQUIRIES) as EnquiryKind[]) for (const tanglish of [false, true]) {
      const short = enquiryReply(kind, false, tanglish), full = enquiryReply(kind, true, tanglish);
      expect(short).toMatch(/one message|ore message/);
      expect(full).not.toMatch(/one message|ore message/);
      for (const text of [short, full]) {
        expect(text).toMatch(/@gmail\.com$/);
        expect(text).not.toMatch(/₹|approved|confirmed|—|[\u0B80-\u0BFF]/);
        expect((text.match(/\*/g) ?? []).length % 2).toBe(0);
      }
    }
  });
});
