import { NextResponse, type NextRequest } from "next/server";
import QRCode from "qrcode";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, distributedRateLimit } from "@/lib/rate-limit";
import { buildEventPassQrPayload, PASS_QR_STYLE } from "@/lib/member/qr";

/**
 * The event pass QR as a PNG, so WhatsApp can show the very same QR that the email and the website carry.
 *
 * The URL contains the registration's 64-character pass token. That token is already the secret inside the
 * QR itself, and is only ever sent to the person who registered. Unknown or malformed tokens get a plain 404.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token: raw } = await params;
  const token = raw.replace(/\.png$/i, "");
  if (!/^[a-f0-9]{64}$/i.test(token)) return new NextResponse("Not found", { status: 404 });

  const admin = createAdminClient();
  const limited = await distributedRateLimit(admin, "pass-qr-ip", clientIp(request), 60, 300_000);
  if (!limited.allowed) return new NextResponse("Too many requests", { status: 429 });

  const { data, error } = await admin.from("event_registrations").select("id").eq("pass_token", token).maybeSingle();
  if (error) return new NextResponse("Please try again", { status: 503, headers: { "Retry-After": "5" } });
  if (!data) return new NextResponse("Not found", { status: 404 });

  const png = await QRCode.toBuffer(buildEventPassQrPayload(token), { ...PASS_QR_STYLE, type: "png", width: 640 });
  return new NextResponse(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
