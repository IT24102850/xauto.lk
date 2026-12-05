import { ApiError, api } from "./api";

export interface Enquiry {
  name: string; email: string; phone?: string; message?: string; vehicleLabel?: string; topic?: string;
  preferredDate?: string; source: "website" | "showroom" | "marketplace";
}

/**
 * Sends an enquiry into the CRM. If the API is unreachable (offline, backend asleep), falls back to a
 * prepared email so the lead is never lost. Returns the message to show the visitor.
 */
export async function sendEnquiry(e: Enquiry): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await api<{ reference: string; message: string }>("/public/inquiries", { body: { ...e, phone: e.phone || undefined, preferredDate: e.preferredDate || undefined } });
    return { ok: true, message: `${r.message} Reference ${r.reference}.` };
  } catch (err) {
    if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
      return { ok: false, message: Object.values(err.fields)[0] ?? err.message };
    }
    const subject = encodeURIComponent(`xauto.lk enquiry — ${e.vehicleLabel ?? e.topic ?? "General"}`);
    const body = encodeURIComponent(`Hello xauto.lk,\n\nName: ${e.name}\nEmail: ${e.email}${e.phone ? `\nPhone: ${e.phone}` : ""}${e.preferredDate ? `\nPreferred date: ${e.preferredDate}` : ""}\n\n${e.message ?? ""}`);
    location.href = `mailto:hello@xauto.lk?subject=${subject}&body=${body}`;
    return { ok: true, message: "We couldn't reach our server, so your email app will open with the enquiry ready to send." };
  }
}
