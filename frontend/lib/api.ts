export const API_BASE = "/api";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("dental_os_token");
}

export function setToken(token: string) {
  localStorage.setItem("dental_os_token", token);
  meCache = null;
}

// The clinic this device last signed in to, so the sign-in page can show its
// name next time. Dental OS serves many clinics from one address.
export function rememberClinic(clinic?: { slug: string; name: string } | null) {
  if (!clinic) return;
  try { localStorage.setItem("dental_os_clinic", JSON.stringify(clinic)); } catch {}
}

export function rememberedClinic(): { slug: string; name: string } | null {
  try { return JSON.parse(localStorage.getItem("dental_os_clinic") || "null"); } catch { return null; }
}

export function clearToken() {
  localStorage.removeItem("dental_os_token");
  meCache = null;
}

// The signed-in user is asked for by the shell, the page and several widgets on
// every screen. Share one request per token for a minute instead of repeating it.
let meCache: { token: string | null; at: number; promise: Promise<any> } | null = null;
function cachedMe() {
  const token = getToken();
  if (meCache && meCache.token === token && Date.now() - meCache.at < 60_000) return meCache.promise;
  const promise = request<any>("/auth/me");
  meCache = { token, at: Date.now(), promise };
  promise.catch(() => { if (meCache?.promise === promise) meCache = null; });
  return promise;
}

// The API runs as a Python serverless function, so a first request after idle
// pays a cold start. Without a ceiling a stalled request just hangs forever and
// the caller's spinner never resolves — which is what left Sign in stuck on
// "Signing in...". Generous enough for a cold start, finite enough to report.
const TIMEOUT_MS = 45_000;

export async function fetchWithTimeout(input: string, init: RequestInit = {}, ms = TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === "AbortError") {
      throw new Error("The server took too long to respond. Please check your connection and try again.");
    }
    throw new Error("Couldn't reach the server. Please check your connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}

const FIELD_LABELS: Record<string, string> = {
  full_name: "Name",
  phone: "Phone",
  email: "Email",
  date_of_birth: "Date of birth",
  unit_price: "Price",
  start_time: "Start time",
  end_time: "End time",
  new_password: "New password",
};

/** Turns a FastAPI error body into one sentence a receptionist can act on. */
export function describeError(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((d: any) => {
        const field = Array.isArray(d?.loc) ? String(d.loc[d.loc.length - 1]) : "";
        const label = FIELD_LABELS[field] || field.replace(/_/g, " ");
        const msg = String(d?.msg || "is invalid").replace(/^Value error, /, "");
        return label ? `${label.charAt(0).toUpperCase()}${label.slice(1)}: ${msg}` : msg;
      })
      .join(" · ");
  }
  return fallback;
}

function handleExpiredSession() {
  if (typeof window === "undefined") return;
  clearToken();
  if (!window.location.pathname.startsWith("/login")) {
    window.location.replace("/login?expired=1");
  }
}

export async function throwForResponse(res: Response): Promise<never> {
  let message = res.statusText || "Something went wrong";
  let explained = false;
  try {
    const body = await res.json();
    message = describeError(body?.detail, message);
    explained = typeof body?.detail === "string";
  } catch {
    /* non-JSON error body */
  }
  // 502-504 and a bare 500 from the proxy mean the API itself couldn't be reached.
  // A 503 the API explains itself (AI service busy, limit reached) keeps its message.
  if (res.status >= 502 && res.status <= 504 && !(res.status === 503 && explained)) message = "Can't reach the clinic server right now. Check your connection and try again.";
  else if (res.status === 500) message = "Something went wrong on the server. Please try again.";
  throw new Error(message);
}

export type AiCard = {
  id: string; tool: string; title: string; lines: [string, string][]; warnings: string[];
  status: "pending" | "done" | "failed" | "cancelled" | "expired" | "missing" | "working"; message?: string; link?: string | null;
  after?: string[];
};

export type AiPlanStep = { step: string; status: "todo" | "doing" | "done" };

async function request<T>(path: string, options: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  // Reads are safe to repeat: ride out a server restart or a network blip
  // (two quick retries) before showing the desk an error.
  const isRead = !options.method || options.method.toUpperCase() === "GET";
  let res: Response | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetchWithTimeout(`${API_BASE}${path}`, { ...options, headers }, options.timeoutMs);
      if (!isRead || attempt >= 2 || ![500, 502, 503, 504].includes(res.status)) break;
    } catch (err) {
      if (!isRead || attempt >= 2) throw err;
    }
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  res = res as Response;

  if (!res.ok) {
    // A 401 on an authenticated call means the session expired or was revoked
    // (e.g. password changed elsewhere) — send them to sign in again rather
    // than leaving "Could not validate credentials" errors all over the page.
    if (res.status === 401 && token) handleExpiredSession();
    await throwForResponse(res);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

async function upload<T>(path: string, formData: FormData): Promise<T> {
  const token = getToken();
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  if (!res.ok) {
    if (res.status === 401 && token) handleExpiredSession();
    await throwForResponse(res);
  }
  return res.json();
}

/** Authenticated file download (CSV exports) — a plain link can't send the token. */
export async function downloadFile(path: string, filename: string) {
  const token = getToken();
  const res = await fetchWithTimeout(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }, 120_000);
  if (!res.ok) {
    if (res.status === 401 && token) handleExpiredSession();
    await throwForResponse(res);
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const api = {
  reportSummary: (params: Record<string, string>) =>
    request<any>(`/reports/summary?${new URLSearchParams(params).toString()}`),
  login: (email: string, password: string) =>
    request<{ access_token: string; user: any; clinic?: { slug: string; name: string } | null }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  me: () => cachedMe(),
  updateMe: (data: Record<string, string | undefined>) =>
    request<any>("/auth/me", { method: "PATCH", body: JSON.stringify(data) }).then((u) => { meCache = null; return u; }),
  changePassword: (current_password: string, new_password: string) =>
    request<{ access_token: string; user: any; clinic?: { slug: string; name: string } | null }>("/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    }),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, new_password: string) =>
    request<{ access_token: string; user: any; clinic?: { slug: string; name: string } | null }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({ token, new_password }),
    }),

  listPatients: (search?: string, skip = 0) => {
    const q = new URLSearchParams();
    if (search) q.set("search", search);
    if (skip) q.set("skip", String(skip));
    const qs = q.toString();
    return request<any[]>(`/patients${qs ? `?${qs}` : ""}`);
  },
  getPatient: (id: string) => request<any>(`/patients/${id}`),
  createPatient: (data: any) =>
    request<any>("/patients", { method: "POST", body: JSON.stringify(data) }),
  updatePatient: (id: string, data: any) =>
    request<any>(`/patients/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  deletePatient: (id: string) => request<any>(`/patients/${id}`, { method: "DELETE" }),
  patientTimeline: (id: string) => request<any>(`/patients/${id}/timeline`),

  scanPatientDocument: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return upload<any>("/patients/scan", formData);
  },

  // Handwritten diary note (stylus) -> recognised patient + appointment fields.
  readScribble: (blob: Blob) => {
    const formData = new FormData();
    formData.append("file", new File([blob], "scribble.png", { type: "image/png" }));
    return upload<any>("/patients/scribble", formData);
  },

  bulkImportPatients: (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    return upload<{ created: number; errors: { row: number; error: string }[]; total_rows: number }>(
      "/patients/bulk-import",
      formData
    );
  },

  listAppointments: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    return request<any[]>(`/appointments${qs}`);
  },
  getAppointment: (id: string) => request<any>(`/appointments/${id}`),
  createAppointment: (data: any) =>
    request<any>("/appointments", { method: "POST", body: JSON.stringify(data) }),
  updateAppointment: (id: string, data: any) =>
    request<any>(`/appointments/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

  listDoctors: () => request<any[]>("/staff/doctors"),
  listStaff: (role?: string) => request<any[]>(`/staff${role ? `?role=${role}` : ""}`),
  registerStaff: (data: any) => request<any>("/auth/register", { method: "POST", body: JSON.stringify(data) }),
  deactivateStaff: (userId: string) => request<any>(`/staff/${userId}/deactivate`, { method: "PATCH" }),
  reactivateStaff: (userId: string) => request<any>(`/staff/${userId}/reactivate`, { method: "PATCH" }),
  updateStaff: (userId: string, data: any) =>
    request<any>(`/staff/${userId}`, { method: "PATCH", body: JSON.stringify(data) }),
  resetStaffPassword: (userId: string, new_password: string) =>
    request<any>(`/staff/${userId}/reset-password`, { method: "POST", body: JSON.stringify({ new_password }) }),

  dentalChart: (patientId: string) => request<any[]>(`/dental-chart/patient/${patientId}`),
  addChartEntry: (data: any) =>
    request<any>("/dental-chart", { method: "POST", body: JSON.stringify(data) }),

  listClinicalNotes: (patientId: string) => request<any[]>(`/clinical-notes/patient/${patientId}`),
  createClinicalNote: (data: any) =>
    request<any>("/clinical-notes", { method: "POST", body: JSON.stringify(data) }),

  // Treatment plans & estimates
  listTreatmentPlans: (patientId?: string) =>
    request<any[]>(`/treatment-plans${patientId ? `?patient_id=${patientId}` : ""}`),
  createTreatmentPlan: (data: any) =>
    request<any>("/treatment-plans", { method: "POST", body: JSON.stringify(data) }),
  updateTreatmentPlan: (id: string, data: any) =>
    request<any>(`/treatment-plans/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  addTreatmentPlanItem: (planId: string, data: any) =>
    request<any>(`/treatment-plans/${planId}/items`, { method: "POST", body: JSON.stringify(data) }),
  updateTreatmentPlanItem: (itemId: string, data: any) =>
    request<any>(`/treatment-plans/items/${itemId}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteTreatmentPlanItem: (itemId: string) =>
    request<any>(`/treatment-plans/items/${itemId}`, { method: "DELETE" }),
  convertTreatmentPlanToInvoice: (planId: string) =>
    request<any>(`/treatment-plans/${planId}/convert-to-invoice`, { method: "POST" }),

  // Patient documents / X-rays
  listDocuments: (patientId: string) => request<any[]>(`/documents?patient_id=${patientId}`),
  uploadDocument: (patientId: string, category: string, file: File) => {
    const formData = new FormData();
    formData.append("patient_id", patientId);
    formData.append("category", category);
    formData.append("file", file);
    return upload<any>("/documents", formData);
  },
  deleteDocument: (docId: string) => request<any>(`/documents/${docId}`, { method: "DELETE" }),

  // Reminders & recalls (SMS/WhatsApp)
  sendAppointmentReminder: (appointmentId: string, channel: string) =>
    request<any>(`/reminders/appointment/${appointmentId}`, { method: "POST", body: JSON.stringify({ channel }) }),
  recallDue: (months = 6) => request<any[]>(`/reminders/recall-due?months=${months}`),
  sendRecall: (patientId: string, channel: string) =>
    request<any>(`/reminders/recall/${patientId}`, { method: "POST", body: JSON.stringify({ channel }) }),

  dashboardSummary: () => request<any>("/dashboard/summary"),

  getClinicProfile: () => request<any>("/clinic"),
  saveClinicProfile: (data: any) => request<any>("/clinic", { method: "PUT", body: JSON.stringify(data) }),

  // Branches
  listBranches: (includeInactive?: boolean) =>
    request<any[]>(`/branches${includeInactive ? "?include_inactive=true" : ""}`),
  createBranch: (data: any) => request<any>("/branches", { method: "POST", body: JSON.stringify(data) }),
  updateBranch: (id: string, data: any) =>
    request<any>(`/branches/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
  toggleBranch: (id: string) => request<any>(`/branches/${id}/toggle`, { method: "POST" }),
  setBranchHeadquarters: (id: string) => request<any>(`/branches/${id}/set-headquarters`, { method: "POST" }),
  branchesOverview: () => request<any>("/branches/overview"),
  branchStats: (id: string) => request<any>(`/branches/${id}/stats`),

  // AI assistant, autopilot and AI settings
  aiStatus: () => request<{ available: boolean; configured: boolean; assistant_enabled: boolean; provider: string | null; private: boolean }>("/ai/status"),
  aiChat: (body: { text: string; audio?: string; audio_mime?: string; page?: string; conversation_id?: string | null; events?: string[] }) =>
    request<{ reply: string; steps: string[]; actions: AiCard[]; plan: AiPlanStep[] | null; conversation_id: string; cost_usd: number }>(
      "/ai/chat", { method: "POST", body: JSON.stringify(body), timeoutMs: 120_000 }),
  aiConfirm: (id: string) => request<{ status: string; message: string; link?: string | null; also: { id: string; status: string; message: string; link?: string | null }[] }>(
    `/ai/actions/${id}/confirm`, { method: "POST", timeoutMs: 90_000 }),
  aiCancel: (id: string) => request<{ status: string; message: string }>(`/ai/actions/${id}/cancel`, { method: "POST" }),
  aiSettings: () => request<any>("/ai/settings"),
  saveAiSettings: (data: Record<string, any>) => request<any>("/ai/settings", { method: "PUT", body: JSON.stringify(data) }),
  testAi: () => request<{ success: boolean; message: string }>("/ai/test", { method: "POST" }),
  autopilot: () => request<any>("/ai/autopilot"),
  runAutopilot: (automation: string) => request<any>(`/ai/autopilot/run?automation=${encodeURIComponent(automation)}`, { method: "POST", timeoutMs: 120_000 }),
  aiBrief: () => request<{ brief: { date: string; text: string; today: boolean } | null }>("/ai/brief"),

  // Integration settings
  integrationCatalog: () => request<Record<string, string[]>>("/settings/integrations/catalog"),
  listIntegrations: () => request<any[]>("/settings/integrations"),
  activeChannels: () => request<string[]>("/settings/integrations/active"),
  saveIntegration: (provider: string, config: Record<string, string>) =>
    request<any>(`/settings/integrations/${provider}`, {
      method: "PUT",
      body: JSON.stringify({ config }),
    }),
  deleteIntegration: (provider: string) =>
    request<any>(`/settings/integrations/${provider}`, { method: "DELETE" }),
  toggleIntegration: (provider: string) =>
    request<any>(`/settings/integrations/${provider}/toggle`, { method: "POST" }),
  whatsappTemplates: (sid?: string) =>
    request<any>(`/settings/integrations/twilio_whatsapp/templates${sid ? `?sid=${encodeURIComponent(sid)}` : ""}`),
  saveWhatsappTemplates: (choices: Record<string, any>) =>
    request<any>("/settings/integrations/twilio_whatsapp/templates", { method: "PUT", body: JSON.stringify(choices) }),
  testIntegration: (provider: string, testRecipient: string) =>
    request<{ success: boolean; message: string }>(
      `/settings/integrations/${provider}/test?test_recipient=${encodeURIComponent(testRecipient)}`,
      { method: "POST" }
    ),

  // Lab cases
  listLabCases: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    return request<any[]>(`/lab-cases${qs}`);
  },
  createLabCase: (data: any) => request<any>("/lab-cases", { method: "POST", body: JSON.stringify(data) }),
  updateLabCase: (id: string, data: any) =>
    request<any>(`/lab-cases/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

  // Inventory
  listVendors: () => request<any[]>("/inventory/vendors"),
  createVendor: (data: any) => request<any>("/inventory/vendors", { method: "POST", body: JSON.stringify(data) }),
  listInventoryItems: (lowStockOnly?: boolean) =>
    request<any[]>(`/inventory/items${lowStockOnly ? "?low_stock_only=true" : ""}`),
  createInventoryItem: (data: any) => request<any>("/inventory/items", { method: "POST", body: JSON.stringify(data) }),
  recordStockMovement: (data: any) => request<any>("/inventory/movements", { method: "POST", body: JSON.stringify(data) }),
  listPurchaseOrders: () => request<any[]>("/inventory/purchase-orders"),
  createPurchaseOrder: (data: any) =>
    request<any>("/inventory/purchase-orders", { method: "POST", body: JSON.stringify(data) }),
  receiveStock: (poId: string, data: any) =>
    request<any>(`/inventory/purchase-orders/${poId}/receive`, { method: "POST", body: JSON.stringify(data) }),

  // Waitlist
  listWaitlist: (statusFilter?: string) =>
    request<any[]>(`/waitlist${statusFilter ? `?status_filter=${statusFilter}` : ""}`),
  addToWaitlist: (data: any) => request<any>("/waitlist", { method: "POST", body: JSON.stringify(data) }),
  updateWaitlistStatus: (id: string, status: string) =>
    request<any>(`/waitlist/${id}/status?status_value=${status}`, { method: "PATCH" }),

  // CRM
  listCampaigns: () => request<any[]>("/crm/campaigns"),
  createCampaign: (data: any) => request<any>("/crm/campaigns", { method: "POST", body: JSON.stringify(data) }),
  activateCampaign: (id: string) => request<any>(`/crm/campaigns/${id}/activate`, { method: "POST" }),
  listReferrals: () => request<any[]>("/crm/referrals"),
  createReferral: (data: any) => request<any>("/crm/referrals", { method: "POST", body: JSON.stringify(data) }),
  convertReferral: (id: string) => request<any>(`/crm/referrals/${id}/convert`, { method: "POST" }),

  // HR
  listAttendance: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    return request<any[]>(`/hr/attendance${qs}`);
  },
  recordAttendance: (data: any) => request<any>("/hr/attendance", { method: "POST", body: JSON.stringify(data) }),
  attendanceRoster: (day?: string) => request<any>(`/hr/roster${day ? `?day=${day}` : ""}`),
  listLeave: () => request<any[]>("/hr/leave"),
  requestLeave: (data: any) => request<any>("/hr/leave", { method: "POST", body: JSON.stringify(data) }),
  reviewLeave: (id: string, status: string) =>
    request<any>(`/hr/leave/${id}?status_value=${status}`, { method: "PATCH" }),

  listInvoices: (params?: string | Record<string, string>) => {
    // A bare string is a patient id (older call sites).
    const q = typeof params === "string" ? { patient_id: params } : params;
    const qs = q && Object.keys(q).length ? `?${new URLSearchParams(q).toString()}` : "";
    return request<any[]>(`/billing/invoices${qs}`);
  },
  getInvoice: (id: string) => request<any>(`/billing/invoices/${id}`),
  billingSummary: () => request<any>("/billing/summary"),
  voidPayment: (paymentId: string) => request<any>(`/billing/payments/${paymentId}`, { method: "DELETE" }),
  createInvoice: (data: any) =>
    request<any>("/billing/invoices", { method: "POST", body: JSON.stringify(data) }),
  addPayment: (invoiceId: string, data: any) =>
    request<any>(`/billing/invoices/${invoiceId}/payments`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  // AI Voice Receptionist
  listVoiceCalls: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    return request<any[]>(`/voice/calls${qs}`);
  },
  getVoiceCall: (id: string) => request<any>(`/voice/calls/${id}`),
  placeVoiceCall: (data: { patient_id: string; purpose: string; appointment_id?: string; simulate?: boolean }) =>
    request<any>("/voice/calls", { method: "POST", body: JSON.stringify(data) }),
  listVoicePersonas: () => request<{ assistants: any[]; phone_numbers: any[] }>("/voice/personas"),
  getVoicePersonaSettings: () => request<any>("/voice/persona-settings"),
  saveVoicePersonaSettings: (data: any) =>
    request<any>("/voice/persona-settings", { method: "PUT", body: JSON.stringify(data) }),
  triggerCampaignCalls: (campaignId: string, runAt?: string) =>
    request<{ queued: number }>(`/voice/campaigns/${campaignId}/trigger`, {
      method: "POST",
      body: JSON.stringify({ run_at: runAt || null }),
    }),

  // Phone bookings and the patient's WhatsApp form
  listRequests: () => request<any[]>("/requests"),
  createRequest: (data: { name: string; phone: string; start_time: string; duration: number; doctor_id: string; reason?: string }) =>
    request<any>("/requests", { method: "POST", body: JSON.stringify(data) }),
  confirmRequest: (id: string) => request<any>(`/requests/${id}/confirm`, { method: "POST" }),
  suggestRequestTime: (id: string, start_time: string) =>
    request<any>(`/requests/${id}/suggest`, { method: "POST", body: JSON.stringify({ start_time }) }),
  resendRequestForm: (id: string) => request<any>(`/requests/${id}/resend`, { method: "POST" }),
  publicForm: (token: string, clinic?: string | null) =>
    request<any>(`/public/forms/${token}${clinic ? `?clinic=${encodeURIComponent(clinic)}` : ""}`),
  submitPublicForm: (token: string, clinic: string | null | undefined, data: any) =>
    request<any>(`/public/forms/${token}${clinic ? `?clinic=${encodeURIComponent(clinic)}` : ""}`, { method: "POST", body: JSON.stringify(data) }),

  // WhatsApp
  whatsappStatus: () => request<{ connected: boolean; mode: "api" | "manual" }>("/whatsapp/status"),
  markWhatsappOpened: (id: string) => request<any>(`/whatsapp/messages/${id}/opened`, { method: "POST" }),
  acceptOfferedTime: (id: string, start_time: string) =>
    request<any>(`/requests/${id}/agreed`, { method: "POST", body: JSON.stringify({ start_time }) }),
  whatsappMessages: (patientId?: string) => request<any[]>(`/whatsapp/messages${patientId ? `?patient_id=${patientId}` : ""}`),
  sendWhatsapp: (patient_id: string, body: string) =>
    request<any>("/whatsapp/messages", { method: "POST", body: JSON.stringify({ patient_id, body }) }),

  // The doctor's visit
  startVisit: (appointment_id: string) => request<{ id: string }>("/visits/start", { method: "POST", body: JSON.stringify({ appointment_id }) }),
  getVisit: (id: string) => request<any>(`/visits/${id}`),
  listVisits: (patientId: string) => request<any[]>(`/visits?patient_id=${patientId}`),
  saveVisit: (id: string, data: any) => request<any>(`/visits/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  readVisitInk: (id: string, ink: string) =>
    request<any>(`/visits/${id}/read`, { method: "POST", body: JSON.stringify({ ink }), timeoutMs: 90_000 }),
  signVisit: (id: string, data: any) => request<any>(`/visits/${id}/sign`, { method: "POST", body: JSON.stringify(data) }),
};
