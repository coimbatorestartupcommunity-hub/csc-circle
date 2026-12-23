import { getWebsiteMaintenanceConfig } from "@/lib/services/system-settings";

/**
 * Rules for the website-wide maintenance mode, used by src/proxy.ts.
 * While it is on, only administrators can open the site. The few addresses below stay reachable, because
 * administrators need them to sign in, and payments, WhatsApp and scheduled jobs must not lose anything.
 */

const OPEN_PAGES = ["/maintenance", "/login", "/forgot-password", "/reset-password", "/auth", "/admin/accept-invitation"];

const OPEN_APIS = [
  "/api/webhooks",
  "/api/internal",
  "/api/health",
  "/api/maintenance/status",
  "/api/auth",
  "/api/member/header",
  "/api/admin/invitations/accept",
  "/api/admin/invitations/exchange",
  // A person who paid just before maintenance began returns through this address, and it confirms the payment.
  "/api/payments/cashfree/callback",
  "/api/pass-qr",
];

const under = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

export function isOpenDuringMaintenance(pathname: string): boolean {
  if (pathname === "/api/auth/signup") return false;
  return [...OPEN_PAGES, ...OPEN_APIS].some((base) => under(pathname, base));
}

const CACHE_MS = 10_000;
const LOOKUP_LIMIT_MS = 2_500;
let cached: { until: number; value: Promise<{ active: boolean; endsAt: number | null }> } | null = null;

async function readState(): Promise<{ active: boolean; endsAt: number | null }> {
  try {
    const config = await Promise.race([
      getWebsiteMaintenanceConfig(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), LOOKUP_LIMIT_MS)),
    ]);
    return { active: Boolean(config?.enabled), endsAt: config?.unlockEpochMs ?? null };
  } catch {
    return { active: false, endsAt: null };
  }
}

/** Remembers the answer for ten seconds, so page loads do not each wait for a lookup. The end time is always exact. */
export async function getMaintenanceState(): Promise<{ active: boolean; endsAt: number | null }> {
  if (!cached || cached.until <= Date.now()) cached = { until: Date.now() + CACHE_MS, value: readState() };
  const state = await cached.value;
  return state.active && state.endsAt !== null && Date.now() >= state.endsAt ? { active: false, endsAt: null } : state;
}

/** For tests. */
export function clearMaintenanceStateCache(): void {
  cached = null;
}
