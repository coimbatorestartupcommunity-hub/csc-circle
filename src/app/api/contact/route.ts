import { NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { normalizePhoneNumber, maskPhoneNumber } from "@/lib/phone/normalize";
import { contactFormSchema } from "@/lib/validations/contact.schema";
import { sameContactMessage } from "@/lib/services/already-sent";
import { saveContactMessage } from "@/lib/services/contact-messages";
import { dispatchTeamWhatsAppAlert } from "@/lib/services/team-alerts";

/**
 * The form on the contact page: limits repeated requests, checks the input, saves the message for the administrators
 * and tells them on WhatsApp.
 */
export async function POST(req: Request) {
  // 1. IP Rate Limiting
  const ip = clientIp(req);
  const ipLimit = rateLimit(`contact:ip:${ip}`, 5, 60_000);
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { success: false, error: "Too many requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Retry-After": String(ipLimit.retryAfter || 60),
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  }

  // 2. Parse JSON Payload
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON input" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // 3. Schema Validation
  const parsed = contactFormSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Invalid input";
    return NextResponse.json(
      { success: false, error: firstIssue },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { name, phone: rawPhone, inquiry, whatsappConsent, _hp } = parsed.data;

  // Bot honeypot defense: silently accept without persisting
  if (_hp && _hp.trim().length > 0) {
    return NextResponse.json(
      {
        success: true,
        message: "Your inquiry has been received.",
        contactId: "bot-discarded",
      },
      { status: 202 }
    );
  }

  // 4. Phone Normalization
  const phoneResult = normalizePhoneNumber(rawPhone, "IN");
  if (!phoneResult.valid || !phoneResult.e164 || !phoneResult.chatId) {
    return NextResponse.json(
      { success: false, error: "Invalid phone number. Please enter a valid mobile number with country code." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Secondary Rate Limiting by normalized phone number (3 submissions per 10 minutes)
  const phoneLimit = rateLimit(`contact:phone:${phoneResult.e164}`, 3, 600_000);
  if (!phoneLimit.allowed) {
    return NextResponse.json(
      { success: false, error: "Too many requests for this phone number. Please wait a few minutes." },
      {
        status: 429,
        headers: {
          "Retry-After": String(phoneLimit.retryAfter || 600),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  // 5. Save the message. Administrators read it on the Consultations page.
  try {
    // The same message sent twice is saved once, and the team is told once.
    const earlier = await sameContactMessage(phoneResult.e164, inquiry || null);
    if (earlier) {
      return NextResponse.json({ success: true, already: true, message: "We have already received this message.", contactId: earlier }, { status: 202, headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    const id = await saveContactMessage({ name, phone: phoneResult.e164, chatId: phoneResult.chatId, message: inquiry || null, whatsappConsent });

    // Tell the administrators on WhatsApp
    void dispatchTeamWhatsAppAlert({
      type: "contact_inquiry",
      title: "New Website Contact Inquiry",
      fields: {
        "Name": name,
        "Phone": phoneResult.e164,
        "Inquiry": inquiry ? inquiry.slice(0, 200) : "General Inquiry",
        "WhatsApp Consent": whatsappConsent ? "Yes" : "No",
      },
      actionUrl: "https://csc.logicintelligencetechnologies.in/admin/consultations?view=messages",
    }).catch((alertErr) => console.warn("[POST /api/contact] Team alert note:", alertErr));

    return NextResponse.json(
      {
        success: true,
        message: "Your inquiry has been received.",
        contactId: id,
      },
      {
        status: 202,
        headers: { "Cache-Control": "no-store, max-age=0" },
      }
    );
  } catch (err) {
    console.error("[POST /api/contact] Unexpected submission failure:", {
      error: err instanceof Error ? err.message : String(err),
      phone: maskPhoneNumber(phoneResult.e164),
    });
    return NextResponse.json(
      { success: false, error: "Your message could not be saved. Please try again, or write to coimbatorestartupcommunity@gmail.com." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
