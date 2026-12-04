/** Masks contact details shown on the /pay review page, which can be opened by anyone holding the link. */

export function maskEmail(email: string): string {
  const [local, domain] = email.trim().split("@");
  if (!domain) return "••••";
  const keep = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${keep}${"•".repeat(Math.max(3, local.length - keep.length))}@${domain}`;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 6) return "••••";
  const last = digits.slice(-4);
  const country = digits.length > 10 ? `+${digits.slice(0, digits.length - 10)} ` : "";
  return `${country}${"•".repeat(6)} ${last}`;
}

/** "founder" or "startup_founder" becomes "Startup Founder". Values that already read well pass through. */
export function prettyRole(role: string): string {
  const cleaned = role.replace(/[_-]+/g, " ").trim();
  return /[A-Z]/.test(cleaned) ? cleaned : cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
}
