"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { SentState } from "./sent-state";

/**
 * Remembers in this browser that a form was sent, so that the page shows "already sent" instead of an empty form when the
 * person comes back. Only the name of the form, its random number, the time and a short note are kept: no name, email or
 * other personal data. The server checks again by email address and phone number, also on other devices. The form opens
 * again as soon as somebody has answered in the admin area.
 */
export interface SentForm {
  /** When the form was sent. */
  at: string;
  /** The random number of the entry, to ask whether it is answered. */
  id?: string;
  /** From this time on the form opens again. */
  until?: string;
  /** For example the time of the appointment. */
  note?: string;
}

const KEY = "csc:sent-forms";
const EVENT = "csc:sent-forms-changed";
const NOTHING = "{}";

function stored(): string {
  try {
    return window.localStorage.getItem(KEY) ?? NOTHING;
  } catch {
    return NOTHING; // The browser does not allow storage: the check on the server still works.
  }
}

/** What is stored for one form, or null when nothing is stored, it is unreadable or its time is over. */
export function readSent(raw: string, form: string, now = Date.now()): SentForm | null {
  try {
    const entry = (JSON.parse(raw) as Record<string, SentForm | undefined>)[form];
    if (!entry || Number.isNaN(Date.parse(entry.at))) return null;
    return entry.until && Date.parse(entry.until) <= now ? null : entry;
  } catch {
    return null;
  }
}

export function rememberSent(form: string, entry: Omit<SentForm, "at"> = {}): void {
  try {
    const all = JSON.parse(stored()) as Record<string, SentForm>;
    window.localStorage.setItem(KEY, JSON.stringify({ ...all, [form]: { at: new Date().toISOString(), ...entry } }));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* see stored() */
  }
}

const subscribe = (changed: () => void) => {
  window.addEventListener("storage", changed);
  window.addEventListener(EVENT, changed);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(EVENT, changed);
  };
};

/** The entry of a form that was sent from this browser. The first picture of the page, made on the server, never has one. */
export function useSentForm(form: string): SentForm | null {
  const raw = useSyncExternalStore(subscribe, stored, () => NOTHING);
  return raw === NOTHING ? null : readSent(raw, form);
}

/**
 * What a page should show: the form ("none"), "already sent" ("waiting"), "accepted", or the form with the note that the
 * last one was answered ("answered"). The server is asked only when something was sent from this browser.
 */
export function useSentState(form: string): { entry: SentForm | null; state: "none" | SentState } {
  const entry = useSentForm(form);
  const [answer, setAnswer] = useState<{ id: string; state: SentState } | null>(null);
  const id = entry?.id;
  useEffect(() => {
    if (!id) return;
    let here = true;
    fetch(`/api/forms/status?form=${encodeURIComponent(form.split(":")[0])}&id=${encodeURIComponent(id)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { state?: SentState } | null) => { if (here && data?.state) setAnswer({ id, state: data.state }); })
      .catch(() => undefined); // Without an answer the page keeps to what it remembers.
    return () => { here = false; };
  }, [form, id]);
  if (!entry) return { entry: null, state: "none" };
  return { entry, state: answer && answer.id === id ? answer.state : "waiting" };
}

/** This many days from now, for `until`. */
export const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

export const sentOn = (entry: SentForm) => new Date(entry.at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
