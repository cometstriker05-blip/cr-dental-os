// Centralized, categorized catalog of everything the OS can do.
// Powers: /features (browse + select by category), the dashboard quick-launch
// grid, and the ⌘K command palette — one source of truth so features stay
// discoverable and consistently described across the app.

export type Tone = "primary" | "clinical" | "accent" | "success" | "warning" | "danger";

export type FeatureCategory = {
  id: string;
  label: string;
  blurb: string;
  tone: Tone;
};

export type Feature = {
  title: string;
  href: string;
  category: string; // FeatureCategory.id
  icon: string; // emoji — renders everywhere without an icon dependency
  description: string;
  actions?: { label: string; href: string }[];
  keywords?: string[];
  badge?: "New" | "AI" | "Beta";
};

export const FEATURE_CATEGORIES: FeatureCategory[] = [
  { id: "clinic", label: "Clinical Care", blurb: "Chairside and patient-facing workflows", tone: "primary" },
  { id: "frontdesk", label: "Front Desk", blurb: "Scheduling, check-in and the day's flow", tone: "clinical" },
  { id: "finance", label: "Finance", blurb: "Billing, payments and purchasing", tone: "success" },
  { id: "inventory", label: "Inventory", blurb: "Stock, vendors and reorders", tone: "warning" },
  { id: "operations", label: "Operations", blurb: "Staff, HR and attendance", tone: "accent" },
  { id: "growth", label: "Growth & CRM", blurb: "Recalls, referrals and campaigns", tone: "danger" },
  { id: "ai", label: "AI Receptionist", blurb: "Voice calls and smart risk scoring", tone: "primary" },
  { id: "admin", label: "Admin & Setup", blurb: "Branches, integrations and imports", tone: "clinical" },
];

export const FEATURES: Feature[] = [
  // Clinical
  {
    title: "Patients",
    href: "/patients",
    category: "clinic",
    icon: "🦷",
    description: "Full patient records — history, allergies, insurance, timeline and per-tooth dental charting.",
    actions: [{ label: "Add patient", href: "/patients" }, { label: "Import records", href: "/patients/import" }],
    keywords: ["records", "chart", "odontogram", "history", "allergies"],
  },
  {
    title: "Lab Work",
    href: "/lab",
    category: "clinic",
    icon: "🧪",
    description: "Track lab cases from submission to delivery, with quality checks and turnaround visibility.",
    keywords: ["lab", "crown", "denture", "case", "treatment"],
  },
  // Front desk
  {
    title: "Appointments",
    href: "/appointments",
    category: "frontdesk",
    icon: "📅",
    description: "Day-view scheduling with double-booking prevention, status lifecycle and no-show risk flags.",
    actions: [{ label: "Book appointment", href: "/appointments" }],
    keywords: ["appointment", "booking", "schedule", "calendar", "check-in"],
  },
  {
    title: "Waitlist",
    href: "/waitlist",
    category: "frontdesk",
    icon: "⏳",
    description: "Capture demand when you're full and convert cancellations into filled chairs automatically.",
    keywords: ["queue", "cancellation", "standby"],
  },
  // Finance
  {
    title: "Sales & Billing",
    href: "/billing",
    category: "finance",
    icon: "💳",
    description: "Invoices with line items and tax, partial/full payments and live outstanding-balance tracking.",
    actions: [{ label: "Create invoice", href: "/billing" }],
    keywords: ["invoice", "payment", "revenue", "receipt", "tax"],
  },
  {
    title: "Purchases",
    href: "/purchases",
    category: "finance",
    icon: "🧾",
    description: "Raise purchase orders to vendors and reconcile received stock against what you ordered.",
    keywords: ["po", "purchase order", "vendor", "procurement"],
  },
  // Inventory
  {
    title: "Stock",
    href: "/stocks",
    category: "inventory",
    icon: "📦",
    description: "Consumables and instruments with low-stock alerts and movement history per item.",
    actions: [{ label: "Order stock", href: "/purchases" }],
    keywords: ["inventory", "consumables", "reorder", "low stock"],
  },
  // Operations
  {
    title: "Staff List",
    href: "/staff",
    category: "operations",
    icon: "👥",
    description: "Register doctors, receptionists and admins with role-based access control.",
    actions: [{ label: "Add staff", href: "/staff" }],
    keywords: ["team", "doctor", "receptionist", "rbac", "roles"],
  },
  {
    title: "Attendance & Leave",
    href: "/hr",
    category: "operations",
    icon: "🗓️",
    description: "Attendance capture and leave requests with approve/reject review workflow.",
    keywords: ["attendance", "leave", "payroll", "hr"],
  },
  // Growth
  {
    title: "Recall & Referrals",
    href: "/crm",
    category: "growth",
    icon: "📣",
    description: "Recall campaigns to bring patients back and referral tracking to reward word-of-mouth.",
    actions: [{ label: "New campaign", href: "/crm" }],
    keywords: ["marketing", "campaign", "referral", "recall", "reactivation"],
  },
  // AI
  {
    title: "Voice Calls",
    href: "/voice-calls",
    category: "ai",
    icon: "📞",
    description: "AI receptionist that places reminder, confirmation and recall calls, with transcripts and outcomes.",
    actions: [{ label: "Persona settings", href: "/settings" }],
    keywords: ["voice", "ai", "vapi", "reminder", "outbound", "call"],
    badge: "AI",
  },
  // Admin
  {
    title: "Branches",
    href: "/branches",
    category: "admin",
    icon: "🏥",
    description: "Manage one or many clinic locations under a single multi-branch-ready account.",
    keywords: ["location", "multi-branch", "clinic"],
  },
  {
    title: "Integrations & Settings",
    href: "/settings",
    category: "admin",
    icon: "⚙️",
    description: "Self-service SMTP, Twilio and payment integrations, plus the AI voice persona and languages.",
    keywords: ["settings", "smtp", "twilio", "razorpay", "config", "integration"],
  },
  {
    title: "Import Records",
    href: "/patients/import",
    category: "admin",
    icon: "📥",
    description: "Bulk-import legacy patient records from a spreadsheet, or scan a document to auto-fill a profile.",
    keywords: ["csv", "bulk", "migration", "scan", "ocr"],
  },
];

export const categoryById = (id: string) => FEATURE_CATEGORIES.find((c) => c.id === id);
export const featuresByCategory = (id: string) => FEATURES.filter((f) => f.category === id);
