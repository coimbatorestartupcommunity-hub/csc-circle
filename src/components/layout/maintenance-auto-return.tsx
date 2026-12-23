"use client";

import { useEffect } from "react";

/** Takes waiting visitors back to the website by itself once maintenance ends. */
export function MaintenanceAutoReturn({ unlockEpochMs }: { unlockEpochMs: number | null }) {
  useEffect(() => {
    let stopped = false;
    const check = async () => {
      const data = await fetch("/api/maintenance/status", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
      if (!stopped && data && data.maintenance === false) window.location.replace("/");
    };
    const repeat = setInterval(check, 60_000);
    const wait = unlockEpochMs ? unlockEpochMs - Date.now() + 2_000 : -1;
    // Browsers cannot hold a timer longer than about 24 days; the repeating check covers longer waits.
    const atEnd = wait > 0 && wait < 2_000_000_000 ? setTimeout(check, wait) : undefined;
    return () => {
      stopped = true;
      clearInterval(repeat);
      if (atEnd) clearTimeout(atEnd);
    };
  }, [unlockEpochMs]);
  return null;
}
