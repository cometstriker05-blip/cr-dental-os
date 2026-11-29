"use client";

import { useAction } from "@/components/client";
import { Button } from "@/components/ui";
import { setLabStatus } from "./actions";

export function LabActions({ id, status }: { id: number; status: string }) {
  const { run, pending } = useAction();
  if (status === "sent") return <Button size="sm" disabled={pending} onClick={() => run(() => setLabStatus(id, "received"))}>Mark received</Button>;
  if (status === "received") return <Button size="sm" disabled={pending} onClick={() => run(() => setLabStatus(id, "fitted"))}>Mark fitted</Button>;
  return null;
}
