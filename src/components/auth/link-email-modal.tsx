"use client";

import * as React from "react";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { EmailCodeForm } from "@/components/auth/email-code-form";

/** Shown after a first sign-in with a mobile number: the account needs an email address for passes and receipts. */
export function LinkEmailModal({ isOpen, nextUrl = "/profile" }: { isOpen: boolean; nextUrl?: string }) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm animate-in fade-in duration-200">
      <div role="dialog" aria-modal="true" aria-labelledby="link-email-title" className="w-full max-w-md rounded-3xl bg-white p-6 text-left shadow-2xl ring-1 ring-slate-200/80 animate-in zoom-in-95 duration-200 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
            <ShieldCheck className="size-6" />
          </span>
          <div>
            <h2 id="link-email-title" className="text-lg font-bold text-slate-900">Add Your Email Address</h2>
            <p className="text-xs font-medium text-slate-500">One account for your mobile number and email</p>
          </div>
        </div>

        <p className="mt-4 mb-5 text-sm leading-relaxed text-slate-600">
          <strong>Already a member?</strong> Enter the email address of your CSC Circle account and we will add this mobile number to it. New here? Enter the address where you want to receive your passes and receipts.
        </p>

        <EmailCodeForm
          idPrefix="link"
          onDone={(result) => {
            toast.success(result.joined ? "Welcome back. Your mobile number is now part of your account." : "Your email address is saved.");
            // A full page load, because the browser may now be signed in to the member's existing account.
            window.location.assign(result.signedIn ? nextUrl : "/login");
          }}
        />

        <form action="/auth/signout" method="post" className="mt-4 text-center">
          <button type="submit" className="text-xs text-slate-500 underline underline-offset-2 hover:text-slate-700">Sign out</button>
        </form>
      </div>
    </div>
  );
}
