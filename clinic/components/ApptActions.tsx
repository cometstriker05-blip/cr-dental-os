"use client";

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { remindNow, setStatus } from "@/app/(staff)/actions";
import { useAction } from "./client";
import { Button, cx } from "./ui";

export function ApptActions({ id, status }: { id: number; status: string }) {
  const { run, pending } = useAction();
  const [menu, setMenu] = useState(false);
  const item = "w-full text-left px-3 h-9 text-[13.5px] hover:bg-sunken rounded-md";
  return (
    <div className="flex items-center gap-1.5 relative">
      {status === "confirmed" && <Button size="sm" variant="brand" disabled={pending} onClick={() => run(() => setStatus(id, "arrived"))}>Arrived</Button>}
      {["confirmed", "arrived", "no_show", "cancelled"].includes(status) && (
        <>
          <button onClick={() => setMenu((m) => !m)} aria-label="More" className="h-8 w-8 grid place-items-center rounded-lg text-muted hover:bg-sunken"><MoreHorizontal size={17} /></button>
          {menu && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} />
              <div className={cx("pop absolute right-0 top-9 z-20 w-48 bg-surface rounded-xl shadow-pop p-1")}>
                {status === "confirmed" && <button className={item} onClick={() => { setMenu(false); run(() => remindNow(id)); }}>Send reminder</button>}
                {status === "confirmed" && <button className={item} onClick={() => { setMenu(false); run(() => setStatus(id, "no_show")); }}>Mark no-show</button>}
                {status === "arrived" && <button className={item} onClick={() => { setMenu(false); run(() => setStatus(id, "confirmed")); }}>Undo arrived</button>}
                {(status === "no_show" || status === "cancelled") && <button className={item} onClick={() => { setMenu(false); run(() => setStatus(id, "confirmed")); }}>Restore booking</button>}
                {status !== "cancelled" && <button className={cx(item, "text-red")} onClick={() => { setMenu(false); run(() => setStatus(id, "cancelled")); }}>Cancel booking</button>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
