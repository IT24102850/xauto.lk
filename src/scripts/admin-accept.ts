import { ApiError, api, esc } from "../lib/api";

const token = new URLSearchParams(location.search).get("token") ?? "";
// Keep the token out of the address bar (and history/screenshots) once it's been read.
history.replaceState(null, "", location.pathname);

const form = document.querySelector<HTMLFormElement>("[data-invite]")!;
const sub = document.querySelector<HTMLElement>("[data-invite-sub]")!;
const alertBox = form.querySelector<HTMLElement>("[data-alert]")!;
const field = (n: string) => form.elements.namedItem(n) as HTMLInputElement;
const showAlert = (m: string) => { alertBox.textContent = m; alertBox.hidden = !m; };
function setErrors(errs: Record<string, string>) {
  form.querySelectorAll<HTMLElement>("[data-err]").forEach((el) => { const m = errs[el.dataset.err!] ?? ""; el.textContent = m; el.closest(".field")?.classList.toggle("invalid", !!m); });
}

interface Invite { email: string; name?: string; level: "owner" | "admin"; invitedBy?: string; expiresAt: string; hasAccount: boolean }
let invite: Invite;

form.querySelector<HTMLButtonElement>("[data-reveal]")?.addEventListener("click", (e) => {
  const b = e.currentTarget as HTMLButtonElement, input = field("password");
  input.type = input.type === "password" ? "text" : "password";
  b.textContent = input.type === "password" ? "Show" : "Hide";
});

(async () => {
  if (token.length < 20) { sub.textContent = "This link is incomplete. Open the full link from your invitation email."; return; }
  try {
    invite = await api<Invite>(`/auth/admin-invite?token=${encodeURIComponent(token)}`);
  } catch {
    sub.textContent = "This invitation is invalid, expired or already used. Ask an owner to send a new one.";
    return;
  }
  sub.innerHTML = invite.hasAccount ? `You already have an xauto.lk account. Confirm it's you with your password.` : `Create your admin account.`;
  form.querySelector<HTMLElement>("[data-invite-card]")!.innerHTML =
    `<b>${esc(invite.invitedBy ?? "An owner")}</b> invited <b>${esc(invite.email)}</b> to join as <b>${invite.level === "owner" ? "an owner" : "an admin"}</b>. The invitation expires ${new Date(invite.expiresAt).toLocaleString("en-LK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`;
  form.querySelectorAll<HTMLElement>("[data-new-only]").forEach((el) => (el.hidden = invite.hasAccount));
  form.querySelector<HTMLElement>("[data-pw-label]")!.textContent = invite.hasAccount ? "Your current password" : "Choose a password";
  field("password").autocomplete = invite.hasAccount ? "current-password" : "new-password";
  if (invite.name) field("name").value = invite.name;
  form.hidden = false;
  (invite.hasAccount ? field("password") : field("name")).focus();
})();

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showAlert("");
  const errs: Record<string, string> = {};
  const pw = field("password").value;
  if (!invite.hasAccount) {
    if (field("name").value.trim().length < 2) errs.name = "Enter your full name";
    if (pw.length < 10) errs.password = "Use at least 10 characters";
    else if (!(/[a-z]/i.test(pw) && /\d/.test(pw))) errs.password = "Mix letters and numbers";
    if (field("confirm").value !== pw) errs.confirm = "Passwords don't match";
  } else if (!pw) errs.password = "Enter your password";
  setErrors(errs);
  if (Object.keys(errs).length) return;
  const btn = form.querySelector<HTMLButtonElement>(".submit")!;
  btn.disabled = true; btn.textContent = "Joining…";
  try {
    await api("/auth/admin-invite/accept", { body: { token, password: pw, ...(!invite.hasAccount && { name: field("name").value.trim() }) } });
    location.replace("/admin/security/");
  } catch (x) {
    if (x instanceof ApiError) { setErrors(x.fields); showAlert(x.message); } else showAlert("Something went wrong. Try again.");
    btn.disabled = false; btn.textContent = "Accept invitation";
  }
});
