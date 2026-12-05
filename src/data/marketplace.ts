export type AccountRole = "admin" | "vendor" | "customer";
export type ListingStatus = "pending" | "active" | "rejected" | "sold" | "suspended";

export interface DemoUser {
  id: string;
  name: string;
  email: string;
  role: AccountRole;
  status: "active" | "pending" | "suspended";
  vendorName?: string;
  joinedAt: string;
}

export interface Listing {
  id: string;
  title: string;
  make: string;
  model: string;
  year: number;
  price: number;
  mileage: number;
  fuel: string;
  body: string;
  image: string;
  description: string;
  vendorId: string;
  status: ListingStatus;
  createdAt: string;
}

export interface DemoOrder {
  id: string;
  listingId: string;
  customerName: string;
  customerEmail: string;
  vendorId: string;
  status: "new" | "contacted" | "completed";
  createdAt: string;
}

export interface DemoInquiry {
  id: string;
  listingId: string;
  customerName: string;
  customerEmail: string;
  vendorId: string;
  message: string;
  createdAt: string;
}

export interface DemoState {
  users: DemoUser[];
  listings: Listing[];
  orders: DemoOrder[];
  inquiries: DemoInquiry[];
  favorites: string[];
}

const date = "2026-01-15T10:00:00.000Z";

export const seedState: DemoState = {
  users: [
    { id: "admin-demo", name: "Site Owner", email: "admin@xauto.lk", role: "admin", status: "active", joinedAt: date },
    { id: "vendor-demo", name: "Nimal Perera", email: "vendor@xauto.lk", role: "vendor", status: "active", vendorName: "Colombo Prestige Motors", joinedAt: date },
    { id: "vendor-second", name: "Amara Fernando", email: "amara@xauto.lk", role: "vendor", status: "pending", vendorName: "Island Auto Gallery", joinedAt: date },
    { id: "customer-demo", name: "Demo Customer", email: "customer@xauto.lk", role: "customer", status: "active", joinedAt: date },
  ],
  listings: [
    { id: "car-taycan", title: "Porsche Taycan Turbo S", make: "Porsche", model: "Taycan Turbo S", year: 2025, price: 108000000, mileage: 1200, fuel: "Electric", body: "Sedan", image: "/cars/taycan.webp", description: "A powerful electric grand tourer with a refined, modern cabin.", vendorId: "vendor-demo", status: "active", createdAt: date },
    { id: "car-range-rover", title: "Range Rover Sport", make: "Land Rover", model: "Range Rover Sport", year: 2024, price: 92500000, mileage: 4300, fuel: "Hybrid", body: "SUV", image: "/cars/range-rover.webp", description: "A luxury SUV with confident road presence and an exceptionally comfortable interior.", vendorId: "vendor-demo", status: "active", createdAt: date },
    { id: "car-bmw", title: "BMW M5 Competition", make: "BMW", model: "M5 Competition", year: 2024, price: 79500000, mileage: 6800, fuel: "Petrol", body: "Sedan", image: "/cars/bmw-m5-cs.webp", description: "A performance sedan combining everyday comfort with track-inspired pace.", vendorId: "vendor-demo", status: "active", createdAt: date },
    { id: "car-ferrari", title: "Ferrari 458 Spider", make: "Ferrari", model: "458 Spider", year: 2015, price: 68500000, mileage: 18500, fuel: "Petrol", body: "Coupe", image: "/cars/ferrari.webp", description: "An open-top Italian sports car, offered subject to inspection.", vendorId: "vendor-second", status: "pending", createdAt: date },
    { id: "car-corvette", title: "Chevrolet Corvette Stingray", make: "Chevrolet", model: "Corvette Stingray", year: 2022, price: 68000000, mileage: 9500, fuel: "Petrol", body: "Coupe", image: "/cars/ferrari.webp", description: "A striking two-seat sports coupe with a naturally aspirated V8.", vendorId: "vendor-second", status: "pending", createdAt: date },
    { id: "car-model3", title: "Tesla Model 3 Long Range", make: "Tesla", model: "Model 3 Long Range", year: 2023, price: 27900000, mileage: 8800, fuel: "Electric", body: "Sedan", image: "/cars/taycan.webp", description: "An efficient electric sedan with dual-motor all-wheel drive.", vendorId: "vendor-demo", status: "active", createdAt: date },
  ],
  orders: [
    { id: "ORD-1001", listingId: "car-range-rover", customerName: "Kasun Silva", customerEmail: "kasun@example.com", vendorId: "vendor-demo", status: "new", createdAt: date },
    { id: "ORD-1002", listingId: "car-bmw", customerName: "Dilani Jay", customerEmail: "dilani@example.com", vendorId: "vendor-demo", status: "contacted", createdAt: date },
  ],
  inquiries: [
    { id: "INQ-201", listingId: "car-taycan", customerName: "Ruwan de Silva", customerEmail: "ruwan@example.com", vendorId: "vendor-demo", message: "Could I arrange a viewing this weekend?", createdAt: date },
    { id: "INQ-202", listingId: "car-ferrari", customerName: "Maya Peris", customerEmail: "maya@example.com", vendorId: "vendor-second", message: "Please share the service history.", createdAt: date },
  ],
  favorites: [],
};
