import { getCurrentUser, pathForRole } from "./demo-store";
const status = document.querySelector<HTMLElement>("#dashboard-status");
const user = getCurrentUser();
if (user) location.replace(pathForRole(user.role));
else if (status) {
  status.textContent = "No active local demo session found. Sign in to choose a demo workspace.";
  setTimeout(() => location.replace("/auth/?next=%2Fdashboard%2F"), 800);
}
