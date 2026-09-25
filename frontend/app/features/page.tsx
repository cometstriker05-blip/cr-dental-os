import { redirect } from "next/navigation";

// The old feature catalogue was a demo page; everything it listed is in the sidebar.
export default function FeaturesRedirect() {
  redirect("/");
}
