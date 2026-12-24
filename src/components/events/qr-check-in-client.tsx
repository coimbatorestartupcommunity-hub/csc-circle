"use client";

import * as React from "react";
import Link from "next/link";
import { BrowserQRCodeReader, type IScannerControls } from "@zxing/browser";
import {
  AlertCircle,
  Calendar,
  Camera,
  CameraOff,
  CheckCircle2,
  ExternalLink,
  Loader2,
  LogIn,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "cn";
import { apiFetch, errorText } from "@/lib/client/request";
import { siteConfig } from "@/lib/content/site";
import { formatDateTime, formatEventRange } from "@/lib/format";
import { passKeyFromText } from "@/lib/events/pass-text";

export interface OnlineSession {
  title: string;
  slug: string;
  startsAt: string;
  endsAt: string;
  coverImage?: string;
}

type Step = "upload" | "decoding" | "verifying" | "success" | "notice";
type NoticeKind = "early" | "concluded" | "in_person_only" | "cancelled" | "sign_in" | "none" | "error";

interface CheckInAnswer {
  ok: boolean;
  status?: string;
  error?: string;
  opensAt?: string;
  eventTitle?: string;
  eventSlug?: string;
  startsAt?: string;
  endsAt?: string;
  attendeeName?: string;
  reference?: string;
  meetingUrl?: string;
  alreadyCheckedIn?: boolean;
}

interface Notice {
  kind: NoticeKind;
  message: string;
  opensAt?: string;
  session?: OnlineSession;
}

const NOTICE_TITLES: Record<NoticeKind, string> = {
  early: "Check-In Opens One Hour Before the Session",
  concluded: "This Session Is Over",
  in_person_only: "In-Person Event",
  cancelled: "Nothing to Join",
  sign_in: "Please Sign In First",
  none: "No Online Session Right Now",
  error: "Check-In Did Not Work",
};

/** Online check-in: the attendee shows the QR pass, and gets the private meeting link. */
export function QrCheckInClient({
  initialToken,
  session,
  opensAt,
}: {
  initialToken?: string;
  /** The session this page is about: the one on the pass, or the next online session. */
  session: OnlineSession | null;
  /** Set while check-in for this session is still closed. */
  opensAt?: string;
}) {
  const [step, setStep] = React.useState<Step>(initialToken ? "verifying" : session && !opensAt ? "upload" : "notice");
  const [notice, setNotice] = React.useState<Notice | null>(
    session
      ? opensAt
        ? { kind: "early", message: "Please come back when check-in opens, with the QR pass from your confirmation email.", opensAt, session }
        : null
      : { kind: "none", message: "There is no online session to check in for at the moment. Upcoming events are listed on the events page." },
  );
  const [errorMessage, setErrorMessage] = React.useState("");
  const [successData, setSuccessData] = React.useState<CheckInAnswer | null>(null);
  const [countdown, setCountdown] = React.useState(3);
  const [cameraActive, setCameraActive] = React.useState(false);
  const [manualInput, setManualInput] = React.useState("");

  // The meeting opens in this tab. A new tab opened by a timer is stopped by most browsers.
  React.useEffect(() => {
    if (step !== "success" || !successData?.meetingUrl) return;
    if (countdown <= 0) {
      window.location.assign(successData.meetingUrl);
      return;
    }
    const timer = setTimeout(() => setCountdown((current) => current - 1), 1000);
    return () => clearTimeout(timer);
  }, [step, countdown, successData]);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const controlsRef = React.useRef<IScannerControls | null>(null);

  const stopCamera = React.useCallback(() => {
    try {
      controlsRef.current?.stop();
    } catch {}
    controlsRef.current = null;
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks?.().forEach((t) => t.stop());
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  React.useEffect(() => stopCamera, [stopCamera]);

  const showAnswer = React.useCallback((data: CheckInAnswer) => {
    if (data.ok) {
      setSuccessData(data);
      setCountdown(3);
      setStep("success");
      return;
    }
    const kind: NoticeKind = data.status && data.status in NOTICE_TITLES ? (data.status as NoticeKind) : "error";
    setNotice({
      kind,
      message: data.error || "We could not verify your pass. Please try again.",
      opensAt: data.opensAt,
      session: data.eventTitle && data.eventSlug && data.startsAt && data.endsAt
        ? { title: data.eventTitle, slug: data.eventSlug, startsAt: data.startsAt, endsAt: data.endsAt }
        : undefined,
    });
    setStep("notice");
  }, []);

  const requestCheckIn = React.useCallback(async (token: string, signal?: AbortSignal) => {
    try {
      const response = await apiFetch("/api/events/check-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        signal,
      });
      const data = (await response.json()) as CheckInAnswer;
      if (!signal?.aborted) showAnswer(data);
    } catch (error) {
      if (!signal?.aborted) showAnswer({ ok: false, error: errorText(error, "The check-in could not be completed. Please try again.") });
    }
  }, [showAnswer]);

  const verifyToken = React.useCallback(async (token: string) => {
    stopCamera();
    setErrorMessage("");
    setStep("verifying");
    await requestCheckIn(token);
  }, [requestCheckIn, stopCamera]);

  // Opened with the link from the pass: check in at once.
  React.useEffect(() => {
    if (!initialToken) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void requestCheckIn(initialToken, controller.signal), 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [initialToken, requestCheckIn]);

  // Reads the QR code from an uploaded picture, in the browser.
  async function handleFileSelect(file: File) {
    if (!file) return;

    setStep("decoding");
    setErrorMessage("");

    try {
      const reader = new FileReader();

      reader.onload = async (e) => {
        const dataUrl = e.target?.result as string;
        if (!dataUrl) {
          setErrorMessage("Could not read image file. Please try another image.");
          setStep("upload");
          return;
        }

        try {
          const qrReader = new BrowserQRCodeReader();
          const result = await qrReader.decodeFromImageUrl(dataUrl);
          const rawText = result.getText();
          if (!passKeyFromText(rawText)) {
            setErrorMessage("This picture shows a QR code, but not one of a CSC event pass.");
            setStep("upload");
            return;
          }

          await verifyToken(rawText);
        } catch (decodeErr) {
          console.warn("QR_DECODE_FAILED", decodeErr);
          setErrorMessage(
            "We could not find a QR code in this picture. Please upload the QR code from your confirmation email."
          );
          setStep("upload");
        }
      };

      reader.onerror = () => {
        setErrorMessage("Failed to read the selected file.");
        setStep("upload");
      };

      reader.readAsDataURL(file);
    } catch {
      setErrorMessage("An unexpected error occurred while processing the file.");
      setStep("upload");
    }
  }

  // Reads the QR code with the camera.
  async function startCamera() {
    setCameraActive(true);
    setErrorMessage("");

    try {
      // Yield to let the video element unhide/mount in DOM
      await new Promise((resolve) => setTimeout(resolve, 100));
      const video = videoRef.current;
      if (!video) {
        throw new Error("Camera video element not available.");
      }

      // Check for getUserMedia support
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Camera access is not supported on this browser.");
      }

      // Explicitly set DOM properties required for mobile Safari & Chromium
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "true");
      video.setAttribute("webkit-playsinline", "true");
      video.setAttribute("muted", "true");
      video.setAttribute("autoplay", "true");

      // Request stream with resilient environment facing constraints
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      video.srcObject = stream;
      await video.play().catch(() => {});

      // Wait until metadata is loaded and videoWidth > 0
      await new Promise<void>((resolve) => {
        if (video.readyState >= 2 && video.videoWidth > 0) {
          resolve();
        } else {
          video.onloadedmetadata = () => resolve();
          setTimeout(resolve, 400);
        }
      });

      // Resilient autofocus
      try {
        const track = stream.getVideoTracks()[0];
        await track?.applyConstraints({
          advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
        } as MediaTrackConstraints);
      } catch {
        // focusMode not supported
      }

      const qrReader = new BrowserQRCodeReader(undefined, {
        delayBetweenScanAttempts: 80,
        delayBetweenScanSuccess: 400,
      });

      let scanned = false;
      const controls = await qrReader.decodeFromVideoElement(
        video,
        (result) => {
          if (result && !scanned) {
            const rawText = result.getText();
            if (passKeyFromText(rawText)) {
              scanned = true;
              stopCamera();
              void verifyToken(rawText);
            }
          }
        }
      );

      controlsRef.current = {
        stop: () => {
          try {
            controls.stop();
          } catch {}
          stream.getTracks().forEach((track) => track.stop());
          if (videoRef.current) {
            videoRef.current.srcObject = null;
          }
        },
      };
    } catch (camErr) {
      console.warn("CAMERA_ACCESS_DENIED", camErr);
      stopCamera();
      setErrorMessage("Camera access was denied, unavailable, or not supported. Please upload your QR code image.");
    }
  }

  // Drag and Drop handlers
  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      void handleFileSelect(e.dataTransfer.files[0]);
    }
  }

  return (
    <div className="mx-auto w-full max-w-xl">
      <div className="mb-6 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        {session?.coverImage ? (
          <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-900 sm:aspect-[16/9]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={session.coverImage} alt="" className="size-full object-cover" />
          </div>
        ) : null}
        <div className="p-5 sm:p-6">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-700">
            <ShieldCheck className="size-4" /> Online Event Check-in
          </div>
          <h1 className="mt-1 text-xl font-bold text-balance text-slate-900 sm:text-2xl">{session?.title ?? "Check in to your online event"}</h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
            {session ? (
              <span className="flex items-center gap-1.5 font-medium">
                <Calendar className="size-3.5 shrink-0 text-teal-600" /> {formatEventRange(session.startsAt, session.endsAt)}
              </span>
            ) : null}
            <span className="flex items-center gap-1.5 font-medium">
              <Video className="size-3.5 shrink-0 text-teal-600" /> Google Meet
            </span>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-6 shadow-md sm:p-8">
        {/* Step: Upload QR / Camera */}
        {step === "upload" && (
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700">
              <UploadCloud className="size-8" />
            </div>
            <h2 className="text-xl font-bold text-slate-900">Upload Your Event QR Code</h2>
            <p className="mt-1 max-w-md text-xs text-slate-600">
              Use the QR code from your confirmation email. We check your registration, record your attendance and take you to Google Meet.
            </p>

            {/* Hidden file input */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/jpg,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.[0]) void handleFileSelect(e.target.files[0]);
              }}
            />

            {/* Drag & Drop Dropzone */}
            <button
              type="button"
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className="mt-6 flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-8 transition hover:border-teal-500 hover:bg-teal-50/40 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="flex size-12 items-center justify-center rounded-full bg-white text-teal-600 shadow-xs">
                <UploadCloud className="size-6" aria-hidden />
              </span>
              <span className="mt-3 text-sm font-semibold text-slate-800">Choose the picture of your QR code</span>
              <span className="mt-1 text-xs text-slate-500">or drag and drop it here</span>
              <span className="mt-3 rounded-full bg-slate-200/60 px-2.5 py-0.5 text-[10px] font-medium text-slate-600">PNG, JPG or WebP</span>
            </button>

            {errorMessage ? (
              <p role="alert" className="mt-4 flex w-full items-start gap-2 rounded-xl bg-red-50 p-3 text-left text-xs font-medium text-red-800 ring-1 ring-red-200">
                <AlertCircle className="mt-0.5 size-4 shrink-0" /> {errorMessage}
              </p>
            ) : null}

            {/* Camera Scan Alternative */}
            <div className="mt-5 w-full">
              <div
                className={cn(
                  "relative mx-auto w-full max-w-sm aspect-square overflow-hidden rounded-2xl border-2 border-teal-500 bg-slate-950 shadow-lg",
                  !cameraActive && "hidden"
                )}
              >
                <video
                  ref={videoRef}
                  className="size-full object-cover"
                  autoPlay
                  playsInline
                  muted
                />
                {/* Viewfinder Target & Scanner Frame */}
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="relative size-48 sm:size-56 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]">
                    <span className="absolute -top-1 -left-1 size-4 border-t-4 border-l-4 border-teal-400 rounded-tl" />
                    <span className="absolute -top-1 -right-1 size-4 border-t-4 border-r-4 border-teal-400 rounded-tr" />
                    <span className="absolute -bottom-1 -left-1 size-4 border-b-4 border-l-4 border-teal-400 rounded-bl" />
                    <span className="absolute -bottom-1 -right-1 size-4 border-b-4 border-r-4 border-teal-400 rounded-br" />
                    <div className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-teal-400 to-transparent animate-pulse" />
                  </div>
                </div>
                <div className="absolute inset-x-0 top-3 flex justify-center pointer-events-none">
                  <span className="rounded-full bg-slate-950/80 px-3 py-1 text-[11px] font-semibold text-white shadow backdrop-blur-sm">
                    Align your CSC Event QR Code within the frame
                  </span>
                </div>
                <div className="absolute inset-x-0 bottom-3 flex justify-center">
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    onClick={stopCamera}
                    className="gap-1.5 rounded-xl text-xs font-semibold shadow-md pointer-events-auto"
                  >
                    <CameraOff className="size-3.5" /> Stop Camera
                  </Button>
                </div>
              </div>

              {!cameraActive ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void startCamera()}
                  className="w-full gap-2 rounded-xl border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Camera className="size-4" /> Scan with Device Camera
                </Button>
              ) : null}
            </div>

            {/* Alternative: Enter Pass Reference or Registered Email */}
            <div className="mt-6 w-full border-t border-slate-100 pt-5 text-left">
              <label htmlFor="manual-token" className="block text-xs font-semibold text-slate-700">
                Scanning does not work? Enter the pass reference from your email, or your email address if you are signed in:
              </label>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (manualInput.trim()) void verifyToken(manualInput.trim());
                }}
                className="mt-2 flex gap-2"
              >
                <Input
                  id="manual-token"
                  type="text"
                  placeholder="CSC-EVT-… or your email address"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  className="h-10 text-xs rounded-xl"
                />
                <Button
                  type="submit"
                  disabled={!manualInput.trim()}
                  className="h-10 shrink-0 rounded-xl bg-teal-600 px-4 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  Check In
                </Button>
              </form>
            </div>
          </div>
        )}

        {/* Step: Decoding / Verifying Progress */}
        {(step === "decoding" || step === "verifying") && (
          <div className="flex flex-col items-center py-10 text-center">
            <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-teal-100 text-teal-700 animate-pulse">
              <Loader2 className="size-8 animate-spin" />
            </div>
            <h2 className="text-xl font-bold text-slate-900">
              {step === "decoding" ? "Reading the QR code…" : "Checking your registration…"}
            </h2>
            <p className="mt-2 max-w-sm text-xs text-slate-600">
              This takes a moment. Please keep this page open.
            </p>
          </div>
        )}

        {/* Step: Success Screen & Google Meet Redirection */}
        {step === "success" && successData && (
          <div className="flex flex-col items-center py-4 text-center">
            <div className="mb-4 flex size-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 shadow-sm animate-bounce">
              <CheckCircle2 className="size-10" />
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Check-in Successful!</h2>
            <p className="mt-1 text-sm font-medium text-emerald-800">
              {successData.alreadyCheckedIn ? `Welcome back, ${successData.attendeeName}. You were already checked in.` : `Welcome, ${successData.attendeeName}! Your attendance has been recorded.`}
            </p>

            <div className="my-5 w-full rounded-2xl border border-teal-200 bg-teal-50/60 p-4 text-left text-xs">
              <div className="grid grid-cols-[6.5rem_1fr] gap-3 border-b border-teal-200/60 pb-2">
                <span className="text-slate-500">Event</span>
                <span className="font-semibold text-slate-900">{successData.eventTitle}</span>
              </div>
              <div className="grid grid-cols-[6.5rem_1fr] gap-3 border-b border-teal-200/60 py-2">
                <span className="text-slate-500">Attendee</span>
                <span className="font-bold text-slate-900">{successData.attendeeName}</span>
              </div>
              <div className="grid grid-cols-[6.5rem_1fr] gap-3 pt-2">
                <span className="text-slate-500">Pass Reference</span>
                <span className="break-all font-mono font-bold text-teal-800">{successData.reference}</span>
              </div>
            </div>

            <div className="rounded-2xl border-2 border-teal-600 bg-white p-5 w-full text-center shadow-sm">
              <p className="text-sm font-bold text-teal-900 flex items-center justify-center gap-1.5">
                <Video className="size-4 text-teal-600" /> Connecting to Google Meet
              </p>
              <p className="mt-1 text-xs text-slate-600">
                The meeting opens in <span className="font-mono font-bold text-teal-700">{Math.max(countdown, 0)}</span> {countdown === 1 ? "second" : "seconds"}.
              </p>
              <div className="mt-4 flex justify-center">
                <a
                  href={successData.meetingUrl}
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-sm font-bold text-white shadow-md hover:bg-teal-700 transition"
                >
                  <Video className="size-4" /> Join Google Meet Now <ExternalLink className="size-3.5" />
                </a>
              </div>
            </div>
          </div>
        )}

        {step === "notice" && notice ? (
          <CheckInNotice
            notice={notice}
            onRetry={() => {
              setNotice(null);
              setErrorMessage("");
              setStep("upload");
            }}
          />
        ) : null}
      </div>
      <p className="mt-4 text-center text-[11px] text-slate-500">{siteConfig.technologyPartner.credit}</p>
    </div>
  );
}

const linkStyle = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold transition";

function CheckInNotice({ notice, onRetry }: { notice: Notice; onRetry: () => void }) {
  const { kind, session } = notice;
  const Icon = kind === "early" || kind === "concluded" || kind === "none" ? Calendar : kind === "in_person_only" ? ShieldCheck : kind === "sign_in" ? LogIn : AlertCircle;
  const tone = kind === "early" ? "bg-amber-100 text-amber-700" : kind === "error" || kind === "cancelled" ? "bg-red-100 text-red-600" : "bg-slate-100 text-slate-700";
  const facts: [string, string][] = [
    ...(session ? ([["Event", session.title], ["Session", formatEventRange(session.startsAt, session.endsAt)]] as [string, string][]) : []),
    ...(kind === "early" && notice.opensAt ? ([["Check-in opens", `${formatDateTime(notice.opensAt)} IST`]] as [string, string][]) : []),
  ];
  return (
    <div className="flex flex-col items-center py-4 text-center">
      <div className={cn("mb-4 flex size-14 items-center justify-center rounded-2xl", tone)}><Icon className="size-7" aria-hidden /></div>
      <h2 className="text-xl font-bold text-balance text-slate-900 sm:text-2xl">{NOTICE_TITLES[kind]}</h2>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-600">{notice.message}</p>
      {facts.length ? (
        <dl className="mt-5 w-full divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50 px-4 text-left text-xs">
          {facts.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[7rem_1fr] gap-3 py-2.5">
              <dt className="text-slate-500">{label}</dt>
              <dd className="font-semibold text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {kind === "sign_in" ? (
          <Link href={`/login?next=${encodeURIComponent("/events/google-meet/check-in")}`} className={cn(linkStyle, "bg-slate-900 text-white hover:bg-slate-800")}><LogIn className="size-3.5" /> Sign in</Link>
        ) : null}
        {kind === "error" || kind === "sign_in" ? (
          <Button type="button" onClick={onRetry} variant="outline" className="h-10 gap-2 rounded-xl px-5 text-xs font-semibold"><RefreshCw className="size-3.5" /> Try Again</Button>
        ) : null}
        {kind === "early" || kind === "in_person_only" ? (
          <Link href="/profile/events" className={cn(linkStyle, "bg-slate-900 text-white hover:bg-slate-800")}>View My Event Pass</Link>
        ) : null}
        {kind === "early" && session ? (
          <Link href={`/events/${session.slug}`} className={cn(linkStyle, "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50")}>Event Details</Link>
        ) : null}
        {kind === "concluded" || kind === "none" || kind === "cancelled" ? (
          <Link href="/events" className={cn(linkStyle, "bg-slate-900 text-white hover:bg-slate-800")}>Browse Upcoming Events</Link>
        ) : null}
      </div>
    </div>
  );
}
