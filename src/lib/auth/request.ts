"use client";
import { apiFetch, errorText } from "@/lib/client/request";

/** Never log payloads: these requests contain credentials. */
export async function authRequest(action: string, body: object): Promise<{ ok?: boolean; error?: string; sessionsRevoked?: boolean }> {
  try {
    const response = await apiFetch(`/api/auth/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const result = await response.json();
    // A refused request must never look like a success, even when the server gave no reason.
    if (!response.ok && !result?.error) return { error: "This could not be completed. Please try again." };
    return result;
  } catch (error) { return { error: errorText(error, "Could not connect. Please try again.") }; }
}
