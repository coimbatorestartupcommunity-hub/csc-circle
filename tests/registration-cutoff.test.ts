import { describe, expect, it } from "vitest";
import {
  isRegistrationDeadlinePassed,
  isWomenNetworkingRegistrationOpen,
  WOMEN_NETWORKING_REGISTRATION_CUTOFF,
} from "../src/lib/events/registration-window";

describe("Women Networking registration cutoff", () => {
  it("is open before midnight on 19 December 2026 IST", () => {
    expect(isWomenNetworkingRegistrationOpen(Date.parse("2026-12-18T23:59:59.999+05:30"))).toBe(true);
  });

  it("closes exactly at midnight and remains closed after it", () => {
    const cutoff = Date.parse(WOMEN_NETWORKING_REGISTRATION_CUTOFF);
    expect(isWomenNetworkingRegistrationOpen(cutoff)).toBe(false);
    expect(isWomenNetworkingRegistrationOpen(cutoff + 1)).toBe(false);
  });

  it("uses a deadline boundary where equality closes registration", () => {
    const deadline = WOMEN_NETWORKING_REGISTRATION_CUTOFF;
    const cutoff = Date.parse(deadline);
    expect(isRegistrationDeadlinePassed(deadline, cutoff - 1)).toBe(false);
    expect(isRegistrationDeadlinePassed(deadline, cutoff)).toBe(true);
  });
});
