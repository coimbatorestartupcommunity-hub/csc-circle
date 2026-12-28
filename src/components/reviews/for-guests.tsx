"use client";

import * as React from "react";
import { apiFetch } from "@/lib/client/request";

type Mine = { kind: string; id: string; reviewed: boolean }[];

/** Asked once per visit of the website, and only for people who are signed in. */
let mine: Promise<Mine> | null = null;
function loadMine(): Promise<Mine> {
  if (!/(^|;\s*)sb-[^=]+-auth-token/.test(document.cookie)) return Promise.resolve([]);
  mine ??= apiFetch("/api/member/activities", { cache: "no-store" })
    .then(async (response) => (response.ok ? ((await response.json()).activities ?? []) : []))
    .catch(() => {
      mine = null;
      return [];
    });
  return mine;
}

/** Shows its content only to people who took part in this event or collaboration and have not reviewed it yet. Everybody else sees the fallback. */
export function ForGuests({ eventId, collaborationId, fallback = null, children }: { eventId?: string; collaborationId?: string; fallback?: React.ReactNode; children: React.ReactNode }) {
  const [tookPart, setTookPart] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    void loadMine().then((list) => {
      if (active) setTookPart(list.some((one) => !one.reviewed && (one.kind === "event" ? one.id === eventId : one.id === collaborationId)));
    });
    return () => {
      active = false;
    };
  }, [eventId, collaborationId]);
  return <>{tookPart ? children : fallback}</>;
}
