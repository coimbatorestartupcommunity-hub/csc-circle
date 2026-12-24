"use client";

import * as React from "react";
import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";
import { cn } from "cn";

/** Inside a link: a spinner takes the place of the icon while the next page is loading, so a click always shows a reaction. */
export function LinkIcon({ children, className }: { children?: React.ReactNode; className?: string }) {
  const { pending } = useLinkStatus();
  return pending ? <Loader2 className={cn("animate-spin", className)} aria-hidden /> : <>{children}</>;
}
