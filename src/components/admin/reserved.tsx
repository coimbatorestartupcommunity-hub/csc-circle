"use client";

import * as React from "react";
import { Download, Loader2, LockKeyhole } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SUPER_ADMIN, type Permission, type ReservedPermission } from "@/lib/admin/permissions";
import { downloadFile } from "@/lib/client/download";
import { errorText } from "@/lib/client/request";

/**
 * Buttons that only the Super Admin may use. Everyone else sees them too, and a click explains who can do it.
 * This is only for clarity: the server checks every one of these actions again.
 */
const ReservedContext = React.createContext<{ has: (permission: Permission) => boolean; refuse: (what: string) => void }>({ has: () => true, refuse: () => undefined });

export function ReservedProvider({ permissions, children }: { permissions: readonly string[]; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  const [what, setWhat] = React.useState("");
  const value = React.useMemo(() => {
    const granted = new Set(permissions);
    return {
      has: (permission: Permission) => granted.has(permission),
      refuse: (action: string) => {
        setWhat(action);
        setOpen(true);
      },
    };
  }, [permissions]);

  return (
    <ReservedContext.Provider value={value}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="gap-0 p-0 sm:max-w-md" showCloseButton={false}>
          <div className="flex flex-col items-center gap-3 px-6 pt-7 pb-5 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-brand-ink text-brand-white"><LockKeyhole className="size-5" aria-hidden /></span>
            <DialogTitle className="text-lg font-bold text-balance text-brand-ink">Only {SUPER_ADMIN.name} can do this</DialogTitle>
            <DialogDescription className="text-sm leading-6 text-pretty text-brand-secondary">
              {what} is reserved for <strong className="font-semibold text-brand-ink">{SUPER_ADMIN.name}</strong>, {SUPER_ADMIN.title} of the Coimbatore Startup Community.
            </DialogDescription>
            <p className="text-sm leading-6 text-pretty text-brand-secondary">You can still see everything on this page. Please ask him if you need this.</p>
          </div>
          <div className="border-t border-brand-border p-4">
            <DialogClose render={<Button className="h-10 w-full" />}>OK</DialogClose>
          </div>
        </DialogContent>
      </Dialog>
    </ReservedContext.Provider>
  );
}

export function useReserved() {
  return React.useContext(ReservedContext);
}

/**
 * Put around a button, link or checkbox. `what` starts the sentence in the pop-up, for example "Downloading the
 * financial report".
 */
export function Reserved({ permission, what, children }: { permission: ReservedPermission; what: string; children: React.ReactNode }) {
  const { has, refuse } = useReserved();
  if (has(permission)) return <>{children}</>;
  return (
    <span
      className="contents [&>*]:opacity-60"
      onClickCapture={(event) => {
        event.preventDefault();
        event.stopPropagation();
        refuse(what);
      }}
    >
      {children}
    </span>
  );
}

/** For pages where every change is reserved: says so at the top, instead of leaving people to find out. */
export function ReservedNotice({ permission, children }: { permission: ReservedPermission; children?: React.ReactNode }) {
  const { has } = useReserved();
  if (has(permission)) return null;
  return (
    <p className="mb-6 flex items-start gap-3 rounded-2xl border border-brand-border bg-white p-4 text-sm leading-6 text-brand-secondary">
      <LockKeyhole className="mt-1 size-4 shrink-0 text-brand-ink" aria-hidden />
      <span>{children ?? <>You can see everything on this page. Changes are reserved for <strong className="font-semibold text-brand-ink">{SUPER_ADMIN.name}</strong>, {SUPER_ADMIN.title}.</>}</span>
    </p>
  );
}

/** Saves a report or a list as a file. Shows the reason when that is not possible. */
export function DownloadButton({
  href, what, children, icon, ...button
}: Omit<React.ComponentProps<typeof Button>, "onClick" | "render"> & { href: string; what: string; icon?: React.ReactNode }) {
  const [busy, setBusy] = React.useState(false);
  async function run() {
    setBusy(true);
    try {
      await downloadFile(href);
    } catch (error) {
      toast.error(errorText(error, "The file could not be created. Please try again."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Reserved permission="data.export" what={what}>
      <Button type="button" variant="outline" {...button} disabled={busy || button.disabled} onClick={() => void run()}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : icon ?? <Download className="size-4" aria-hidden />}
        {children}
      </Button>
    </Reserved>
  );
}
