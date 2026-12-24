/** Online sessions run on Google Meet. The link is private: only a checked-in attendee receives it. */

/** The community's own meeting room. Used when an online event has no meeting link of its own. */
export const CSC_MEETING_ROOM = "https://meet.google.com/vwg-hmsh-mrx";

/** Attendees can check in and join from one hour before the session starts. */
export const CHECK_IN_OPENS_BEFORE_MS = 60 * 60 * 1000;

export function hasOnlineSession(format: string | null | undefined): boolean {
  return format === "online" || format === "hybrid";
}

/** The meeting link of an event: the one from the event editor, a Meet link in the maps field, or the community's room. */
export function meetingUrlOf(event: { settings?: unknown; maps_url?: string | null }): string {
  const own = (event.settings as { onlineInfo?: unknown } | null | undefined)?.onlineInfo;
  if (typeof own === "string" && /^https:\/\//i.test(own.trim())) return own.trim();
  if (event.maps_url && /^https:\/\/meet\.google\.com\//i.test(event.maps_url)) return event.maps_url;
  return CSC_MEETING_ROOM;
}
