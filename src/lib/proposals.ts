/**
 * Proposals from the public forms are stored as drafts, and the proposer's contact details are written into the text so
 * that administrators can reach them. These helpers remove those details before anything is shown to the public.
 */

/** Removes the organiser block of an event proposal, the contributor block of a resource and the contact block of a collaboration. */
export function stripProposalContact(text: string | null | undefined): string {
  let out = text ?? "";
  if (out.startsWith("[COMMUNITY EVENT PROPOSAL")) {
    const start = out.indexOf("Outline & Agenda:");
    out = start >= 0 ? out.slice(start + "Outline & Agenda:".length) : "";
    const support = out.indexOf("\n\nSupport Requested from CSC:");
    if (support >= 0) out = out.slice(0, support);
  }
  if (out.startsWith("### Contributor & Context")) {
    const marker = "### Resource Content & Playbook";
    const start = out.indexOf(marker);
    out = start >= 0 ? out.slice(start + marker.length) : "";
  }
  const contact = out.indexOf("### Contact Information");
  if (contact >= 0) out = out.slice(0, contact);
  return out.trim();
}

export function cleanProposalTitle(title: string | null | undefined, fallback: string): string {
  return (title ?? "").replace(/^\[Proposal\]\s*/i, "").trim() || fallback;
}
