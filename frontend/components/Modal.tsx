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
        {footer && <div className="px-5 py-3 border-t border-line bg-paper/40 rounded-b-xl flex gap-2 justify-end">{footer}</div>}
      </DialogContent>
    </Dialog>
  );
}
