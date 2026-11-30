"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";

/** Each role starts on its own work screen. */
const HOME_FOR: Record<string, string> = {
  doctor: "/queue",
  receptionist: "/today",
  admin: "/today",
};

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    api.me()
      .then((me) => router.replace(HOME_FOR[me?.role] || "/today"))
      .catch(() => router.replace("/today"));
  }, [router]);
  return null;
}
