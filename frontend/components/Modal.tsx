"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

export default function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={cn(wide ? "max-w-2xl" : "max-w-md", "max-h-[85vh] flex flex-col")}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex-1 overflow-y-auto">{children}</DialogBody>
        {footer && <div className="px-6 py-4 border-t border-line flex gap-3 justify-end">{footer}</div>}
      </DialogContent>
    </Dialog>
  );
}
