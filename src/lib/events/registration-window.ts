export const WOMEN_NETWORKING_REGISTRATION_CUTOFF =
  "2026-12-19T00:00:00+05:30";

export function isRegistrationDeadlinePassed(
  deadline: string | null | undefined,
  now: number = Date.now(),
): boolean {
  return Boolean(deadline && Date.parse(deadline) <= now);
}

export function isWomenNetworkingRegistrationOpen(
  now: number = Date.now(),
): boolean {
  return now < Date.parse(WOMEN_NETWORKING_REGISTRATION_CUTOFF);
}
