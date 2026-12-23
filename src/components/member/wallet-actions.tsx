"use client";

import * as React from "react";
import { X, CheckCircle2, Shield, WifiOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PASS_QR_STYLE } from "@/lib/member/qr";

interface WalletActionsProps {
  type: "member" | "event";
  idOrRegId?: string;
  memberNumber?: string;
  fullName?: string;
  designation?: string;
  startupName?: string;
  qrPayload?: string;
  eventTitle?: string;
  eventDate?: string;
  eventLocation?: string;
}

export function WalletActions({
  type,
  idOrRegId,
  memberNumber,
  fullName,
  designation,
  startupName,
  qrPayload,
  eventTitle,
}: WalletActionsProps) {
  const [showOfflineModal, setShowOfflineModal] = React.useState(false);
  const [offlineQr, setOfflineQr] = React.useState<string | null>(null);

  // Pre-generate offline QR in client memory for instant zero-network entry
  React.useEffect(() => {
    if (!qrPayload) return;
    import("qrcode").then((QRCode) => {
      QRCode.toDataURL(qrPayload, { ...PASS_QR_STYLE, width: 1024 })
        .then((url) => setOfflineQr(url))
        .catch(() => {});
    });
  }, [qrPayload]);

  return (
    <div className="flex flex-col gap-2.5 w-full">
      {/* Offline Digital Pass Button — Touch/click opens pass directly on website with zero network required, no download */}
      <button
        type="button"
        onClick={() => setShowOfflineModal(true)}
        className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-brand-border bg-brand-cloud/70 px-4 text-xs sm:text-sm font-semibold text-brand-ink transition hover:bg-brand-cloud hover:border-brand-border/80 active:scale-98 cursor-pointer shadow-2xs"
      >
        <WifiOff className="size-4 text-brand-accent shrink-0" />
        <span>Open Offline Digital Pass (Instant Entry)</span>
      </button>

      {/* Screen-Only Digital Pass Modal — Opens on touch, works offline without network, zero downloads */}
      {showOfflineModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md animate-fade-in">
          <div className="relative flex w-full max-w-sm flex-col items-center rounded-3xl bg-white p-6 sm:p-7 shadow-2xl ring-1 ring-white/20">
            <button
              type="button"
              onClick={() => setShowOfflineModal(false)}
              className="absolute top-4 right-4 rounded-full p-2 text-neutral-500 hover:bg-neutral-100 hover:text-black cursor-pointer"
              aria-label="Close offline digital pass"
            >
              <X className="size-5" />
            </button>

            <div className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
              <CheckCircle2 className="size-3.5 text-emerald-600" />
              <span>Offline Verified Entry Pass</span>
            </div>

            <h3 className="mt-4 text-center text-xl font-bold tracking-tight text-neutral-900">
              {type === "member" ? fullName || "CSC Member" : eventTitle || "CSC Event Pass"}
            </h3>
            <p className="font-mono text-xs font-semibold text-neutral-600">
              {type === "member" ? memberNumber : `UID: ${memberNumber || idOrRegId}`}
            </p>
            {designation && (
              <p className="text-xs font-medium text-brand-accent">
                {designation} {startupName ? `· ${startupName}` : ""}
              </p>
            )}

            {/* High-contrast QR Scanner Container */}
            <div className="mt-5 flex flex-col items-center rounded-2xl border-2 border-black bg-white p-3 shadow-sm">
              {offlineQr ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={offlineQr}
                  alt="Offline Admission QR Code"
                  className="size-56 [image-rendering:pixelated]"
                />
              ) : (
                <div className="flex size-56 items-center justify-center">
                  <Loader2 className="size-8 animate-spin text-neutral-400" />
                </div>
              )}
              <span className="mt-1 font-mono text-[10px] tracking-widest text-neutral-500 uppercase">
                Present to Entrance Scanner
              </span>
            </div>

            <div className="mt-4 flex flex-col items-center gap-1 text-center text-xs text-neutral-600">
              <div className="flex items-center gap-1.5 font-medium text-neutral-900">
                <Shield className="size-4 text-emerald-600" />
                <span>Zero Network Required on Site</span>
              </div>
              <p className="text-[11px] text-neutral-500">
                Kiosks and volunteer scanners verify cryptographic hash offline.
              </p>
            </div>

            {/* Pure Close / Done action — Zero downloads */}
            <Button
              type="button"
              onClick={() => setShowOfflineModal(false)}
              className="mt-5 w-full rounded-2xl bg-neutral-900 text-white hover:bg-black font-semibold text-xs h-10 cursor-pointer"
            >
              Done
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
