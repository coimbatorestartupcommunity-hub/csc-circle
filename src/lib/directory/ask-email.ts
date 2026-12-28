import { emailConfiguration } from "@/lib/notifications/config";
import { renderMerakiEditorialEmail } from "@/lib/notifications/template-meraki";
import { escapeHtml, htmlDetails } from "@/lib/notifications/templates";

/** Asks somebody who answered the member survey whether the startup may appear in the Founder Directory. */
export function directoryQuestionMessage(input: { name: string; token: string; isMember: boolean; business: string; industry: string | null; city: string | null }) {
  const c = emailConfiguration();
  const link = `${c.base}/directory-choice?card=${encodeURIComponent(input.token)}`;
  const heading = "May We Show Your Startup?";
  const greeting = `Hello ${input.name.trim().slice(0, 100)},`;
  const body = input.isMember
    ? "Thank you for answering our member survey. We are filling the Founder Directory, so that founders, investors and partners in Coimbatore can find you.\n\nYour card already shows what your public CSC Profile shows. With your permission, we add your startup, its industry and stage, and your description from the survey. You can read and change the text first. It takes one minute."
    : "Thank you for answering our member survey. We are filling the Founder Directory, so that founders, investors and partners in Coimbatore can find you.\n\nWith your permission, your card shows your name, your startup, your city, the industry, the stage and your description from the survey. You can read and change the text first. It takes one minute.";
  const rows: [string, string][] = [["Startup or idea", input.business], ...(input.industry ? [["Industry", input.industry] as [string, string]] : []), ...(input.city ? [["City", input.city] as [string, string]] : [])];
  const promises = ["Your phone number and email address are never shown.", "Without your yes, we do not publish your survey answers.", "You can change your decision with the same link at any time."];
  const membership = `Membership of CSC is free. Join with this email address, and your card also shows your photo and the CSC Member badge: ${c.base}/membership`;
  const text = [heading, greeting, body, rows.map(([label, value]) => `${label}: ${value}`).join("\n"), `See My Card and Decide: ${link}`, promises.map((one) => `- ${one}`).join("\n"), ...(input.isMember ? [] : [membership]), `Questions? ${c.support}`].join("\n\n");
  const html = renderMerakiEditorialEmail({
    base: c.base, support: c.support, headline: heading, greeting, body, buttonText: "See My Card and Decide", buttonUrl: link,
    htmlDetailsContent: htmlDetails(rows, "Your Answers from the Survey"),
    // The design has its button below the leadership team. This question needs one that is seen at once.
    customMarkup: `<div style="text-align:center;margin:4px 0 22px;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:14px 30px;background-color:#C4D7ED;color:#2A4365;font-size:14px;font-weight:700;letter-spacing:0.04em;text-decoration:none;border-radius:999px;box-shadow:0 3px 8px rgba(196,215,237,0.5);">See My Card and Decide &rarr;</a></div><div style="margin:0 0 18px;padding:14px 18px;border-radius:12px;background:#FAF8F5;border-left:4px solid #7D8B53;color:#2D3748;font-size:13px;line-height:22px;text-align:left;box-sizing:border-box;">${promises.map((one) => `<p style="margin:0 0 6px;">✦ ${escapeHtml(one)}</p>`).join("")}${input.isMember ? "" : `<p style="margin:10px 0 0;">Membership of CSC is free. <a href="${escapeHtml(`${c.base}/membership`)}" style="color:#0F766E;font-weight:700;">Join with this email address</a>, and your card also shows your photo and the CSC Member badge.</p>`}</div>`,
    thumbtackNote: "The right introduction often starts with being easy to find.",
  });
  return { subject: "CSC Circle — May We Show Your Startup in the Founder Directory?", text, html };
}
