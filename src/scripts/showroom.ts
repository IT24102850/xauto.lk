interface Car {
  name: string;
  trim: string;
  category: string;
  price: string;
  image: string;
  alt: string;
  specs: [string, string][];
}

const cars: Record<string, Car> = {
  taycan: {
    name: "Porsche Taycan",
    trim: "4S · Sport Chrono Package",
    category: "Electric performance",
    price: "LKR 54.9M",
    image: "https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=1200&q=86",
    alt: "Silver Porsche sports car on a mountain road",
    specs: [["Year", "2023"], ["Power", "571 PS"], ["0–100 km/h", "4.0 sec"], ["Transmission", "Automatic"], ["Fuel", "Electric"], ["Body style", "Sport sedan"]],
  },
  "range-rover": {
    name: "Range Rover Sport",
    trim: "Dynamic SE · P400",
    category: "Luxury SUV",
    price: "LKR 72.5M",
    image: "https://images.unsplash.com/photo-1519641471654-76ce0107ad1b?auto=format&fit=crop&w=1200&q=86",
    alt: "Premium dark SUV in a scenic mountain setting",
    specs: [["Year", "2022"], ["Power", "400 PS"], ["0–100 km/h", "5.7 sec"], ["Transmission", "Automatic"], ["Fuel", "Petrol / hybrid"], ["Body style", "SUV"]],
  },
  "bmw-5": {
    name: "BMW 5 Series",
    trim: "530i · M Sport",
    category: "Executive sedan",
    price: "LKR 38.5M",
    image: "https://images.unsplash.com/photo-1555215695-3004980ad54e?auto=format&fit=crop&w=1200&q=86",
    alt: "Refined BMW luxury sedan",
    specs: [["Year", "2023"], ["Power", "252 PS"], ["0–100 km/h", "6.2 sec"], ["Transmission", "Automatic"], ["Fuel", "Petrol"], ["Body style", "Sedan"]],
  },
  corvette: {
    name: "Chevrolet Corvette",
    trim: "Stingray · 3LT Coupe",
    category: "Performance coupe",
    price: "LKR 68.0M",
    image: "https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&w=1200&q=86",
    alt: "Red Chevrolet Corvette performance coupe",
    specs: [["Year", "2022"], ["Power", "495 PS"], ["0–100 km/h", "3.5 sec"], ["Transmission", "Automatic"], ["Fuel", "Petrol"], ["Body style", "Coupe"]],
  },
  gle: {
    name: "Mercedes-Benz GLE",
    trim: "450 4MATIC · AMG Line",
    category: "Luxury SUV",
    price: "LKR 58.5M",
    image: "https://images.unsplash.com/photo-1606664515524-ed2f786a0bd6?auto=format&fit=crop&w=1200&q=86",
    alt: "Black Mercedes-Benz SUV",
    specs: [["Year", "2023"], ["Power", "367 PS"], ["0–100 km/h", "5.6 sec"], ["Transmission", "Automatic"], ["Fuel", "Petrol / hybrid"], ["Body style", "SUV"]],
  },
  "model-3": {
    name: "Tesla Model 3",
    trim: "Long Range · Dual Motor",
    category: "Electric sedan",
    price: "LKR 27.9M",
    image: "https://images.unsplash.com/photo-1560958089-b8a1929cea89?auto=format&fit=crop&w=1200&q=86",
    alt: "White Tesla electric sedan",
    specs: [["Year", "2023"], ["Power", "498 PS"], ["0–100 km/h", "4.4 sec"], ["Transmission", "Automatic"], ["Fuel", "Electric"], ["Body style", "Sedan"]],
  },
};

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
  } else {
    dialogTitle.textContent = "Let’s find your next drive.";
    dialogTrim.textContent = "Talk to our team";
    dialogCategory.textContent = "A conversation, not a commitment";
    dialogPrice.textContent = "";
    dialogDescription.textContent = "Tell our team what you’re looking for. Ask about available cars, arrange a viewing, or discuss your options.";
    dialogSpecs.innerHTML = "";
    dialogImage.src = "https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=1200&q=82";
    dialogImage.alt = "A considered collection of performance cars";
    dialogInquiry.hidden = true;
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

inquiryForm.addEventListener("submit", (event: SubmitEvent) => {
  event.preventDefault();
  const name = getFormField("name").value.trim();
  const email = getFormField("email").value.trim();
  const message = getFormField("message").value.trim();
  const carName = dialogTitle.textContent ?? "";
  const subject = encodeURIComponent(`xauto.lk enquiry — ${carName}`);
  const body = encodeURIComponent(
    `Hello xauto.lk,\n\nMy name is ${name}.\nEmail: ${email}\n\n${message || `I'd like to know more about ${carName}.`}\n\nPlease let me know the next steps.`,
  );
  successMessage.textContent = "Your email app will open with your enquiry. Please send the prepared message to reach our team.";
  successMessage.classList.add("visible");
  window.location.href = `mailto:hello@xauto.lk?subject=${subject}&body=${body}`;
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

const revealItems = document.querySelectorAll<HTMLElement>(".reveal");
if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  revealItems.forEach((item) => revealObserver.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("is-visible"));
}

const hero = requireElement<HTMLElement>(".hero");
const heroImage = requireElement<HTMLElement>(".hero-image-wrap");
const experience = requireElement<HTMLElement>(".experience");
const progressBar = requireElement<HTMLElement>(".rail-progress");
let rafPending = false;

function updateScrollScene(): void {
  const heroRect = hero.getBoundingClientRect();
  const heroProgress = Math.max(0, Math.min(1, -heroRect.top / Math.max(hero.offsetHeight, 1)));
  hero.style.setProperty("--hero-progress", heroProgress.toFixed(3));
  heroImage.style.setProperty("--hero-z", `${(heroProgress * -38).toFixed(1)}px`);
  heroImage.style.setProperty("--hero-y", `${(heroProgress * 38).toFixed(1)}px`);
  heroImage.style.setProperty("--hero-x", `${(heroProgress * -13).toFixed(1)}px`);

  const experienceRect = experience.getBoundingClientRect();
  const experienceProgress = Math.max(
    0,
    Math.min(1, (window.innerHeight - experienceRect.top) / (window.innerHeight + experienceRect.height)),
  );
  experience.style.setProperty("--scene-progress", experienceProgress.toFixed(3));

  const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
  const scrollProgress = maxScroll > 0 ? (window.scrollY / maxScroll) * 100 : 0;
  progressBar.style.setProperty("--progress", `${scrollProgress.toFixed(1)}%`);
  rafPending = false;
}

window.addEventListener("scroll", () => {
  if (!rafPending) {
    rafPending = true;
    window.requestAnimationFrame(updateScrollScene);
  }
}, { passive: true });
window.addEventListener("resize", updateScrollScene, { passive: true });
updateScrollScene();
