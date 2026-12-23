/** The name to greet someone with. Leading initials are skipped, so "S Vikash" is greeted as "Vikash" and not as "S". */
export function greetingName(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  return parts.find((part) => !part.includes(".") && [...part].length > 1) ?? (parts.join(" ") || "there");
}
