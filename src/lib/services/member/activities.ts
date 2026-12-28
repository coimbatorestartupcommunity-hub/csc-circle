import "server-only";

import { cache } from "react";
import type { LooseRpc } from "@/lib/supabase/loose-rpc";
import { read } from "@/lib/supabase/read";
import { createClient } from "@/lib/supabase/server";

/** An event or a collaboration in which the signed-in member took part, and which is over. */
export interface Activity { kind: "event" | "collaboration"; id: string; title: string; reviewed: boolean }

/** The database decides who took part. It uses the same rule when a review is saved. */
export const myActivities = cache(async (): Promise<Activity[]> => {
  const db = (await createClient()) as unknown as LooseRpc;
  return ((await read(db.rpc("csc_my_activities", {}))) ?? []) as Activity[];
});
