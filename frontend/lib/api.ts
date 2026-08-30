const API_BASE = "/api";

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("dental_os_token");
}

export function setToken(token: string) {
  localStorage.setItem("dental_os_token", token);
}

export function clearToken() {
  localStorage.removeItem("dental_os_token");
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

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetchWithTimeout(`${API_BASE}${path}`, { ...options, headers });

  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      detail = body.detail ? JSON.stringify(body.detail) : detail;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  login: (email: string, password: string) =>
    request<{ access_token: string; user: any }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  me: () => request<any>("/auth/me"),

  listPatients: (search?: string) =>
    request<any[]>(`/patients${search ? `?search=${encodeURIComponent(search)}` : ""}`),
  getPatient: (id: string) => request<any>(`/patients/${id}`),
  createPatient: (data: any) =>
    request<any>("/patients", { method: "POST", body: JSON.stringify(data) }),
  deletePatient: (id: string) => request<any>(`/patients/${id}`, { method: "DELETE" }),
  patientTimeline: (id: string) => request<any>(`/patients/${id}/timeline`),

  scanPatientDocument: async (file: File) => {
    const token = getToken();
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetchWithTimeout("/api/patients/scan", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || res.statusText);
    }
    return res.json();
  },

  // Handwritten diary note (stylus) -> recognised patient + appointment fields.
  readScribble: async (blob: Blob) => {
    const token = getToken();
    const formData = new FormData();
    formData.append("file", new File([blob], "scribble.png", { type: "image/png" }));
    const res = await fetchWithTimeout("/api/patients/scribble", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || res.statusText);
    }
    return res.json();
  },

  bulkImportPatients: async (file: File) => {
    const token = getToken();
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetchWithTimeout("/api/patients/bulk-import", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || res.statusText);
    }
    return res.json() as Promise<{ created: number; errors: { row: number; error: string }[]; total_rows: number }>;
  },

  listAppointments: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    return request<any[]>(`/appointments${qs}`);
  },
  createAppointment: (data: any) =>
    request<any>("/appointments", { method: "POST", body: JSON.stringify(data) }),
  updateAppointment: (id: string, data: any) =>
    request<any>(`/appointments/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

  listDoctors: () => request<any[]>("/staff/doctors"),
  listStaff: (role?: string) => request<any[]>(`/staff${role ? `?role=${role}` : ""}`),
  registerStaff: (data: any) => request<any>("/auth/register", { method: "POST", body: JSON.stringify(data) }),
  deactivateStaff: (userId: string) => request<any>(`/staff/${userId}/deactivate`, { method: "PATCH" }),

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
  uploadDocument: async (patientId: string, category: string, file: File) => {
    const token = getToken();
    const formData = new FormData();
    formData.append("patient_id", patientId);
    formData.append("category", category);
    formData.append("file", file);
    const res = await fetchWithTimeout("/api/documents", {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.detail || res.statusText);
    }
    return res.json();
  },
  deleteDocument: (docId: string) => request<any>(`/documents/${docId}`, { method: "DELETE" }),

  // Reminders & recalls (SMS/WhatsApp)
  sendAppointmentReminder: (appointmentId: string, channel: string) =>
    request<any>(`/reminders/appointment/${appointmentId}`, { method: "POST", body: JSON.stringify({ channel }) }),
  recallDue: (months = 6) => request<any[]>(`/reminders/recall-due?months=${months}`),
  sendRecall: (patientId: string, channel: string) =>
    request<any>(`/reminders/recall/${patientId}`, { method: "POST", body: JSON.stringify({ channel }) }),

  dashboardSummary: () => request<any>("/dashboard/summary"),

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

  // Integration settings
  integrationCatalog: () => request<Record<string, string[]>>("/settings/integrations/catalog"),
  listIntegrations: () => request<any[]>("/settings/integrations"),
  saveIntegration: (provider: string, config: Record<string, string>) =>
    request<any>(`/settings/integrations/${provider}`, {
      method: "PUT",
      body: JSON.stringify({ config }),
    }),
  deleteIntegration: (provider: string) =>
    request<any>(`/settings/integrations/${provider}`, { method: "DELETE" }),
  toggleIntegration: (provider: string) =>
    request<any>(`/settings/integrations/${provider}/toggle`, { method: "POST" }),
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

  // HR
  listAttendance: (params?: Record<string, string>) => {
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    return request<any[]>(`/hr/attendance${qs}`);
  },
  recordAttendance: (data: any) => request<any>("/hr/attendance", { method: "POST", body: JSON.stringify(data) }),
  listLeave: () => request<any[]>("/hr/leave"),
  requestLeave: (data: any) => request<any>("/hr/leave", { method: "POST", body: JSON.stringify(data) }),
  reviewLeave: (id: string, status: string) =>
    request<any>(`/hr/leave/${id}?status_value=${status}`, { method: "PATCH" }),

  listInvoices: (patientId?: string) =>
    request<any[]>(`/billing/invoices${patientId ? `?patient_id=${patientId}` : ""}`),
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
};
