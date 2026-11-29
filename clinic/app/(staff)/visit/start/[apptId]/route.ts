import { redirect } from "next/navigation";
import { openVisit } from "../../actions";

export async function GET(_: Request, { params }: { params: Promise<{ apptId: string }> }) {
  const id = await openVisit(Number((await params).apptId));
  redirect(`/visit/${id}`);
}
