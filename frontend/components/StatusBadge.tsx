import { Badge } from "@/components/ui/badge";
import { StatusChip } from "@/components/Status";
import { APPT } from "@/lib/status";

// One colour language everywhere: neutral = booked/planned, teal = confirmed or
// in hand, amber = needs someone's attention, green = done, red = went wrong.
const NEUTRAL = "bg-ink/[0.06] text-ink/75";
const TEAL = "bg-clinical/[0.09] text-clinical";
const AMBER = "bg-warning/[0.11] text-warning";
const GREEN = "bg-success/[0.09] text-success";
const RED = "bg-danger/[0.09] text-danger";
const MUTED = "bg-ink/[0.04] text-faint";

const STATUS_STYLES: Record<string, string> = {
  // generic
  pending: AMBER, active: TEAL, completed: GREEN, complete: GREEN, cancelled: MUTED, failed: RED, draft: NEUTRAL,
  // appointment
  scheduled: NEUTRAL, confirmed: TEAL, checked_in: AMBER, in_progress: "bg-clinical text-white dark:text-surface", no_show: RED,
  // invoice
  unpaid: AMBER, partially_paid: AMBER, paid: GREEN, refunded: MUTED,
  // treatment plans
  proposed: NEUTRAL, accepted: TEAL, done: GREEN,
  // stock / PO
  ordered: TEAL, partially_received: AMBER, received: GREEN,
  // lab
  submitted: NEUTRAL, quality_check: AMBER, ready: TEAL, delivered: GREEN,
  // waitlist
  waiting: AMBER, contacted: TEAL, expired: MUTED,
  // messages
  sent: GREEN, queued: NEUTRAL,
  // voice calls
  confirmed_call: GREEN, reschedule_requested: AMBER, no_response: MUTED, escalate_to_staff: RED,
  feedback_positive: GREEN, feedback_negative: RED, payment_promised: TEAL, no_answer: AMBER,
  voicemail: AMBER, busy: AMBER, dialing: TEAL,
  // hr
  approved: GREEN, rejected: RED, present: GREEN, absent: RED, half_day: AMBER, on_leave: NEUTRAL,
};

const LABELS: Record<string, string> = {
  checked_in: "Waiting",
  in_progress: "In chair",
  no_show: "No-show",
  partially_paid: "Part paid",
  quality_check: "Quality check",
  partially_received: "Part received",
  reschedule_requested: "Wants reschedule",
  escalate_to_staff: "Needs staff",
  no_response: "No response",
  no_answer: "No answer",
  payment_promised: "Payment promised",
  feedback_positive: "Happy",
  feedback_negative: "Unhappy",
};

export function statusLabel(status: string) {
  const s = LABELS[status] || status.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default function StatusBadge({ status, kind }: { status: string; kind?: "appointment" }) {
  // Appointment states carry their colour and icon from lib/status.ts.
  if (kind === "appointment" || ["scheduled", "confirmed", "checked_in", "in_progress", "no_show"].includes(status)) {
    if (APPT[status]) return <StatusChip status={status} />;
  }
  return (
    <Badge className={STATUS_STYLES[status] || "bg-ink/[0.05] text-muted"}>{statusLabel(status)}</Badge>
  );
}
