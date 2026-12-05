import { homeFor, me, signOut, userHint, type ApiUser } from "../lib/api";

const ROLE_LABEL: Record<ApiUser["role"], string> = { admin: "Site owner", vendor: "Dealer", customer: "Buyer" };

document.querySelectorAll<HTMLElement>("[data-acct]").forEach((root) => {
  const btn = root.querySelector<HTMLButtonElement>(".acct-btn")!;
  const menu = root.querySelector<HTMLElement>(".acct-menu")!;
  const initial = root.querySelector<HTMLElement>(".acct-initial")!;
  const out = root.querySelector<HTMLElement>(".acct-out")!;
  const inn = root.querySelector<HTMLElement>(".acct-in")!;

  const paint = (u: Pick<ApiUser, "name" | "role"> & Partial<ApiUser> | null) => {
    root.classList.toggle("signed-in", !!u);
    out.hidden = !!u; inn.hidden = !u;
    initial.hidden = !u;
    btn.setAttribute("aria-label", u ? `Account: ${u.name}` : "Account — sign in or create an account");
    if (!u) return;
    initial.textContent = u.name.trim().charAt(0).toUpperCase();
    root.querySelector("[data-acct-name]")!.textContent = u.name;
    root.querySelector("[data-acct-email]")!.textContent = u.email ?? "";
    root.querySelector("[data-acct-role]")!.textContent = u.role === "vendor" && u.vendor ? `${ROLE_LABEL.vendor} · ${u.vendor.name}` : ROLE_LABEL[u.role];
    const home = root.querySelector<HTMLAnchorElement>("[data-acct-home]")!;
    home.href = homeFor(u);
    home.textContent = u.role === "admin" ? "Open admin console" : u.role === "vendor" ? "Open dealer workspace" : "Open my account";
  };

  paint(userHint()); // instant, from the last known session
  me().then(paint);

  const close = (focus = false) => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); if (focus) btn.focus(); };
  const open = () => {
    menu.hidden = false; btn.setAttribute("aria-expanded", "true");
    (menu.querySelector<HTMLElement>(`${out.hidden ? ".acct-in" : ".acct-out"} [role=menuitem]`))?.focus();
  };
  btn.addEventListener("click", (e) => { e.stopPropagation(); menu.hidden ? open() : close(); });
  document.addEventListener("click", (e) => { if (!root.contains(e.target as Node)) close(); });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close(true);
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...menu.querySelectorAll<HTMLElement>(`${out.hidden ? ".acct-in" : ".acct-out"} [role=menuitem]`)];
    const i = items.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  });
  root.querySelector("[data-acct-signout]")?.addEventListener("click", async () => {
    await signOut();
    paint(null); close();
    if (/^\/(admin|vendor|account)\//.test(location.pathname)) location.assign("/");
  });
});
