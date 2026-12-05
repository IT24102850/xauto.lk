import { ApiError, api, esc, me, signOut, type ApiUser } from "../lib/api";

const sub = document.querySelector<HTMLElement>("[data-mfa-sub]")!;
const body = document.querySelector<HTMLElement>("[data-mfa-body]")!;
const alertBox = document.querySelector<HTMLElement>("[data-alert]")!;
const showAlert = (msg: string) => { alertBox.textContent = msg; alertBox.hidden = !msg; };
const next = () => { const n = new URLSearchParams(location.search).get("next"); return n && /^\/(?!\/)[\w\-/?=&.%#]*$/.test(n) ? n : "/admin/"; };
const steps = (n: number) => `<div class="mfa-steps" aria-hidden="true">${[1, 2, 3].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</div>`;

interface Status { enabled: boolean; enabledAt: string | null; recoveryLeft: number; sessionVerified: boolean; required: boolean }

me().then(async (user) => {
  if (!user) { location.replace(`/admin/signin/?next=${encodeURIComponent(location.pathname + location.search)}`); return; }
  const st = await api<Status>("/auth/mfa");
  if (st.enabled && !st.sessionVerified) {
    // 2FA was switched on in another session: this one predates it.
    await signOut();
    location.replace(`/admin/signin/?next=${encodeURIComponent(location.pathname)}`);
    return;
  }
  st.enabled ? renderManage(user, st) : renderIntro(user);
}).catch(() => showAlert("Couldn't load your account. Refresh to try again."));

/* ── Not set up yet ───────────────────────────────────────────────────── */
function renderIntro(user: ApiUser) {
  sub.textContent = user.role === "admin" ? "Required for every admin before the console opens. It takes about a minute." : "Add a second step to your sign-in.";
  body.innerHTML = `${steps(1)}
    <div class="mfa-step">
      <div class="mfa-head"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>
        <div><strong>You'll need an authenticator app</strong><span>Google Authenticator, Microsoft Authenticator, 1Password, Authy or similar. Signing in as <b>${esc(user.email)}</b>.</span></div></div>
      <button class="submit" type="button" data-start>Set up two-step verification</button>
    </div>`;
  body.querySelector("[data-start]")!.addEventListener("click", (e) => start(e.currentTarget as HTMLButtonElement));
}

async function start(btn: HTMLButtonElement) {
  btn.disabled = true; btn.textContent = "Preparing…";
  try {
    const s = await api<{ secret: string; uri: string; qr: string }>("/auth/mfa/setup", { method: "POST" });
    renderScan(s);
  } catch (e) { showAlert(e instanceof ApiError ? e.message : "Couldn't start setup."); btn.disabled = false; btn.textContent = "Try again"; }
}

function renderScan(s: { secret: string; uri: string; qr: string }) {
  sub.textContent = "Scan the code, then type the 6 digits your app shows.";
  body.innerHTML = `${steps(2)}
    <form class="form" data-enable novalidate>
      <div class="mfa-qr">
        <div class="qr" role="img" aria-label="QR code for your authenticator app">${s.qr}</div>
        <ol>
          <li>Open your authenticator app and tap <b>+</b> / <b>Scan a QR code</b>.</li>
          <li>Point it at this code. <b>xauto.lk</b> appears with a 6-digit code.</li>
          <li>Type that code below.</li>
        </ol>
      </div>
      <details><summary style="cursor:pointer;color:var(--mute);font-size:13px">Can't scan? Enter this key by hand</summary>
        <div class="mfa-secret"><span data-secret>${esc(s.secret)}</span><button type="button" data-copy>Copy</button></div>
        <a href="${esc(s.uri)}" style="font-size:12.5px;color:var(--mute)">On this phone? Open in your authenticator app</a>
      </details>
      <label class="field"><span>6-digit code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="123 456" class="otp"><small class="err" data-err="code"></small></label>
      <button class="submit" type="submit">Turn on two-step verification</button>
    </form>`;
  body.querySelector("[data-copy]")!.addEventListener("click", async (e) => {
    await navigator.clipboard.writeText(s.secret.replace(/\s/g, "")).catch(() => undefined);
    (e.currentTarget as HTMLButtonElement).textContent = "Copied";
  });
  const form = body.querySelector<HTMLFormElement>("[data-enable]")!;
  const input = form.querySelector<HTMLInputElement>("input")!;
  input.focus();
  input.addEventListener("input", () => { if (/^\d{6}$/.test(input.value.replace(/\s/g, ""))) form.requestSubmit(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = form.querySelector<HTMLElement>("[data-err=code]")!;
    const btn = form.querySelector<HTMLButtonElement>(".submit")!;
    err.textContent = ""; showAlert("");
    if (input.value.replace(/\s/g, "").length !== 6) { err.textContent = "Enter the 6-digit code"; return; }
    btn.disabled = true; btn.textContent = "Checking…";
    try {
      const r = await api<{ recoveryCodes: string[] }>("/auth/mfa/enable", { body: { code: input.value.replace(/\s/g, "") } });
      renderCodes(r.recoveryCodes, true);
    } catch (x) {
      err.textContent = x instanceof ApiError ? x.message : "Something went wrong.";
      input.value = ""; input.focus();
      btn.disabled = false; btn.textContent = "Turn on two-step verification";
    }
  });
}

/* ── Recovery codes: shown exactly once ───────────────────────────────── */
function renderCodes(codes: string[], fresh: boolean) {
  sub.textContent = fresh ? "Two-step verification is on. Save these recovery codes now." : "Your new recovery codes. The old ones no longer work.";
  body.innerHTML = `${fresh ? steps(3) : ""}
    <div class="mfa-step">
      <div class="mfa-head"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        <div><strong>If you lose your phone</strong><span>Each code signs you in once instead of an authenticator code. Keep them in a password manager or printed somewhere safe. They won't be shown again.</span></div></div>
      <div class="mfa-codes" aria-label="Recovery codes">${codes.map((c) => `<span>${esc(c)}</span>`).join("")}</div>
      <div class="mfa-codes-actions"><button type="button" data-copy>Copy</button><button type="button" data-dl>Download .txt</button></div>
      <label class="check"><input type="checkbox" data-saved><span>I've saved my recovery codes somewhere safe.</span></label>
      <button class="submit" type="button" data-done disabled>Continue to the console</button>
    </div>`;
  const text = `xauto.lk admin recovery codes\nGenerated ${new Date().toLocaleString()}\nEach code works once.\n\n${codes.join("\n")}\n`;
  body.querySelector("[data-copy]")!.addEventListener("click", async (e) => { await navigator.clipboard.writeText(text).catch(() => undefined); (e.currentTarget as HTMLButtonElement).textContent = "Copied"; });
  body.querySelector("[data-dl]")!.addEventListener("click", () => {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "text/plain" })), download: "xauto-recovery-codes.txt" });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  const done = body.querySelector<HTMLButtonElement>("[data-done]")!;
  body.querySelector<HTMLInputElement>("[data-saved]")!.addEventListener("change", (e) => (done.disabled = !(e.target as HTMLInputElement).checked));
  done.addEventListener("click", () => location.assign(next()));
}

/* ── Already on ───────────────────────────────────────────────────────── */
function renderManage(user: ApiUser, st: Status) {
  sub.textContent = "Two-step verification is on for this account.";
  body.innerHTML = `<div class="mfa-step">
      <div class="mfa-head"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
        <div><strong>Protected</strong><span>${esc(user.email)} · on since ${st.enabledAt ? new Date(st.enabledAt).toLocaleDateString("en-LK", { day: "numeric", month: "short", year: "numeric" }) : "—"} · <b>${st.recoveryLeft}</b> recovery code${st.recoveryLeft === 1 ? "" : "s"} left</span></div></div>
      ${st.recoveryLeft <= 3 ? `<div class="alert error">You're running low on recovery codes. Make a new set below.</div>` : ""}
      <form class="form" data-regen novalidate>
        <label class="field"><span>New recovery codes: enter a current authenticator code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required placeholder="123 456" class="otp"><small class="err" data-err="code"></small></label>
        <button class="submit" type="submit">Generate new recovery codes</button>
      </form>
      <p class="mfa-alt">${user.role === "admin" ? "Two-step verification can't be switched off for admins. New phone? Ask an owner to reset it from Admin team, then set it up again." : ""} <a href="${user.role === "admin" ? "/admin/" : "/account/"}" style="color:var(--text);font-weight:700">Back to the console →</a></p>
    </div>`;
  const form = body.querySelector<HTMLFormElement>("[data-regen]")!;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = form.querySelector<HTMLInputElement>("input")!, err = form.querySelector<HTMLElement>("[data-err=code]")!;
    err.textContent = "";
    try { renderCodes((await api<{ recoveryCodes: string[] }>("/auth/mfa/recovery-codes", { body: { code: input.value.replace(/\s/g, "") } })).recoveryCodes, false); }
    catch (x) { err.textContent = x instanceof ApiError ? x.message : "Something went wrong."; }
  });
}
