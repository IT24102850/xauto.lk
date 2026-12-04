export {};

const status = document.querySelector<HTMLElement>("#showroom-status");
const canvas = document.querySelector<HTMLCanvasElement>("#showroom-canvas");

if (status && canvas) {
  const revealFallback = (message: string): void => {
    status.textContent = message;
    status.hidden = false;
  };

  window.setTimeout(() => {
    void import("./showroom-scene.js")
      .then(({ initializeShowroomScene }) => initializeShowroomScene(canvas, status))
      .catch((error: unknown) => {
        console.error("Could not start the 3D showroom.", error);
        revealFallback("The 3D experience is unavailable right now. You can still explore every showroom story by scrolling.");
      });
  }, 250);
}
