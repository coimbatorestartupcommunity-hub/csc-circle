/** Address of an event's cover. Uploaded covers are private files served by the cover route, the others are part of the site. */
export function eventCoverUrl(eventId: string, coverImage: string | null | undefined): string | undefined {
  if (!coverImage) return undefined;
  return /^event-covers\/[0-9a-f-]{36}\.webp$/i.test(coverImage) ? `/api/admin/events/cover?event=${eventId}` : coverImage;
}
