// Landing page inventory. Names, specs and prices are illustrative: replace with verified stock.
export interface Car {
  id: string; name: string; trim: string; category: string; filters: string;
  price: string; image: string; alt: string; photo?: boolean; specs: [string, string][];
}
const spec = (year: string, power: string, fuel: string, body: string): [string, string][] =>
  [["Year", year], ["Power", power], ["Fuel", fuel], ["Body style", body], ["Transmission", "Automatic"]];

export const collection: Car[] = [
  { id: "taycan", name: "Porsche Taycan Turbo S", trim: "Electric sport sedan", category: "Electric performance", filters: "electric performance sedan", price: "LKR 108.0M", image: "/cars/taycan.webp", alt: "Black Porsche Taycan, studio render", specs: spec("2025", "952 hp", "Electric", "Sedan") },
  { id: "range-rover", name: "Range Rover Sport", trim: "Executive SUV", category: "Luxury SUV", filters: "suv", price: "LKR 92.5M", image: "/cars/range-rover.webp", alt: "Grey Range Rover Sport, studio render", specs: spec("2024", "440 hp", "Hybrid", "SUV") },
  { id: "bmw-m5", name: "BMW M5", trim: "Performance sedan", category: "Performance sedan", filters: "sedan performance", price: "Price on request", image: "/cars/bmw-m5.webp", alt: "Blue BMW M5, studio render", specs: [["Body style", "Sedan"], ["Transmission", "Automatic"]] },
  { id: "ferrari", name: "Ferrari 458 Spider", trim: "Open-top supercar", category: "Performance", filters: "performance", price: "Price on request", image: "/cars/ferrari.webp", alt: "Red Ferrari convertible, studio render", specs: [["Body style", "Convertible"], ["Fuel", "Petrol"]] },
  { id: "corvette", name: "Chevrolet Corvette", trim: "Stingray · 3LT Coupe", category: "Performance coupe", filters: "performance", price: "LKR 68.0M", image: "https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&w=900&q=80", alt: "Chevrolet Corvette", photo: true, specs: spec("2022", "495 PS", "Petrol", "Coupe") },
  { id: "model-3", name: "Tesla Model 3", trim: "Long Range · Dual Motor", category: "Electric sedan", filters: "sedan electric", price: "LKR 27.9M", image: "https://images.unsplash.com/photo-1560958089-b8a1929cea89?auto=format&fit=crop&w=900&q=80", alt: "White Tesla Model 3", photo: true, specs: spec("2023", "498 PS", "Electric", "Sedan") },
];
