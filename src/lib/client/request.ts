/**
 * Browser requests to our own API. A request only counts as successful when the server answered with a success status
 * and a readable JSON body. Everything else (no connection, timeout, an error page, a rejected request) throws an
 * Error whose message is safe to show to the person using the page.
 */
export const OFFLINE_MESSAGE = "We could not reach the server, so this was not completed. Please check your internet connection and try again.";

type Json = Record<string, unknown>;

export async function requestJson<T extends object = Json>(url: string, init: RequestInit, fallback: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error(OFFLINE_MESSAGE);
  }
  const data: unknown = await response.json().catch(() => null);
  const body = data && typeof data === "object" && !Array.isArray(data) ? (data as Json) : null;
  const message = typeof body?.error === "string" && body.error ? body.error : null;
  if (response.status === 413) throw new Error(message ?? "This file is too large to upload. Please choose a smaller one.");
  if (!response.ok || message || body?.ok === false) throw new Error(message ?? fallback);
  if (!body) throw new Error(fallback);
  return body as T;
}

export function jsonInit(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The part of a response our screens use. Files are downloaded by plain links, not through this. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- same looseness as Response.json()
export type ApiResponse = Pick<Response, "ok" | "status" | "headers"> & { json(): Promise<any> };

/**
 * Drop-in replacement for fetch() against our own JSON API. A lost connection becomes a clear sentence instead of the
 * browser's "Failed to fetch", and an answer that is not JSON (an error page, a sign-in page) becomes a failed response,
 * so callers that check `response.ok` can never mistake it for a saved change.
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<ApiResponse> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new Error(OFFLINE_MESSAGE);
  }
  const { ok, status, headers } = response;
  const body: unknown = await Promise.resolve().then(() => response.json()).catch(() => null);
  if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
  if (body !== null && body !== undefined) return { ok, status, headers, json: async () => body };
  const error =
    status === 413
      ? "This file is too large to upload. Please choose a smaller one."
      : status === 429
        ? "Too many attempts. Please wait a moment and try again."
        : "The server could not complete this request. Please try again in a moment.";
  return { ok: false, status: ok ? 502 : status, headers, json: async () => ({ ok: false, error }) };
}
