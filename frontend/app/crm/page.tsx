import { redirect } from "next/navigation";

export default function CrmRedirect() {
  redirect("/recalls?tab=campaigns");
}
