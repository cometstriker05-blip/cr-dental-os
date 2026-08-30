import { Badge } from "@/components/ui/badge";

const STATUS_STYLES: Record<string, string> = {
  // generic
  pending: "bg-warning/10 text-warning",
  active: "bg-success/10 text-success",
  completed: "bg-success/10 text-success",
  complete: "bg-success/10 text-success",
  cancelled: "bg-danger/10 text-danger",
  no_show: "bg-danger/10 text-danger",
  failed: "bg-danger/10 text-danger",
  draft: "bg-muted/10 text-muted",
  // appointment
  scheduled: "bg-primary/10 text-primary",
  confirmed: "bg-clinical/10 text-clinical",
  checked_in: "bg-primary/10 text-primary",
  in_progress: "bg-warning/10 text-warning",
  // invoice
  unpaid: "bg-danger/10 text-danger",
  partially_paid: "bg-warning/10 text-warning",
  paid: "bg-success/10 text-success",
  refunded: "bg-muted/10 text-muted",
  // stock / PO
  ordered: "bg-primary/10 text-primary",
  partially_received: "bg-warning/10 text-warning",
  received: "bg-success/10 text-success",
  // lab
  submitted: "bg-primary/10 text-primary",
  quality_check: "bg-warning/10 text-warning",
  ready: "bg-clinical/10 text-clinical",
  delivered: "bg-success/10 text-success",
  // waitlist
  waiting: "bg-warning/10 text-warning",
  contacted: "bg-primary/10 text-primary",
  expired: "bg-muted/10 text-muted",
  // sent status
  sent: "bg-success/10 text-success",
  queued: "bg-muted/10 text-muted",
  // voice call outcomes
  confirmed_call: "bg-success/10 text-success",
  reschedule_requested: "bg-warning/10 text-warning",
  no_response: "bg-muted/10 text-muted",
  escalate_to_staff: "bg-danger/10 text-danger",
  feedback_positive: "bg-success/10 text-success",
  feedback_negative: "bg-danger/10 text-danger",
  payment_promised: "bg-clinical/10 text-clinical",
  no_answer: "bg-warning/10 text-warning",
  voicemail: "bg-warning/10 text-warning",
  busy: "bg-warning/10 text-warning",
  dialing: "bg-primary/10 text-primary",
};

export default function StatusBadge({ status }: { status: string }) {
  return (
    <Badge className={STATUS_STYLES[status] || "bg-muted/10 text-muted"}>
      {status.replace(/_/g, " ")}
    </Badge>
  );
}
