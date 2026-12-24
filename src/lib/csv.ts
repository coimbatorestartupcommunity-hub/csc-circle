import { displayPhone } from "@/lib/phone/key";

/** Lists for spreadsheets. Every CSV download is made here, so they all open correctly in Excel and Google Sheets. */

/** One cell. Text that a spreadsheet would read as a formula gets an apostrophe, so it can never run anything. */
export function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  if (/^[\s\u0000-\u001f]*[=+@\-]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

/** "(+91) 98765 43210". The brackets keep the number as text without an apostrophe in front of it. */
export function csvPhone(value: string | null | undefined): string {
  const phone = displayPhone(value);
  if (!phone) return value?.trim() ?? "";
  return phone.startsWith("+91 ") ? phone.replace("+91", "(+91)") : `(${phone})`;
}

/** "2026-12-24 16:52" in India time. Spreadsheets read this as a date, so the column can be sorted. */
export function csvDateTime(value: string | null | undefined): string {
  if (!value || Number.isNaN(Date.parse(value))) return "";
  return new Date(value).toLocaleString("sv-SE", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" });
}

/** The mark at the start tells Excel that the text is UTF-8, so Tamil letters and the rupee sign stay intact. */
export function csvText(rows: readonly (readonly unknown[])[]): string {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

/** Today's date in India, for file names. */
export function fileDate(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function csvResponse(filename: string, rows: readonly (readonly unknown[])[]): Response {
  return new Response(csvText(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]+/g, "_")}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
