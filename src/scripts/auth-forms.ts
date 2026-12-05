import { ApiError, api, homeFor, me, safeNext, type ApiUser } from "../lib/api";

const form = document.querySelector<HTMLFormElement>("[data-auth]")!;
const mode = form.dataset.auth as "signin" | "signup" | "forgot" | "reset";
const alertBox = form.querySelector<HTMLElement>("[data-alert]")!;
const successBox = form.querySelector<HTMLElement>("[data-success]");
const submit = form.querySelector<HTMLButtonElement>(".submit")!;
const params = new URLSearchParams(location.search);
const home = (u: ApiUser) => form.dataset.home && u.role === "admin" ? form.dataset.home : homeFor(u);

/* Already signed in? Skip the form. */
if (mode === "signin" || mode === "signup") me().then((u) => { if (u) location.replace(safeNext(home(u))); });

/* ── Field helpers ────────────────────────────────────────────────────── */
const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | null;
function setErrors(fields: Record<string, string>) {
  form.querySelectorAll<HTMLElement>("[data-err]").forEach((el) => {
    const msg = fields[el.dataset.err!] ?? "";
    el.textContent = msg;
    el.closest(".field")?.classList.toggle("invalid", !!msg);
  });
  const first = Object.keys(fields)[0];
  if (first) field(first)?.focus();
}
function showAlert(msg: string) { alertBox.textContent = msg; alertBox.hidden = !msg; }
function busy(on: boolean, label?: string) {
  submit.disabled = on; submit.classList.toggle("busy", on);
  if (label) submit.textContent = label;
}

/* Show/hide password + Caps Lock hint */
form.querySelectorAll<HTMLButtonElement>("[data-reveal]").forEach((b) => b.addEventListener("click", () => {
  const input = b.previousElementSibling as HTMLInputElement;
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  b.textContent = show ? "Hide" : "Show"; b.setAttribute("aria-label", show ? "Hide password" : "Show password");
}));
form.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((input) => {
  const caps = input.closest(".field")?.querySelector<HTMLElement>("[data-caps]");
  if (caps) ["keydown", "keyup"].forEach((ev) => input.addEventListener(ev, (e) => { caps.hidden = !(e as KeyboardEvent).getModifierState?.("CapsLock"); }));
});

/* Password strength: mirrors the server rules (10+ chars, letters + numbers) plus two bonus signals. */
const meter = form.querySelector<HTMLElement>("[data-meter]");
const pw = field("password");
if (meter && pw) pw.addEventListener("input", () => {
  const v = pw.value;
  const rules = { len: v.length >= 10, mix: /[a-z]/i.test(v) && /\d/.test(v), case: /[a-z]/.test(v) && /[A-Z]/.test(v), sym: /[^a-z0-9]/i.test(v) };
  form.querySelectorAll<HTMLElement>("[data-rule]").forEach((li) => li.classList.toggle("ok", rules[li.dataset.rule as keyof typeof rules]));
  // 0 empty · 1 below the server minimum · 2 acceptable · 3–4 stronger (case mix, symbols, length)
  const score = !v ? 0 : !(rules.len && rules.mix) ? 1 : 2 + Number(rules.case) + Number(rules.sym) + Number(v.length >= 16);
  meter.dataset.score = String(Math.min(4, score));
});

/* Sign-up: toggle dealer fields */
if (mode === "signup") {
  const dealer = form.querySelector<HTMLElement>("[data-dealer]")!;
  const sync = () => {
    const isDealer = (form.querySelector<HTMLInputElement>('input[name="accountType"]:checked')?.value) === "vendor";
    dealer.hidden = !isDealer;
    field("dealership.name")!.required = isDealer;
    submit.textContent = isDealer ? "Register dealership" : "Create account";
  };
  form.querySelectorAll('input[name="accountType"]').forEach((r) => r.addEventListener("change", sync));
  if (params.get("type") === "dealer") form.querySelector<HTMLInputElement>('input[value="vendor"]')!.checked = true;
  sync();
}

if (mode === "reset") {
  const email = params.get("email");
  const el = document.querySelector("[data-reset-email]");
  if (el && email) el.textContent = email;
  if (!params.get("token") || !email) { showAlert("This reset link is incomplete. Request a new one from the Forgot password page."); submit.disabled = true; }
}

/* ── Two-step sign-in: after the password, swap the form to an authenticator-code step ── */
let ticket: string | null = null;
let ticketTimer: ReturnType<typeof setTimeout> | undefined;
function askForCode(t: string) {
  ticket = t;
  form.querySelectorAll<HTMLElement>(".field, .auth-row").forEach((el) => (el.hidden = true));
  const step = document.createElement("div");
  step.className = "mfa-step";
  step.innerHTML = `<div class="mfa-head"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>
      <div><strong>Two-step verification</strong><span>Open your authenticator app and enter the 6-digit code for xauto.lk.</span></div></div>
    <label class="field"><span>Authenticator code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="14" required placeholder="123 456" spellcheck="false" class="otp"><small class="err" data-err="code"></small></label>
    <p class="mfa-alt">Lost your phone? Enter one of your recovery codes (like <code>ABCDE-FGHJK</code>) instead. · <button type="button" data-restart>Start over</button></p>`;
  submit.before(step);
  const input = step.querySelector<HTMLInputElement>("input")!;
  input.focus();
  // Auto-submit when six digits are in (pasted or typed).
  input.addEventListener("input", () => { if (/^\d{6}$/.test(input.value.replace(/\s/g, ""))) form.requestSubmit(); });
  step.querySelector("[data-restart]")!.addEventListener("click", () => location.reload());
  clearTimeout(ticketTimer);
  ticketTimer = setTimeout(() => { showAlert("That took a while, so we stopped waiting. Enter your password again."); setTimeout(() => location.reload(), 2500); }, 4.5 * 60 * 1000);
}

/* ── Submit ───────────────────────────────────────────────────────────── */
function localCheck(): Record<string, string> {
  const errs: Record<string, string> = {};
  const email = field("email");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())) errs.email = "Enter a valid email address";
  if (mode === "signin" && ticket) {
    if (field("code")!.value.replace(/\s/g, "").length < 6) errs.code = "Enter the 6-digit code";
    return errs;
  }
  if (mode === "signin" && !field("password")!.value) errs.password = "Enter your password";
  if (mode === "signup" || mode === "reset") {
    const p = field("password")!.value;
    if (p.length < 10) errs.password = "Use at least 10 characters";
    else if (!(/[a-z]/i.test(p) && /\d/.test(p))) errs.password = "Mix letters and numbers";
    if (field("confirm")!.value !== p) errs.confirm = "Passwords don't match";
  }
  if (mode === "signup") {
    if (field("name")!.value.trim().length < 2) errs.name = "Enter your full name";
    if (field("dealership.name")!.required && field("dealership.name")!.value.trim().length < 2) errs["dealership.name"] = "Enter your dealership name";
    if (!(field("acceptTerms") as HTMLInputElement).checked) errs.acceptTerms = "Please accept the terms to continue";
  }
  return errs;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showAlert(""); if (successBox) successBox.hidden = true;
  const errs = localCheck();
  setErrors(errs);
  if (Object.keys(errs).length) return;
  const v = (n: string) => field(n)?.value.trim() ?? "";
  const label = submit.textContent!;
  busy(true, { signin: "Signing in…", signup: "Creating your account…", forgot: "Sending…", reset: "Saving…" }[mode]);
  try {
    if (mode === "signin" && ticket) {
      const { user } = await api<{ user: ApiUser }>("/auth/mfa/verify", { body: { ticket, code: field("code")!.value.trim() } });
      location.assign(safeNext(home(user)));
      return;
    }
    if (mode === "signin") {
      const r = await api<{ user?: ApiUser; mfaRequired?: boolean; ticket?: string }>("/auth/login", { body: { email: v("email"), password: field("password")!.value } });
      if (r.mfaRequired && r.ticket) { askForCode(r.ticket); busy(false, "Verify and sign in"); return; }
      location.assign(safeNext(home(r.user!)));
      return;
    }
    if (mode === "signup") {
      const isDealer = form.querySelector<HTMLInputElement>('input[name="accountType"]:checked')!.value === "vendor";
      const { user } = await api<{ user: ApiUser }>("/auth/register", { body: {
        name: v("name"), email: v("email"), phone: v("phone") || undefined, password: field("password")!.value,
        accountType: isDealer ? "vendor" : "customer", acceptTerms: true,
        dealership: isDealer ? { name: v("dealership.name"), city: v("dealership.city") || undefined, registrationNo: v("dealership.registrationNo") || undefined } : undefined,
      } });
      location.assign(safeNext(home(user)));
      return;
    }
    if (mode === "forgot") {
      const r = await api<{ message: string }>("/auth/forgot-password", { body: { email: v("email") } });
      successBox!.textContent = r.message; successBox!.hidden = false;
      form.reset();
    }
    if (mode === "reset") {
      await api("/auth/reset-password", { body: { email: params.get("email"), token: params.get("token"), password: field("password")!.value } });
      successBox!.innerHTML = 'Password updated. <a href="/signin/">Sign in with your new password</a>.';
      successBox!.hidden = false;
      form.querySelectorAll("input,button").forEach((el) => ((el as HTMLInputElement).disabled = true));
      return;
    }
  } catch (err) {
    if (err instanceof ApiError) {
      setErrors(err.fields);
      showAlert(err.message);
    } else showAlert("Something went wrong. Please try again.");
  }
  busy(false, label);
});
