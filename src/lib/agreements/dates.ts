export function getTodayIstDate(now: Date = new Date()) : string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]),
  );
  return `${values.year}-${values.month}-${values.day}`;
}

/** "2026-12-04" becomes "4 December 2026", so agreements read like a contract. Anything else is returned unchanged. */
export function formatLongDate(value?: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value ?? "";
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** "27 November 2026", in Indian time. */
export function formatIndianDate(iso?: string | null): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

/** "27 November 2026, 4:11 am IST" */
export function formatSignedTime(iso?: string | null, seconds = false): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "";
  const time = new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), hour12: true, timeZone: "Asia/Kolkata" });
  return `${formatIndianDate(iso)}, ${time.replace(/\u202f/g, " ")} IST`;
}

/** "19 December 2026 (Saturday), 4:00 pm to 7:00 pm IST" from the values of a date and two time fields. */
export function formatEventSchedule(date: string, start?: string, end?: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "";
  const weekday = new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const clock = (value: string) => {
    const [hours, minutes] = value.split(":").map(Number);
    return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`;
  };
  const times = start && end ? `, ${clock(start)} to ${clock(end)} IST` : start ? `, from ${clock(start)} IST` : "";
  return `${formatLongDate(date)} (${weekday})${times}`;
}
