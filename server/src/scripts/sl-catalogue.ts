/**
 * What actually sells in Sri Lanka, by category — the reference list the inventory seeder
 * builds listings from. Prices are 2026 Colombo market bands in LKR millions (they run high
 * because of the import restrictions); distance is in thousands of km.
 *
 * One line per model, pipe separated, so the whole market fits on a screen:
 *   make|model|variant|body|fuel|gearbox|cc|yearFrom|yearTo|priceFromM|priceToM|kmFrom|kmTo|art
 * Use "-" for anything that does not apply to that vehicle type (a bicycle has no gearbox).
 */
export interface Row {
  make: string; model: string; variant: string; body: string;
  fuel: string; gearbox: string; cc: number;
  yearFrom: number; yearTo: number; priceFrom: number; priceTo: number;
  kmFrom: number; kmTo: number; art: string;
}

const n = (v: string) => (v === "-" ? 0 : Number(v));
const parse = (lines: string): Row[] =>
  lines.trim().split("\n").map((l) => {
    const [make, model, variant, body, fuel, gearbox, cc, yearFrom, yearTo, priceFrom, priceTo, kmFrom, kmTo, art] = l.split("|").map((v) => v.trim());
    return {
      make, model, variant: variant === "-" ? "" : variant, body, fuel, gearbox, cc: n(cc),
      yearFrom: n(yearFrom), yearTo: n(yearTo), priceFrom: n(priceFrom), priceTo: n(priceTo),
      kmFrom: n(kmFrom), kmTo: n(kmTo), art,
    };
  });

export const CARS = parse(`
Toyota|Aqua|S Grade|Hatchback|Hybrid|Automatic|1500|2013|2018|10.5|14.5|55|165|car-hatchback
Toyota|Vitz|Safety Edition II|Hatchback|Petrol|Automatic|1000|2015|2019|9.5|14|30|120|car-hatchback
Toyota|Axio|WXB Hybrid|Sedan|Hybrid|Automatic|1500|2015|2019|14|19.5|40|130|car-sedan
Toyota|Premio|G Superior|Sedan|Petrol|Automatic|1800|2016|2019|22|29|30|110|car-sedan
Toyota|Allion|A15 G Plus|Sedan|Petrol|Automatic|1500|2014|2018|18|24|45|135|car-sedan
Toyota|Prius|S Touring|Hatchback|Hybrid|Automatic|1800|2013|2018|12|17|60|180|car-hatchback
Toyota|C-HR|NGX10 GT Turbo|SUV|Petrol|Automatic|1200|2018|2021|20|27|20|85|car-suv
Toyota|Land Cruiser Prado|TX-L Sunroof|SUV|Diesel|Automatic|2800|2014|2019|55|86|40|150|car-suv
Toyota|Land Cruiser|V8 Sahara|SUV|Diesel|Automatic|4500|2012|2016|92|132|60|180|car-suv
Toyota|Hilux|Revo Rocco|Pickup|Diesel|Automatic|2800|2016|2021|28|43|30|120|car-pickup
Toyota|Corolla|121 SE Saloon|Sedan|Petrol|Automatic|1500|2003|2008|5.5|8.5|120|260|car-sedan
Toyota|Passo|X G Package|Hatchback|Petrol|Automatic|1000|2015|2019|7.5|10.5|35|120|car-hatchback
Honda|Fit|GP5 S Package|Hatchback|Hybrid|Automatic|1500|2014|2019|11|15.5|45|150|car-hatchback
Honda|Vezel|Z Sensing|SUV|Hybrid|Automatic|1500|2015|2019|17|24|35|130|car-suv
Honda|Grace|EX Black Style|Sedan|Hybrid|Automatic|1500|2015|2018|13|17.5|45|140|car-sedan
Honda|Civic|FD3 Hybrid|Sedan|Hybrid|Automatic|1300|2008|2012|5.5|8.5|130|240|car-sedan
Honda|Insight|G Exclusive|Hatchback|Hybrid|Automatic|1300|2010|2013|6|8.5|110|230|car-hatchback
Honda|Freed|Hybrid G Jyuden|MPV|Hybrid|Automatic|1500|2015|2019|13|18|40|135|car-suv
Suzuki|Wagon R|Stingray Hybrid X|Hatchback|Hybrid|Automatic|660|2015|2019|7|10.5|25|110|car-hatchback
Suzuki|Alto|K10 Sport|Hatchback|Petrol|Manual|800|2013|2018|3.8|6.2|40|150|car-hatchback
Suzuki|Swift|RS Safety Package|Hatchback|Petrol|Automatic|1200|2015|2019|9|13|30|115|car-hatchback
Suzuki|Spacia|Custom Hybrid XS|Hatchback|Hybrid|Automatic|660|2016|2020|7.5|10.5|25|95|car-hatchback
Suzuki|Every|Join Turbo|Hatchback|Petrol|Automatic|660|2015|2019|5.5|8.5|40|140|car-hatchback
Nissan|Leaf|X 40kWh|Hatchback|Electric|Automatic|0|2013|2019|8.5|16.5|25|110|car-hatchback
Nissan|March|K13 Bolero|Hatchback|Petrol|Automatic|1200|2012|2017|5.5|8|60|175|car-hatchback
Nissan|X-Trail|Hybrid 4WD|SUV|Hybrid|Automatic|2000|2016|2019|22|31|40|130|car-suv
Micro|Panda|Cross|Hatchback|Petrol|Manual|1300|2012|2018|3.5|6|50|170|car-hatchback
Micro|Emgrand|7 Comfort|Sedan|Petrol|Automatic|1500|2014|2019|5|8|40|150|car-sedan
Perodua|Axia|Advance|Hatchback|Petrol|Automatic|1000|2015|2020|4.5|7.5|30|120|car-hatchback
Perodua|Viva|Elite EZ|Hatchback|Petrol|Automatic|850|2012|2016|3.2|5.2|60|170|car-hatchback
Mitsubishi|Montero Sport|GLS Premium|SUV|Diesel|Automatic|2400|2015|2019|45|64|35|130|car-suv
Mitsubishi|Outlander|PHEV G Safety|SUV|Plug-in Hybrid|Automatic|2000|2016|2019|22|31|30|115|car-suv
KIA|Picanto|EX Plus|Hatchback|Petrol|Automatic|1000|2016|2020|6.5|9.5|25|95|car-hatchback
KIA|Sportage|GT Line AWD|SUV|Petrol|Automatic|1600|2017|2021|22|31|20|90|car-suv
Hyundai|Elantra|GLS Sport|Sedan|Petrol|Automatic|1600|2016|2020|13|18.5|25|100|car-sedan
Hyundai|Tucson|GLS Panorama|SUV|Petrol|Automatic|1600|2017|2021|22|31|20|90|car-suv
Mazda|Demio|XD Touring|Hatchback|Diesel|Automatic|1500|2015|2019|9|13.5|40|135|car-hatchback
Mazda|Axela|Sport 22XD|Hatchback|Diesel|Automatic|2200|2015|2019|13|18|35|125|car-hatchback
Daihatsu|Mira|ES Smart Assist|Hatchback|Petrol|Automatic|660|2015|2019|5|7.5|30|110|car-hatchback
BMW|318i|Luxury Line|Sedan|Petrol|Automatic|1500|2017|2020|22|33|20|85|car-sedan
Mercedes-Benz|C200|AMG Line|Sedan|Petrol|Automatic|2000|2016|2020|30|46|20|90|car-sedan
Land Rover|Range Rover Evoque|SE Dynamic|SUV|Diesel|Automatic|2000|2014|2018|35|53|35|120|car-suv
Isuzu|D-Max|LS Double Cab|Pickup|Diesel|Automatic|2500|2015|2020|22|34|35|125|car-pickup
Ford|Ranger|Wildtrak 4x4|Pickup|Diesel|Automatic|3200|2016|2021|26|40|30|115|car-pickup
`);

export const VANS = parse(`
Toyota|HiAce|KDH 201 Super GL|Passenger van|Diesel|Automatic|3000|2012|2018|26|41|60|200|van
Toyota|HiAce|KDH 206 Cargo|Cargo van|Diesel|Manual|3000|2010|2016|22|33|80|240|van
Toyota|Noah|Si WxB Hybrid|Mini van|Hybrid|Automatic|2000|2015|2019|22|33|35|125|van
Toyota|Voxy|ZS Kirameki|Mini van|Petrol|Automatic|2000|2016|2020|24|35|25|105|van
Toyota|Townace|CR27 Lotto|Mini van|Diesel|Manual|2000|2005|2012|5.5|9|130|280|van
Nissan|Caravan|NV350 Premium GX|Passenger van|Diesel|Automatic|2500|2014|2019|24|35|50|175|van
Nissan|Vanette|C22 Cargo|Cargo van|Diesel|Manual|1800|2006|2013|4.5|8|140|300|van
Suzuki|Every|Wagon PZ Turbo|Mini van|Petrol|Automatic|660|2015|2020|5.5|8.5|35|130|van
Mitsubishi|Delica|D5 G Power|Mini van|Diesel|Automatic|2200|2014|2019|14|21|45|145|van
Toyota|Liteace|Noah Field Tourer|Mini van|Diesel|Manual|2200|2002|2008|4.5|7.5|150|320|van
`);

export const MOTORBIKES = parse(`
Honda|Dio|DX|Scooter|Petrol|Automatic|110|2018|2024|0.42|0.74|5|45|motorbike
Honda|CB Shine|SP Disc|Commuter|Petrol|Manual|125|2018|2024|0.45|0.8|6|52|motorbike
Honda|Hornet|160R ABS|Sports|Petrol|Manual|160|2019|2024|0.75|1.15|4|38|motorbike
Honda|Navi|Adventure|Scooter|Petrol|Automatic|110|2019|2023|0.35|0.56|6|42|motorbike
Bajaj|Pulsar|150 Neon|Sports|Petrol|Manual|150|2018|2024|0.55|0.9|6|55|motorbike
Bajaj|Pulsar|NS200 ABS|Sports|Petrol|Manual|200|2019|2024|0.85|1.3|4|40|motorbike
Bajaj|CT 100|ES Alloy|Commuter|Petrol|Manual|100|2017|2023|0.3|0.52|10|70|motorbike
Bajaj|Discover|125 Disc|Commuter|Petrol|Manual|125|2015|2020|0.32|0.55|15|85|motorbike
Bajaj|Avenger|Street 160|Cruiser|Petrol|Manual|160|2019|2023|0.78|1.2|5|42|motorbike
TVS|Ntorq|125 Race XP|Scooter|Petrol|Automatic|125|2019|2024|0.55|0.88|4|40|motorbike
TVS|Apache|RTR 160 4V|Sports|Petrol|Manual|160|2019|2024|0.72|1.1|5|45|motorbike
Yamaha|FZ-S|V3 FI ABS|Sports|Petrol|Manual|150|2019|2024|0.78|1.18|4|40|motorbike
Yamaha|Ray ZR|125 Street Rally|Scooter|Petrol|Automatic|125|2019|2024|0.5|0.8|5|42|motorbike
Hero|Pleasure|Plus Platinum|Scooter|Petrol|Automatic|110|2018|2023|0.3|0.52|8|55|motorbike
Hero|Splendor|Plus i3s|Commuter|Petrol|Manual|100|2017|2023|0.32|0.55|10|70|motorbike
Suzuki|Access|125 Special|Scooter|Petrol|Automatic|125|2018|2023|0.48|0.78|6|48|motorbike
Royal Enfield|Classic|350 Reborn|Cruiser|Petrol|Manual|350|2019|2024|1.3|2.2|3|32|motorbike
KTM|Duke|200 ABS|Sports|Petrol|Manual|200|2018|2023|1.2|1.95|4|38|motorbike
Demak|DTM|125 Sport|Commuter|Petrol|Manual|125|2016|2021|0.22|0.44|18|90|motorbike
Honda|CRF|250L Rally|Off-road|Petrol|Manual|250|2017|2022|1.4|2.3|6|45|motorbike
`);

export const THREE_WHEELERS = parse(`
Bajaj|RE|4 Stroke Standard|Passenger|Petrol|Manual|205|2015|2023|0.85|1.7|15|120|three-wheeler
Bajaj|RE|2 Stroke|Passenger|Petrol|Manual|145|2005|2012|0.42|0.82|90|260|three-wheeler
Bajaj|RE|Compact LPG|Passenger|Petrol|Manual|205|2017|2022|0.95|1.6|20|110|three-wheeler
Bajaj|Maxima|Cargo C|Goods carrier|Diesel|Manual|470|2017|2022|1.1|1.8|20|115|three-wheeler
Piaggio|Ape|Xtra LDX|Passenger|Petrol|Manual|200|2016|2022|0.9|1.55|18|110|three-wheeler
TVS|King|Deluxe EFI|Passenger|Petrol|Manual|200|2017|2022|0.95|1.6|15|100|three-wheeler
`);

export const BUSES = parse(`
Ashok Leyland|Viking|54 Seater|Standard bus|Diesel|Manual|5700|2012|2019|7.5|15|150|420|bus
Ashok Leyland|Lynx|Semi Luxury|Coach|Diesel|Manual|5600|2016|2021|11|18|90|300|bus
Tata|LP 909|35 Seater|Standard bus|Diesel|Manual|5700|2012|2018|6.5|12.5|160|400|bus
Tata|LP 1512|52 Seater|Standard bus|Diesel|Manual|5700|2014|2020|8.5|15|140|360|bus
Toyota|Coaster|26 Seater Deluxe|Coach|Diesel|Manual|4200|2008|2016|12|21|180|420|bus
Mitsubishi|Rosa|BE64 Tourist|Mini bus|Diesel|Manual|4900|2010|2017|9|17|150|380|bus
Isuzu|Journey|LT Tourist|Mini bus|Diesel|Manual|4300|2006|2014|6|11.5|200|450|bus
`);

export const LORRIES = parse(`
Isuzu|Elf|NKR 250 Open|Open body|Diesel|Manual|3000|2008|2016|5.5|12|150|400|lorry
Isuzu|Elf|NPR 400 Box|Box / covered|Diesel|Manual|4300|2010|2017|7|13.5|140|380|lorry
Isuzu|Forward|Tipper 10 Cube|Tipper|Diesel|Manual|7800|2008|2015|9.5|17|180|430|lorry
Mitsubishi|Canter|FE 71 Box|Box / covered|Diesel|Manual|3000|2010|2018|6|13|130|360|lorry
Mitsubishi|Canter|Freezer 14.5|Freezer|Diesel|Manual|3000|2012|2019|8|15|120|330|lorry
Tata|LPT 709|Crew Cab|Crew cab|Diesel|Manual|3800|2014|2020|4.5|9|100|300|lorry
Tata|Ace|Dimo Batta EX2|Open body|Diesel|Manual|700|2015|2022|1.6|3|40|180|lorry
Mahindra|Bolero|Maxi Truck Plus|Open body|Diesel|Manual|2500|2016|2022|2.2|3.8|50|190|lorry
Ashok Leyland|Dost|LS Plus|Open body|Diesel|Manual|1500|2016|2022|2.4|4|45|185|lorry
JAC|X200|Freezer Body|Freezer|Diesel|Manual|2800|2016|2021|5|9.5|60|210|lorry
`);

export const HEAVY_DUTY = parse(`
JCB|3DX|Super Backhoe|Backhoe loader|Diesel|-|-|2012|2021|11|23|-|-|heavy-duty
Komatsu|PC200|8 Hydraulic|Excavator|Diesel|-|-|2010|2019|14|29|-|-|heavy-duty
Hitachi|ZX70|Midi Excavator|Excavator|Diesel|-|-|2012|2019|9|18.5|-|-|heavy-duty
Kobelco|SK75|SR Acera|Excavator|Diesel|-|-|2011|2018|10|19|-|-|heavy-duty
Caterpillar|950GC|Wheel Loader|Wheel loader|Diesel|-|-|2014|2020|28|47|-|-|heavy-duty
Toyota|7FG25|2.5T Forklift|Forklift|Diesel|-|-|2010|2019|3.2|6.8|-|-|heavy-duty
Sakai|SV512|Vibratory Roller|Roller|Diesel|-|-|2010|2017|6|12.5|-|-|heavy-duty
Tadano|TR250M|25T Rough Terrain|Crane|Diesel|-|-|2006|2014|28|52|-|-|heavy-duty
`);

export const TRACTORS = parse(`
Massey Ferguson|385|4WD Power Steering|Four-wheel|Diesel|Manual|3900|2015|2022|4.2|7|-|-|tractor
Massey Ferguson|240|2WD Standard|Four-wheel|Diesel|Manual|2500|2010|2018|2.4|4.4|-|-|tractor
Mahindra|575|DI XP Plus|Four-wheel|Diesel|Manual|2700|2016|2022|3.2|5.4|-|-|tractor
Kubota|L4508|4WD Compact|Four-wheel|Diesel|Manual|2200|2017|2023|3.8|6.4|-|-|tractor
John Deere|5050D|50HP 2WD|Four-wheel|Diesel|Manual|2900|2016|2022|4.5|7.2|-|-|tractor
Sifang|12HP|Land Master|Two-wheel (hand)|Diesel|Manual|600|2015|2022|0.38|0.78|-|-|tractor
Kubota|DC-70|Combine Harvester|Other|Diesel|Manual|2200|2015|2021|6.5|12|-|-|tractor
`);

export const BOATS = parse(`
Yamaha|Fishing Boat|23ft FRP with 40HP|Fishing boat|Petrol|-|-|2014|2022|1.2|3.4|-|-|boat
Suzuki|Multiday Boat|38ft Steel Hull|Fishing boat|Diesel|-|-|2010|2019|6|15|-|-|boat
Yamaha|Speed Boat|18ft with 60HP|Speed boat|Petrol|-|-|2015|2022|2.8|5.8|-|-|boat
Sea-Doo|GTI|130 Jet Ski|Jet ski|Petrol|-|-|2016|2022|2.2|4.6|-|-|boat
Bayliner|Element|M17 Day Cruiser|Speed boat|Petrol|-|-|2015|2021|5.5|11|-|-|boat
`);

export const BICYCLES = parse(`
Lumala|Ranger|26 MTB|Mountain|-|-|-|2018|2024|0.028|0.052|-|-|bicycle
Tomahawk|Trail|27.5 Alloy|Mountain|-|-|-|2019|2024|0.045|0.085|-|-|bicycle
BSA|Roadster|Classic 28|City / hybrid|-|-|-|2016|2023|0.03|0.058|-|-|bicycle
Giant|ATX|27.5 Disc|Mountain|-|-|-|2019|2024|0.13|0.29|-|-|bicycle
Trek|Marlin|6 Gen 3|Mountain|-|-|-|2020|2024|0.17|0.34|-|-|bicycle
Hero|Ranger|20 Kids|Kids|-|-|-|2018|2024|0.018|0.034|-|-|bicycle
Trinx|Climber|1.0 Road|Road|-|-|-|2019|2024|0.09|0.22|-|-|bicycle
Lumala|E-Ride|36V Electric|Electric|-|-|-|2021|2024|0.09|0.19|-|-|bicycle
`);

/** Every category, tagged with the taxonomy type id the seeder stores. */
export const CATALOGUE: { type: string; rows: Row[] }[] = [
  { type: "car", rows: CARS },
  { type: "van", rows: VANS },
  { type: "motorbike", rows: MOTORBIKES },
  { type: "three-wheeler", rows: THREE_WHEELERS },
  { type: "bus", rows: BUSES },
  { type: "lorry", rows: LORRIES },
  { type: "heavy-duty", rows: HEAVY_DUTY },
  { type: "tractor", rows: TRACTORS },
  { type: "boat", rows: BOATS },
  { type: "bicycle", rows: BICYCLES },
];