import { describe, expect, it } from "vitest";
import { listAttendees, ticketAmounts, tidyName, type BookingPeople } from "../src/lib/finance/attendees";

const booking = (over: Partial<BookingPeople>): BookingPeople => ({
  full_name: "Meera K", email: "meera@example.com", whatsapp: "+919876543210", organization: "Sample Jewellery",
  attendee_count: 1, additional_attendee_names: null, dietary_accessibility_notes: null, ...over,
});

describe("the people behind a payment", () => {
  it("lists one person for a single ticket", () => {
    expect(listAttendees(booking({}))).toEqual([
      { name: "Meera K", email: "meera@example.com", phone: "+919876543210", organization: "Sample Jewellery" },
    ]);
  });

  it("lists everyone on a group booking with their own details", () => {
    const people = listAttendees(booking({
      attendee_count: 4,
      additional_attendee_names: "Guest One\nGuest Two\nguest three",
      dietary_accessibility_notes:
        "No nuts, please\n\nGroup Attendees:\n[Attendee 2] Guest One | one@example.com | 9876500001 | First Company | Working Professional\n" +
        "[Attendee 3] Guest Two | two@example.com | +91 98765 00002 | Second | Third Company | Startup Founder / Co-Founder\n" +
        "[Attendee 4] guest three | three@example.com | 9876500003 | NA | Student",
    }));
    expect(people.map((p) => p.name)).toEqual(["Meera K", "Guest One", "Guest Two", "Guest Three"]);
    expect(people.map((p) => p.email)).toEqual(["meera@example.com", "one@example.com", "two@example.com", "three@example.com"]);
    expect(people.map((p) => p.phone)).toEqual(["+919876543210", "9876500001", "+91 98765 00002", "9876500003"]);
    expect(people.map((p) => p.organization)).toEqual(["Sample Jewellery", "First Company", "Second | Third Company", null]);
  });

  it("keeps older bookings that only have the names, on one line or several", () => {
    const names = (raw: string) => listAttendees(booking({ attendee_count: 3, additional_attendee_names: raw })).map((p) => p.name);
    expect(names("Guest One\nGuest Two")).toEqual(["Meera K", "Guest One", "Guest Two"]);
    expect(names("Guest One, Guest Two")).toEqual(["Meera K", "Guest One", "Guest Two"]);
    expect(names("Guest One; Guest Two")).toEqual(["Meera K", "Guest One", "Guest Two"]);
  });

  it("always lists as many people as there are tickets, and never loses a name", () => {
    expect(listAttendees(booking({ attendee_count: 3, additional_attendee_names: "Guest One" })).map((p) => p.name))
      .toEqual(["Meera K", "Guest One", "Name not given"]);
    expect(listAttendees(booking({ attendee_count: 2, additional_attendee_names: "Guest One\nGuest Two" })).map((p) => p.name))
      .toEqual(["Meera K", "Guest One, Guest Two"]);
    expect(listAttendees(booking({ full_name: "  ", attendee_count: 1 }))[0].name).toBe("Name not given");
  });

  it("does not print an email address or 'NA' as an organisation", () => {
    for (const organization of ["someone@example.com", "NA", "n/a", "Nil", "-", "  ", null]) {
      expect(listAttendees(booking({ organization }))[0].organization, String(organization)).toBeNull();
    }
    expect(listAttendees(booking({ organization: "Noni Foods" }))[0].organization).toBe("Noni Foods");
  });

  it("writes names as names", () => {
    expect(tidyName("priya  s")).toBe("Priya S");
    expect(tidyName("PRIYA S")).toBe("Priya S");
    expect(tidyName("K. N. Reyash")).toBe("K. N. Reyash");
    expect(tidyName("Niveethini M C")).toBe("Niveethini M C");
    expect(tidyName("ரேவதி")).toBe("ரேவதி");
  });

  it("splits a payment into ticket amounts that always add up", () => {
    expect(ticketAmounts(319_600, 4)).toEqual([79_900, 79_900, 79_900, 79_900]);
    expect(ticketAmounts(100, 3)).toEqual([34, 33, 33]);
    expect(ticketAmounts(79_900, 1)).toEqual([79_900]);
  });
});
