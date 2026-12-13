/** The podium only exists in the light theme: load three.js and the cars only when light is (or becomes) active. */
const pod = document.querySelector<HTMLElement>("[data-podium]");
const boot = () => {
  if (!pod || pod.dataset.booted || document.documentElement.dataset.theme !== "light") return;
  pod.dataset.booted = "1";
  import("./podium").then((m) => m.startPodium(pod)).catch((err) => { console.warn("Podium unavailable, showing the still.", err); pod.classList.add("pod-error"); });
};
boot();
addEventListener("xauto:theme", boot);
