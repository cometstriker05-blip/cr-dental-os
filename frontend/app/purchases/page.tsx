import { redirect } from "next/navigation";

export default function PurchasesRedirect() {
  redirect("/stocks?tab=orders");
}
