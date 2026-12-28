import "server-only";

import { PARTNER_PLACES, type PartnerContact } from "@/lib/partners/rules";
import { Booklet, type Cell } from "@/lib/pdf/booklet";
import { teamAddress } from "@/lib/team/addresses";

const COLUMNS = [{ title: "Name", width: 33 }, { title: "Contact", width: 30 }, { title: "Tick when done", width: 17 }, { title: "Who calls, answer", width: 20 }];
const host = (link: string) => link.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "").replace(/^(linkedin\.com\/in\/)([^/]+).*$/, "$1$2");

export interface CallListExtras {
  /** What to say on the phone, printed before the list. */
  script?: { title: string; text: string }[];
  closing?: { title: string; list: string[] }[];
}

/** The contacts as a list to work with on the phone, the most important ones first and the others by place. */
export async function callListPdf(contacts: PartnerContact[], extras: CallListExtras = {}, today = new Date()): Promise<Uint8Array> {
  const made = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(today);
  const book = await Booklet.create({ title: "Contacts and Call List", subtitle: "Communities, incubators and colleges in Coimbatore and the districts around it", meta: `Working copy of ${made}, for the CSC team`, content: [contacts, extras] });
  const row = (contact: PartnerContact): Cell[] => {
    const reached = contact.state !== "new";
    return [
      [`**${contact.name}**`, contact.about].filter(Boolean).join("\n"),
      [contact.phone, contact.email, contact.instagram ? `Instagram ${contact.instagram}` : "", contact.link ? host(contact.link) : ""].filter(Boolean).join("\n") || { text: "No public contact found", muted: true },
      { boxes: [{ label: "Called", done: reached }, { label: "Answered", done: ["answered", "agreed", "declined"].includes(contact.state) }, { label: "Confirmed", done: contact.state === "agreed" }] },
      contact.responsible ? { text: [teamAddress(contact.responsible)?.name ?? contact.responsible, contact.nextStep].filter(Boolean).join("\n") } : { lines: 2 },
    ];
  };
  const section = (title: string, list: PartnerContact[]) => {
    if (!list.length) return;
    const rows = list.map(row);
    book.heading(title, Math.min(book.tableHeight(COLUMNS, rows.slice(0, 2)), 400));
    book.table(COLUMNS, rows, 8);
  };
  for (const part of extras.script ?? []) {
    book.heading(part.title, 90);
    book.quote("", part.text);
  }
  section("Call these first", contacts.filter((contact) => contact.priority));
  for (const place of PARTNER_PLACES) section(place, contacts.filter((contact) => !contact.priority && contact.place === place));
  for (const part of extras.closing ?? []) {
    book.heading(part.title, 60);
    book.list(part.list);
  }
  return book.save("CSC Contacts and Call List");
}
