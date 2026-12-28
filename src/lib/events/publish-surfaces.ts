export function buildEventNoticeContent(event: { title: string; summary: string; description: string }) {
  const message = (event.summary.trim() || event.description.trim()).slice(0, 500);
  return { title: event.title, message, buttonLabel: "View Event" as const };
}
