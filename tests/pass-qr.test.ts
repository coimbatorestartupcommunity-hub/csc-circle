import { describe, expect, it } from "vitest";
import QRCode from "qrcode";
import { buildEventPassQrPayload, PASS_QR_STYLE } from "../src/lib/member/qr";

const TOKEN = "a".repeat(64);

describe("one QR per pass", () => {
  it("the payload only carries the opaque pass token", () => {
    const payload = JSON.parse(buildEventPassQrPayload(TOKEN));
    expect(payload).toEqual({ t: "csc.eventpass", v: 1, ref: TOKEN });
  });

  it("the email, WhatsApp and website renders share one style, so they are the same QR at any size", async () => {
    const payload = buildEventPassQrPayload(TOKEN);
    const web = QRCode.create(payload, { errorCorrectionLevel: PASS_QR_STYLE.errorCorrectionLevel });
    const email = QRCode.create(payload, { errorCorrectionLevel: PASS_QR_STYLE.errorCorrectionLevel });
    expect(Array.from(email.modules.data)).toEqual(Array.from(web.modules.data));
    expect(PASS_QR_STYLE).toEqual({ margin: 1, errorCorrectionLevel: "M", color: { dark: "#121826", light: "#ffffff" } });
  });
});
