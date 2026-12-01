"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

let cache: Promise<string[]> | null = null;

/** Sending channels the clinic has connected (smtp, twilio_sms, twilio_whatsapp…),
 *  so screens only show buttons that will actually work. */
export function useChannels(): Set<string> {
  const [names, setNames] = useState<Set<string>>(new Set());
  useEffect(() => {
    cache = cache || api.activeChannels().catch(() => [] as string[]);
    cache.then((n) => setNames(new Set(n)));
  }, []);
  return names;
}
