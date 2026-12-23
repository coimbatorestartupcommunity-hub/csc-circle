"use client";
import { apiFetch, errorText } from "@/lib/client/request";

export async function memberRequest(action: string, values: object): Promise<{ ok?: boolean; id?: string; error?: string }> {
  try {
    const response = await apiFetch(`/api/member/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
    const result = await response.json();
    // A refused request must never look like a success, even when the server gave no reason.
    if (!response.ok && !result?.error) return { error: "This could not be completed. Please try again." };
    return result;
  } catch (error) { return { error: errorText(error, "Could not connect. Please try again.") }; }
}
