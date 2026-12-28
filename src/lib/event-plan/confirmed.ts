import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { PLAN_CACHE } from "@/lib/event-plan/store";
import { createAnonClient } from "@/lib/supabase/anon";
import type { LooseRpc } from "@/lib/supabase/loose-rpc";
import { read } from "@/lib/supabase/read";

export interface ConfirmedDate { id: string; title: string; startsAt: string; endsAt: string; place: string; online: boolean }
type Row = Omit<ConfirmedDate, "startsAt" | "endsAt"> & { starts_at: string; ends_at: string };

/** Confirmed dates that have no page of their own yet. The admin calendar renews the list at once. */
export async function confirmedDates(): Promise<ConfirmedDate[]> {
  "use cache";
  cacheLife("hours");
  cacheTag(PLAN_CACHE);
  const client = createAnonClient() as unknown as LooseRpc | null;
  const rows = client ? (((await read(client.rpc("csc_confirmed_dates", {}))) ?? []) as Row[]) : [];
  // The list may be an hour old, so a date that has started in the meantime is left out by the page itself.
  return rows.map(({ starts_at, ends_at, ...row }) => ({ ...row, startsAt: starts_at, endsAt: ends_at }));
}
