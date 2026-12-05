import { collection, type Car } from "../data/collection";
import { sendEnquiry } from "../lib/enquiry";

const cars: Record<string, Car> = Object.fromEntries(collection.map((car) => [car.id, car]));

function requireElement<T extends HTMLElement>(selector: string, root: ParentNode = document): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Required showroom element not found: ${selector}`);
  }
  return element;
}

const backdrop = requireElement<HTMLDivElement>("#vehicle-backdrop");
const dialog = requireElement<HTMLElement>(".vehicle-dialog", backdrop);
const closeButton = requireElement<HTMLButtonElement>(".dialog-close", backdrop);
const inquiryForm = requireElement<HTMLFormElement>("#inquiry-form");
const dialogTitle = requireElement<HTMLHeadingElement>("#dialog-title");
const dialogTrim = requireElement<HTMLElement>("#dialog-trim");
const dialogCategory = requireElement<HTMLElement>("#dialog-category");
const dialogPrice = requireElement<HTMLElement>("#dialog-price");
const dialogSpecs = requireElement<HTMLDListElement>("#dialog-specs");
const dialogImage = requireElement<HTMLImageElement>("#dialog-image");
const dialogInquiry = requireElement<HTMLButtonElement>("#dialog-inquiry");
const dialog3d = requireElement<HTMLAnchorElement>("#dialog-3d");
const dialogDescription = requireElement<HTMLParagraphElement>(".dialog-description");
const successMessage = requireElement<HTMLElement>(".inquiry-success", inquiryForm);
let lastFocused: HTMLElement | null = null;

function openDialog(car: Car | null): void {
  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  if (car) {
    dialogTitle.textContent = car.name;
    dialogTrim.textContent = car.trim;
    dialogCategory.textContent = car.category;
    dialogPrice.innerHTML = `${car.price}<small>Indicative asking price · subject to confirmation</small>`;
    dialogDescription.textContent = `Interested in the ${car.name}? Ask our team about its history, arrange a personal viewing, or talk through available options.`;
    dialogImage.src = car.image;
    dialogImage.alt = car.alt;
    dialogSpecs.innerHTML = car.specs
      .map(([label, value]) => `<div class="dialog-spec"><dt>${label}</dt><dd>${value}</dd></div>`)
      .join("");
    dialogInquiry.hidden = false;
    dialog3d.href = `/showroom/?car=${encodeURIComponent(car.id)}`;
    dialog3d.hidden = false;
  } else {
    dialogTitle.textContent = "Let’s find your next drive.";
    dialogTrim.textContent = "Talk to our team";
    dialogCategory.textContent = "A conversation, not a commitment";
    dialogPrice.textContent = "";
    dialogDescription.textContent = "Tell our team what you’re looking for. Ask about available cars, arrange a viewing, or discuss your options.";
    dialogSpecs.innerHTML = "";
    dialogImage.src = "/cars/taycan.webp";
    dialogImage.alt = "Black Porsche Taycan, studio render";
    dialogInquiry.hidden = true;
    dialog3d.hidden = true;
  }

  inquiryForm.classList.toggle("visible", !car);
  successMessage.classList.remove("visible");
  inquiryForm.reset();
  backdrop.classList.add("open");
  backdrop.setAttribute("aria-hidden", "false");
  document.body.classList.add("dialog-open");

  window.setTimeout(() => {
    if (car) {
      closeButton.focus();
    } else {
      requireElement<HTMLInputElement>("input", inquiryForm).focus();
    }
  }, 30);
}

function closeDialog(): void {
  backdrop.classList.remove("open");
  backdrop.setAttribute("aria-hidden", "true");
  document.body.classList.remove("dialog-open");
  lastFocused?.focus();
}

document.querySelectorAll<HTMLButtonElement>("[data-car]").forEach((button) => {
  button.addEventListener("click", () => {
    const carId = button.dataset.car;
    const car = carId ? cars[carId] : undefined;
    if (!car) {
      throw new Error(`Unknown showroom vehicle: ${carId ?? "(missing data-car)"}`);
    }
    openDialog(car);
  });
});

document.querySelectorAll<HTMLButtonElement>("[data-inquiry]").forEach((button) => {
  button.addEventListener("click", () => openDialog(null));
});

closeButton.addEventListener("click", closeDialog);
backdrop.addEventListener("click", (event: MouseEvent) => {
  if (event.target === backdrop) {
    closeDialog();
  }
});

document.addEventListener("keydown", (event: KeyboardEvent) => {
  if (!backdrop.classList.contains("open")) {
    return;
  }
  if (event.key === "Escape") {
    closeDialog();
    return;
  }
  if (event.key === "Tab") {
    const focusable = dialog.querySelectorAll<HTMLElement>(
      'button:not([hidden]), input, textarea, a[href], [tabindex]:not([tabindex="-1"])',
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  }
});

dialogInquiry.addEventListener("click", () => {
  inquiryForm.classList.add("visible");
  requireElement<HTMLInputElement>("input", inquiryForm).focus();
});

function getFormField(name: string): HTMLInputElement | HTMLTextAreaElement {
  const field = inquiryForm.elements.namedItem(name);
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
    throw new Error(`Required inquiry field not found: ${name}`);
  }
  return field;
}

inquiryForm.addEventListener("submit", async (event: SubmitEvent) => {
  event.preventDefault();
  const name = getFormField("name").value.trim();
  const email = getFormField("email").value.trim();
  const message = getFormField("message").value.trim();
  const carName = dialogTitle.textContent ?? "";
  const submit = inquiryForm.querySelector<HTMLButtonElement>("button[type=submit]");
  if (submit) submit.disabled = true;
  const r = await sendEnquiry({ name, email, message: message || `I'd like to know more about ${carName}.`, vehicleLabel: carName || undefined, source: "website" });
  if (submit) submit.disabled = false;
  if (r.ok) inquiryForm.reset();
  successMessage.textContent = r.message;
  successMessage.classList.add("visible");
});

const inventoryCount = requireElement<HTMLSpanElement>(".inventory-count");
const noResults = requireElement<HTMLDivElement>(".no-results");

document.querySelectorAll<HTMLButtonElement>(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const category = chip.dataset.filter;
    if (!category) {
      throw new Error("Showroom filter is missing its category.");
    }
    let visible = 0;
    document.querySelectorAll<HTMLButtonElement>(".filter-chip").forEach((item) => {
      item.setAttribute("aria-pressed", String(item === chip));
    });
    document.querySelectorAll<HTMLElement>(".vehicle-card").forEach((card) => {
      const categories = card.dataset.category;
      if (!categories) {
        throw new Error("Showroom vehicle card is missing its categories.");
      }
      const matches = category === "all" || categories.split(" ").includes(category);
      card.hidden = !matches;
      if (matches) {
        visible += 1;
      }
    });
    inventoryCount.textContent = `Showing ${visible} considered ${visible === 1 ? "choice" : "choices"}`;
    noResults.classList.toggle("visible", visible === 0);
  });
});

const menuButton = requireElement<HTMLButtonElement>(".menu-toggle");
const navigation = requireElement<HTMLElement>("#main-nav");

menuButton.addEventListener("click", () => {
  const isOpen = navigation.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(isOpen));
  menuButton.setAttribute("aria-label", isOpen ? "Close navigation" : "Open navigation");
});

navigation.querySelectorAll<HTMLAnchorElement>("a").forEach((link) => {
  link.addEventListener("click", () => {
    navigation.classList.remove("open");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.setAttribute("aria-label", "Open navigation");
  });
});
