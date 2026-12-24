"use client";

import { usePathname } from "next/navigation";
import { CtaLink } from "@/components/common/cta-link";

/** Signs in and comes back to the page that was asked for, for example the event pass from the confirmation email. */
export function SignInHere() {
  const pathname = usePathname();
  return <CtaLink href={`/login?next=${encodeURIComponent(pathname)}`} size="lg">Sign in</CtaLink>;
}
