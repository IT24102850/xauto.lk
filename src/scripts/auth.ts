import { getCurrentUser, pathForRole, signIn, signUpVendor } from "./demo-store";

const loginTab = document.querySelector<HTMLButtonElement>("#login-tab");
const signupTab = document.querySelector<HTMLButtonElement>("#signup-tab");
const loginPanel = document.querySelector<HTMLElement>("#login-panel");
const signupPanel = document.querySelector<HTMLElement>("#signup-panel");
const params = new URLSearchParams(location.search);
const redirectTarget = params.get("next");

function safeRedirect(userRole: "admin" | "vendor" | "customer"): string {
  const allowed = ["/admin/", "/vendor/", "/dashboard/", "/marketplace/"];
  return redirectTarget && allowed.includes(redirectTarget) ? redirectTarget : pathForRole(userRole);
}

function chooseTab(tab: "login" | "signup"): void {
  const signup = tab === "signup";
  if (loginTab) { loginTab.classList.toggle("active", !signup); loginTab.setAttribute("aria-selected", String(!signup)); }
  if (signupTab) { signupTab.classList.toggle("active", signup); signupTab.setAttribute("aria-selected", String(signup)); }
  if (loginPanel) loginPanel.hidden = signup;
  if (signupPanel) signupPanel.hidden = !signup;
}

loginTab?.addEventListener("click", () => chooseTab("login"));
signupTab?.addEventListener("click", () => chooseTab("signup"));
if (params.get("mode") === "signup") chooseTab("signup");

const existing = getCurrentUser();
if (existing) location.replace(pathForRole(existing.role));

document.querySelector<HTMLFormElement>("#login-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  const result = signIn(String(data.get("email") ?? ""), String(data.get("password") ?? ""));
  const message = document.querySelector<HTMLElement>("#login-message");
  if (message) message.textContent = result.message;
  if (result.ok && result.user) location.assign(safeRedirect(result.user.role));
});

document.querySelector<HTMLFormElement>("#signup-form")?.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget as HTMLFormElement;
  const data = new FormData(form);
  const result = signUpVendor(
    String(data.get("name") ?? ""),
    String(data.get("email") ?? ""),
    String(data.get("vendorName") ?? ""),
    String(data.get("password") ?? ""),
  );
  const message = document.querySelector<HTMLElement>("#signup-message");
  if (message) message.textContent = result.message;
  if (result.ok) location.assign("/vendor/");
});

document.querySelectorAll<HTMLButtonElement>("[data-demo-login]").forEach((button) => {
  button.addEventListener("click", () => {
    const admin = button.dataset.demoLogin === "admin";
    const email = document.querySelector<HTMLInputElement>('#login-form input[name="email"]');
    const password = document.querySelector<HTMLInputElement>('#login-form input[name="password"]');
    if (email) email.value = admin ? "admin@xauto.lk" : "vendor@xauto.lk";
    if (password) password.value = admin ? "owner-demo" : "vendor-demo";
    document.querySelector<HTMLFormElement>("#login-form")?.requestSubmit();
  });
});
