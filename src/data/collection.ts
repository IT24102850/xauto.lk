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
  { id: "ferrari", name: "Ferrari 458 Spider", trim: "Open-top supercar", category: "Performance", filters: "performance", price: "Price on request", image: "/cars/ferrari.webp", alt: "Red Ferrari convertible, studio render", specs: [["Body style", "Convertible"], ["Fuel", "Petrol"]] },
  { id: "corvette", name: "Chevrolet Corvette Stingray", trim: "C7 · Z51 Coupe", category: "Performance coupe", filters: "performance", price: "LKR 68.0M", image: "/cars/corvette.webp", alt: "Torch red Chevrolet Corvette Stingray C7, studio render", specs: [["Year", "2017"], ["Engine", "6.2L LT1 V8, naturally aspirated"], ["Power", "466 PS · 630 Nm"], ["0–100 km/h", "3.8 s"], ["Top speed", "290 km/h"], ["Transmission", "8-speed automatic"], ["Drive", "Rear-wheel drive"], ["Body style", "Coupe"]] },
  { id: "model-3", name: "Tesla Model 3", trim: "Long Range · Dual Motor", category: "Electric sedan", filters: "sedan electric", price: "LKR 27.9M", image: "/cars/model-3.webp", alt: "White Tesla Model 3, studio render", specs: [["Year", "2018"], ["Powertrain", "Dual motor, all-wheel drive"], ["Power", "351 PS"], ["0–100 km/h", "4.6 s"], ["Top speed", "233 km/h"], ["Range", "560 km (WLTP)"], ["Battery", "75 kWh"], ["Body style", "Sedan"]] },
  { id: "bmw-m5-cs", name: "BMW M5 CS", trim: "F90 · Limited-run super sedan", category: "Performance sedan", filters: "sedan performance", price: "Price on request", image: "/cars/bmw-m5-cs.webp", alt: "Dark green BMW M5 CS with bronze wheels, studio render", specs: [["Year", "2021"], ["Engine", "4.4L V8 twin-turbo"], ["Power", "635 PS · 750 Nm"], ["0–100 km/h", "2.9 s"], ["Top speed", "305 km/h"], ["Transmission", "8-speed M Steptronic"], ["Drive", "M xDrive AWD"], ["Body style", "Sedan"]] },
];
