/**
 * The photo picker used by the dealer's vehicle form.
 *
 * Files are resized in the browser and uploaded one at a time to /api/uploads, which returns a
 * stored path. The field's value is the ordered list of those paths — the first one is the cover
 * photo everywhere else on the site, so order matters and is editable.
 *
 * Pasted links still work: a dealer who already hosts photos elsewhere shouldn't have to
 * re-upload them.
 */
import { ACCEPT, uploadImage } from "../../lib/upload";
import { esc } from "../../lib/api";

export const MAX_IMAGES = 20;

interface Shot {
  url: string;      // empty while an upload is in flight
  label: string;    // file name or host, shown under the thumbnail
  busy?: boolean;
  error?: string;
}

export interface ImageField {
  /** The ordered list of stored references, ready to submit. */
  value(): string[];
  /** True while an upload is still running, so the form can hold off submitting. */
  busy(): boolean;
}

/** A short caption: the file name for photos we host, the host name for linked ones. */
const labelFor = (url: string) => {
  try {
    const u = new URL(url, location.origin);
    if (u.origin === location.origin) return decodeURIComponent(u.pathname.split("/").pop() ?? "").replace(/\.[^.]+$/, "").slice(0, 40) || "photo";
    return u.hostname.replace(/^www\./, "");
  } catch { return "photo"; }
};

/** The markup openForm drops into its grid; mountImageField() brings it to life. */
export function imageFieldHtml(name: string, label: string, help?: string): string {
  return `<div class="f span2 photos" data-photos="${esc(name)}">
    <span>${esc(label)}<em class="photo-count" data-count></em></span>
    <div class="photo-drop" data-drop>
      <div class="photo-grid" data-grid></div>
      <div class="photo-empty" data-empty>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16l4.5-5 3.5 4 2.5-3L20 16"/><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/></svg>
        <p>Drag photos here, or <button type="button" class="link" data-pick>browse your device</button></p>
        <small>JPEG, PNG or WebP. They're resized before upload, so phone photos are fine.</small>
      </div>
    </div>
    <div class="photo-bar">
      <button type="button" class="btn sm" data-pick>Add photos</button>
      <button type="button" class="btn sm ghost" data-link>Add a link</button>
      <input type="file" accept="${ACCEPT}" multiple hidden data-file>
    </div>
    ${help ? `<small class="help">${esc(help)}</small>` : ""}
    <small class="err" data-err="${esc(name)}"></small>
  </div>`;
}

export function mountImageField(root: HTMLElement, initial: readonly string[] = []): ImageField {
  const grid = root.querySelector<HTMLElement>("[data-grid]")!;
  const empty = root.querySelector<HTMLElement>("[data-empty]")!;
  const count = root.querySelector<HTMLElement>("[data-count]")!;
  const file = root.querySelector<HTMLInputElement>("[data-file]")!;
  const drop = root.querySelector<HTMLElement>("[data-drop]")!;

  const shots: Shot[] = initial.filter(Boolean).map((url) => ({ url, label: labelFor(url) }));
  let dragFrom = -1;

  function paint() {
    const n = shots.length;
    empty.hidden = n > 0;
    count.textContent = n ? ` — ${n} of ${MAX_IMAGES}${n > 1 ? ", first one is the cover" : ""}` : "";
    grid.innerHTML = shots.map((s, i) => {
      const state = s.busy ? " busy" : s.error ? " bad" : "";
      const img = s.url ? `<img src="${esc(s.url)}" alt="" loading="lazy">` : "";
      return `<figure class="shot${state}" draggable="${s.busy ? "false" : "true"}" data-i="${i}" tabindex="0" aria-label="Photo ${i + 1} of ${n}${i === 0 ? ", cover" : ""}">
        ${img}
        ${s.busy ? '<span class="shot-spin" aria-label="Uploading"></span>' : ""}
        ${i === 0 && !s.busy && !s.error ? '<span class="shot-tag">Cover</span>' : ""}
        ${s.error ? `<span class="shot-err" title="${esc(s.error)}">Failed</span>` : ""}
        <div class="shot-ops">
          <button type="button" data-op="left" ${i === 0 ? "disabled" : ""} title="Move earlier" aria-label="Move photo ${i + 1} earlier">‹</button>
          <button type="button" data-op="right" ${i === n - 1 ? "disabled" : ""} title="Move later" aria-label="Move photo ${i + 1} later">›</button>
          <button type="button" data-op="drop" title="Remove" aria-label="Remove photo ${i + 1}">✕</button>
        </div>
        <figcaption>${esc(s.label)}</figcaption>
      </figure>`;
    }).join("");
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= shots.length || from === to) return;
    shots.splice(to, 0, ...shots.splice(from, 1));
    paint();
    grid.querySelector<HTMLElement>(`.shot[data-i="${to}"]`)?.focus();
  }

  grid.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-op]");
    if (!btn) return;
    const i = Number(btn.closest<HTMLElement>(".shot")!.dataset.i);
    if (btn.dataset.op === "drop") { shots.splice(i, 1); paint(); }
    else move(i, btn.dataset.op === "left" ? i - 1 : i + 1);
  });

  // Keyboard reordering, because drag-and-drop is unusable on a phone and with a screen reader.
  grid.addEventListener("keydown", (e) => {
    const fig = (e.target as HTMLElement).closest<HTMLElement>(".shot");
    if (!fig || !e.altKey) return;
    const i = Number(fig.dataset.i);
    if (e.key === "ArrowLeft") { e.preventDefault(); move(i, i - 1); }
    if (e.key === "ArrowRight") { e.preventDefault(); move(i, i + 1); }
  });

  grid.addEventListener("dragstart", (e) => {
    const fig = (e.target as HTMLElement).closest<HTMLElement>(".shot");
    if (!fig) return;
    dragFrom = Number(fig.dataset.i);
    e.dataTransfer?.setData("text/plain", String(dragFrom));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    fig.classList.add("lifted");
  });
  grid.addEventListener("dragend", () => { dragFrom = -1; grid.querySelectorAll(".lifted,.over").forEach((el) => el.classList.remove("lifted", "over")); });
  grid.addEventListener("dragover", (e) => {
    if (dragFrom < 0) return;
    e.preventDefault();
    const fig = (e.target as HTMLElement).closest<HTMLElement>(".shot");
    grid.querySelectorAll(".over").forEach((el) => el.classList.remove("over"));
    if (fig && Number(fig.dataset.i) !== dragFrom) fig.classList.add("over");
  });
  grid.addEventListener("drop", (e) => {
    if (dragFrom < 0) return;
    e.preventDefault(); e.stopPropagation();
    const fig = (e.target as HTMLElement).closest<HTMLElement>(".shot");
    if (fig) move(dragFrom, Number(fig.dataset.i));
    dragFrom = -1;
  });

  /* ── Adding ────────────────────────────────────────────────────────── */
  async function add(files: readonly File[]) {
    const room = MAX_IMAGES - shots.length;
    if (room <= 0) { flash(`That's the limit of ${MAX_IMAGES} photos.`); return; }
    const batch = files.slice(0, room);
    if (batch.length < files.length) flash(`Only the first ${batch.length} were added — the limit is ${MAX_IMAGES}.`);

    for (const f of batch) {
      const shot: Shot = { url: "", label: f.name.replace(/\.[^.]+$/, "").slice(0, 40), busy: true };
      shots.push(shot);
      paint();
      try {
        // Show the local file while it uploads, so the dealer sees what they picked immediately.
        shot.url = URL.createObjectURL(f);
        paint();
        const { url } = await uploadImage(f);
        URL.revokeObjectURL(shot.url);
        shot.url = url; shot.busy = false;
      } catch (err) {
        shot.busy = false;
        shot.error = err instanceof Error ? err.message : "Upload failed";
        flash(shot.error);
      }
      paint();
    }
  }

  function flash(msg: string) {
    const el = root.querySelector<HTMLElement>("[data-err]")!;
    el.textContent = msg;
    root.classList.add("invalid");
    setTimeout(() => { if (el.textContent === msg) { el.textContent = ""; root.classList.remove("invalid"); } }, 5000);
  }

  root.querySelectorAll<HTMLButtonElement>("[data-pick]").forEach((b) => b.addEventListener("click", () => file.click()));
  file.addEventListener("change", () => { void add([...(file.files ?? [])]); file.value = ""; });

  root.querySelector<HTMLButtonElement>("[data-link]")!.addEventListener("click", () => {
    const url = prompt("Paste the photo's web address")?.trim();
    if (!url) return;
    if (!/^https?:\/\/\S+$/i.test(url)) { flash("That doesn't look like an http(s) address."); return; }
    if (shots.length >= MAX_IMAGES) { flash(`That's the limit of ${MAX_IMAGES} photos.`); return; }
    shots.push({ url, label: labelFor(url) });
    paint();
  });

  for (const ev of ["dragenter", "dragover"] as const) {
    drop.addEventListener(ev, (e) => {
      if (dragFrom > -1 || !e.dataTransfer?.types.includes("Files")) return;
      e.preventDefault(); drop.classList.add("hot");
    });
  }
  drop.addEventListener("dragleave", (e) => { if (!drop.contains(e.relatedTarget as Node)) drop.classList.remove("hot"); });
  drop.addEventListener("drop", (e) => {
    if (dragFrom > -1) return;
    e.preventDefault(); drop.classList.remove("hot");
    const files = [...(e.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (files.length) void add(files);
  });

  paint();
  return {
    value: () => shots.filter((s) => s.url && !s.busy && !s.error).map((s) => s.url),
    busy: () => shots.some((s) => s.busy),
  };
}
