import { redirect } from "next/navigation";
import { requireSession, homeFor } from "@/lib/auth";

export default async function Home() {
  redirect(homeFor(await requireSession()));
}
