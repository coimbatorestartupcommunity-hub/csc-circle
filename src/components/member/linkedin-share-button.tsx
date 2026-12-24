"use client";

import { toast } from "sonner";

/** Copies while the tap is still being handled, which every browser allows, also in-app browsers without a clipboard API. */
function copyNow(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  field.setSelectionRange(0, text.length);
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

/** Opens LinkedIn with the member's page. The text of the post is copied in the same tap, ready to paste. */
export function LinkedInShareButton({ url, postText }: { url: string; postText: string }) {
  async function copyPostText() {
    const copied = copyNow(postText) || (await navigator.clipboard?.writeText(postText).then(() => true, () => false)) || false;
    if (copied) toast.success("The post text is copied. Paste it into your LinkedIn post.");
    else toast.error("LinkedIn is open, but this browser did not allow copying the post text.");
  }

  return (
    <div className="relative isolate w-full overflow-hidden rounded-full p-px">
      {/* Soft colours behind the glass */}
      <span aria-hidden className="absolute -left-6 top-1/2 -z-10 size-28 -translate-y-1/2 rounded-full bg-[#0A66C2]/45 blur-2xl" />
      <span aria-hidden className="absolute -right-4 top-1/2 -z-10 size-28 -translate-y-1/2 rounded-full bg-brand-accent/35 blur-2xl" />
      <span aria-hidden className="absolute left-1/2 top-1/2 -z-10 h-10 w-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-300/45 blur-2xl" />
      <a
        href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => void copyPostText()}
        className="group relative flex h-13 w-full items-center justify-center gap-2.5 overflow-hidden rounded-full border border-white/70 bg-white/35 px-6 text-sm font-semibold text-[#0A4F98] shadow-[inset_0_1px_1px_rgba(255,255,255,0.95),inset_0_-6px_14px_rgba(255,255,255,0.45),0_10px_28px_-10px_rgba(10,102,194,0.45)] backdrop-blur-xl backdrop-saturate-150 transition hover:bg-white/55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A66C2] active:scale-[0.99]"
      >
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/75 to-white/0" />
        <svg className="relative size-5 shrink-0" viewBox="0 0 24 24" fill="#0A66C2" aria-hidden>
          <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452z" />
        </svg>
        <span className="relative">Share on LinkedIn</span>
      </a>
    </div>
  );
}
