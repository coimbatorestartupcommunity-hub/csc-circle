import "server-only";
import type { PDFFont } from "pdf-lib";
import { hex, newPdf, embedLogo, Canvas, fit, inr, longDate, shortDate, widthOf, wrap } from "@/lib/finance/pdf-kit";
import { ISSUER } from "@/lib/finance/issuer";
import type { ReceiptInput } from "@/lib/finance/event-report";

/**
 * Payer receipt and payer invoice.
 *
 * Both follow the supplied reference documents exactly: US Letter, Inter, a thick black bar across the top,
 * black type on white, hairline rules and a grey footer rule. Only the logo (top right, the Logic Intelligence
 * Technologies logo, because they issue these documents as the technical partner) and the wording are ours. Every coordinate below is measured from the reference files.
 */

const W = 612;
const H = 792;
const LEFT = 30;
const RIGHT = 582;
const BLACK = hex("#000000");
const HAIRLINE = hex("#EBEBEB");

type Kind = "receipt" | "invoice";

const METHOD_LABEL: Record<string, string> = {
  upi: "UPI",
  card: "Card",
  netbanking: "Netbanking",
  wallet: "Wallet",
  emi: "EMI",
  paylater: "Pay later",
};

function documentNumbers(orderReference: string) {
  const suffix = orderReference.replace(/^CSC-ORD-/, "");
  return { invoice: `CSC-INV-${suffix}`, receipt: `CSC-RCT-${suffix}` };
}

async function buildBillingDocument(kind: Kind, r: ReceiptInput): Promise<Uint8Array> {
  const { doc, fonts } = await newPdf("inter");
  const page = doc.addPage([W, H]);
  const c = new Canvas(page, H);
  // Issued by Logic Intelligence Technologies (technical partner), so its logo sits top right, in greyscale like the rest.
  const logo = await embedLogo(doc, true, 400, "lit-logo.png");
  // One step heavier than the reference so the black text reads thicker: body uses the Medium weight, labels SemiBold.
  const { medium: bodyFont, strong } = fonts;
  const regular = bodyFont;
  const medium = strong;
  const ink = { color: BLACK };

  const nums = documentNumbers(r.orderReference);
  const paidOn = longDate(r.paidAt ?? new Date());
  const qty = Math.max(1, r.attendeeCount);
  const unitPaise = Math.round(r.amountPaise / qty);
  const total = inr(r.amountPaise);

  // Top bar, title and logo
  c.rect(0, 0, W, 4, { fill: BLACK });
  c.text(kind === "receipt" ? "Receipt" : "Invoice", LEFT, 48, { font: strong, size: 18, ...ink });
  // Slightly larger than the reference mark so the Logic Intelligence lettering stays readable; right edge unchanged.
  if (logo) c.image(logo, 528, 24, 54, 54);

  // Reference block
  const metaX = 104.2;
  const meta: [string, string, PDFFont][] =
    kind === "receipt"
      ? [
          ["Invoice number", nums.invoice, strong],
          ["Receipt number", nums.receipt, medium],
          ["Date paid", paidOn, medium],
        ]
      : [
          ["Invoice number", nums.invoice, strong],
          ["Date of issue", paidOn, medium],
          ["Date due", paidOn, medium],
        ];
  meta.forEach(([label, value, font], i) => {
    const y = 78 + i * 13.5;
    c.text(label, LEFT, y, { font: i === 0 ? strong : medium, size: 9, ...ink });
    c.text(value, metaX, y, { font, size: 9, ...ink });
  });

  // Issuer (left) and Bill to (right)
  c.text(ISSUER.name, LEFT, 133.5, { font: strong, size: 9, ...ink });
  ["Eachanari, Coimbatore", "Tamil Nadu 641021", "India", "hello@logicintelligencetechnologies.in"].forEach((line, i) => {
    c.text(line, LEFT, 150 + i * 13.5, { font: regular, size: 9, ...ink });
  });
  c.text("MSME / Udyam", LEFT, 207.8, { font: regular, size: 9, ...ink });
  c.text(ISSUER.udyam, LEFT + widthOf("MSME / Udyam", regular, 9) + 6, 207.8, { font: regular, size: 9, ...ink });

  const billX = 250.8;
  c.text("Bill to", billX, 133.5, { font: strong, size: 9, ...ink });
  const bill = [
    r.payerName,
    r.payerOrganization?.trim() || null,
    r.payerEmail,
    r.payerWhatsapp?.trim() || null,
  ].filter((v): v is string => Boolean(v));
  bill.forEach((line, i) => {
    c.text(fit(line, regular, 9, RIGHT - billX), billX, 150 + i * 13.5, { font: regular, size: 9, ...ink });
  });

  // Headline
  const headline = kind === "receipt" ? `${total} paid on ${paidOn}` : `${total} paid on ${paidOn}`;
  c.text(headline, LEFT, 284.2, { font: strong, size: 13.5, ...ink });

  // Line-item table
  const cols = { qty: 387, unit: 457.5, tax: 507, amount: RIGHT };
  c.text("Description", LEFT, 321, { font: regular, size: 7.5, ...ink });
  c.textRight("Qty", cols.qty, 321, { font: regular, size: 7.5, ...ink });
  c.textRight("Unit price", cols.unit, 320.2, { font: regular, size: 7.5, ...ink });
  c.textRight("Tax", cols.tax, 321, { font: regular, size: 7.5, ...ink });
  c.textRight("Amount", cols.amount, 320.2, { font: regular, size: 7.5, ...ink });
  c.rect(LEFT, 328.5, RIGHT - LEFT, 0.7, { fill: BLACK });

  const itemLines = [
    ...wrap(`${r.eventTitle} – event pass`, regular, 9, 330),
    ...wrap(`${shortDate(r.eventStartsAt)}${r.venue ? ` · ${r.venue}` : ""} · food included`, regular, 9, 330),
  ].slice(0, 4);
  itemLines.forEach((line, i) => c.text(line, LEFT, 342.8 + i * 13.4, { font: regular, size: 9, ...ink }));
  c.textRight(String(qty), cols.qty, 342.8, { font: regular, size: 9, ...ink });
  c.textRight(inr(unitPaise), cols.unit, 342.8, { font: regular, size: 9, ...ink });
  c.textRight("0%", cols.tax, 342.8, { font: regular, size: 9, ...ink });
  c.textRight(total, cols.amount, 342.8, { font: regular, size: 9, ...ink });

  // Totals
  const lastItemBaseline = 342.8 + (itemLines.length - 1) * 13.4;
  let ty = Math.max(385.5, lastItemBaseline + 29.3);
  const totals: [string, string, PDFFont][] =
    kind === "receipt"
      ? [
          ["Subtotal", total, regular],
          ["Total", total, regular],
          ["Amount paid", total, regular],
        ]
      : [
          ["Subtotal", total, regular],
          ["Total", total, regular],
          ["Amount paid", `-${total}`, regular],
          ["Amount due", inr(0), strong],
        ];
  for (const [label, value, font] of totals) {
    c.rect(306, ty - 10.5, RIGHT - 306, 0.75, { fill: HAIRLINE });
    c.text(label, 306, ty, { font, size: 9, ...ink });
    c.textRight(value, RIGHT, ty, { font, size: 9, ...ink });
    ty += 14.25;
  }

  // Payment history (receipt only)
  if (kind === "receipt") {
    const heading = ty + 25.5;
    c.text("Payment history", LEFT, heading, { font: strong, size: 13.5, ...ink });
    const header = heading + 36;
    c.text("Payment method", LEFT, header, { font: regular, size: 7.5, ...ink });
    c.text("Date", 321, header, { font: regular, size: 7.5, ...ink });
    c.textRight("Amount paid", 454.5, header, { font: regular, size: 7.5, ...ink });
    c.textRight("Receipt number", RIGHT, header, { font: regular, size: 7.5, ...ink });
    c.rect(LEFT, header + 7.4, RIGHT - LEFT, 0.8, { fill: BLACK });

    const method = r.paymentMethod ? (METHOD_LABEL[r.paymentMethod.toLowerCase()] ?? r.paymentMethod) : "Online payment";
    const row = header + 24;
    c.text(method, LEFT, row, { font: regular, size: 9, ...ink });
    if (r.razorpayPaymentId) c.text(`Payment ID ${r.razorpayPaymentId}`, LEFT, row + 12, { font: regular, size: 7.5, ...ink });
    c.text(longDate(r.paidAt ?? new Date()), 321, row, { font: regular, size: 9, ...ink });
    c.textRight(total, 454.5, row, { font: regular, size: 9, ...ink });
    c.textRight(nums.receipt, RIGHT, row, { font: regular, size: 9, ...ink });
  }

  // Footer
  c.rect(LEFT, 731.2, RIGHT - LEFT, 0.8, { fill: HAIRLINE });
  c.textRight("Page 1 of 1", RIGHT, 754, { font: regular, size: 7.5, ...ink });

  doc.setTitle(kind === "receipt" ? `Receipt ${nums.receipt}` : `Invoice ${nums.invoice}`);
  doc.setAuthor(ISSUER.name);
  return doc.save();
}

export function buildReceiptPdf(r: ReceiptInput): Promise<Uint8Array> {
  return buildBillingDocument("receipt", r);
}

export function buildInvoicePdf(r: ReceiptInput): Promise<Uint8Array> {
  return buildBillingDocument("invoice", r);
}
