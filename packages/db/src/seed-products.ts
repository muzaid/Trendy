/** Demo catalog shared by the media generator (packshot placeholders) and the seed. */
export interface SeedProduct {
  key: string;
  business: string;
  title: string;
  description: string;
  currency: string;
  variants: { title: string; sku: string; price: number; compareAt?: number; inventory?: number | null; attributes?: Record<string, string> }[];
  /** Image placeholder styling. */
  mark: string;
  colors: [string, string];
  shipsTo?: string[] | null;
  deliveryEstimate: string;
  returnsPolicy: string;
  /** Seed clip files this product is tagged in. */
  taggedIn: string[];
}

export const SEED_PRODUCTS: SeedProduct[] = [
  {
    key: "zaatar-blend", business: "saffron-and-salt", title: "Za'atar Spice Blend", currency: "AED", mark: "ZA", colors: ["0x8a9a5b", "0x2f3b1d"],
    description: "Our house za'atar: wild thyme, toasted sesame and sumac, blended in small batches every week. The same blend we bake into our morning flatbread.",
    variants: [
      { title: "200 g jar", sku: "SS-ZAA-200", price: 35, inventory: 140, attributes: { Size: "200 g" } },
      { title: "500 g refill pouch", sku: "SS-ZAA-500", price: 75, compareAt: 89, inventory: 60, attributes: { Size: "500 g" } },
    ],
    shipsTo: ["AE"], deliveryEstimate: "Same-day delivery in Dubai", returnsPolicy: "Unopened jars can be returned within 14 days.",
    taggedIn: ["saffron-flatbread", "saffron-spice-market"],
  },
  {
    key: "hummus-kit", business: "saffron-and-salt", title: "Signature Hummus Kit", currency: "AED", mark: "HK", colors: ["0xe9c46a", "0x7a4b1e"],
    description: "Everything to make our silky hummus at home: chickpeas, tahini, spice pouch and a step-by-step recipe card from Chef Layla.",
    variants: [{ title: "Kit for 4", sku: "SS-HUM-KIT", price: 59, inventory: 45 }],
    shipsTo: ["AE"], deliveryEstimate: "1–2 days in the UAE", returnsPolicy: "Fresh items can't be returned; contact us about any issue within 48 hours.",
    taggedIn: ["saffron-flatbread"],
  },
  {
    key: "brunch-voucher", business: "saffron-and-salt", title: "Weekend Brunch for Two", currency: "AED", mark: "B2", colors: ["0xf4a261", "0x8c2f39"],
    description: "A weekend brunch voucher for two at Saffron & Salt, Dubai Marina. Valid Friday to Sunday for 6 months.",
    variants: [{ title: "Voucher", sku: "SS-BRUNCH-2", price: 220, compareAt: 260, inventory: null }],
    shipsTo: ["AE"], deliveryEstimate: "Emailed instantly", returnsPolicy: "Refundable within 14 days if unused.",
    taggedIn: ["saffron-behind-the-pass"],
  },
  {
    key: "trail-shell", business: "northwind-outdoor", title: "Trail Shell 3L Jacket", currency: "USD", mark: "3L", colors: ["0x2a9d8f", "0x0b2533"],
    description: "Three-layer waterproof shell with fully taped seams, pit zips and a helmet-compatible hood. Tested through 40 days of Cascade rain.",
    variants: [
      { title: "Small", sku: "NW-TS3-S", price: 249, compareAt: 289, inventory: 12, attributes: { Size: "S", Colour: "Fjord" } },
      { title: "Medium", sku: "NW-TS3-M", price: 249, compareAt: 289, inventory: 30, attributes: { Size: "M", Colour: "Fjord" } },
      { title: "Large", sku: "NW-TS3-L", price: 249, compareAt: 289, inventory: 0, attributes: { Size: "L", Colour: "Fjord" } },
      { title: "X-Large", sku: "NW-TS3-XL", price: 249, compareAt: 289, inventory: 8, attributes: { Size: "XL", Colour: "Fjord" } },
    ],
    shipsTo: ["US", "GB", "DE"], deliveryEstimate: "3–5 business days", returnsPolicy: "Free returns within 60 days, unworn with tags.",
    taggedIn: ["northwind-trail-shell"],
  },
  {
    key: "camp-kit", business: "northwind-outdoor", title: "Ultralight One-Night Camp Kit", currency: "USD", mark: "UL", colors: ["0x52b788", "0x081c15"],
    description: "Stove, titanium pot, spork, headlamp and dry bags — the exact kit from our 60-second packing video, in one bundle.",
    variants: [{ title: "Bundle", sku: "NW-CAMP-1N", price: 189, inventory: 25 }],
    shipsTo: ["US"], deliveryEstimate: "3–5 business days", returnsPolicy: "Returns within 30 days.",
    taggedIn: ["northwind-camp-kit"],
  },
  {
    key: "trail-socks", business: "northwind-outdoor", title: "Merino Trail Socks", currency: "USD", mark: "MS", colors: ["0x8d99ae", "0x2b2d42"],
    description: "Cushioned merino blend for long days on the trail.",
    variants: [
      { title: "M (US 7–9)", sku: "NW-SOCK-M", price: 24, inventory: 80, attributes: { Size: "M" } },
      { title: "L (US 10–12)", sku: "NW-SOCK-L", price: 24, inventory: 64, attributes: { Size: "L" } },
    ],
    shipsTo: null, deliveryEstimate: "3–7 business days", returnsPolicy: "Returns within 30 days, unworn.",
    taggedIn: ["northwind-camp-kit"],
  },
  {
    key: "niacinamide", business: "lumen-skin-lab", title: "Niacinamide 10% Serum", currency: "GBP", mark: "N10", colors: ["0xf8c8dc", "0x6d597a"],
    description: "10% niacinamide with 1% zinc PCA in a lightweight gel. Formulated in London; fragrance-free. Patch test before first use.",
    variants: [{ title: "30 ml", sku: "LSL-NIA-30", price: 24, inventory: 200, attributes: { Size: "30 ml" } }],
    shipsTo: ["GB", "DE"], deliveryEstimate: "1–3 days in the UK", returnsPolicy: "Unopened items within 30 days.",
    taggedIn: ["lumen-niacinamide", "lumen-morning-routine"],
  },
  {
    key: "spf50", business: "lumen-skin-lab", title: "Daily Fluid SPF 50", currency: "GBP", mark: "SPF", colors: ["0xffd6a5", "0xb5838d"],
    description: "Broad-spectrum SPF 50 that wears invisibly under make-up.",
    variants: [{ title: "50 ml", sku: "LSL-SPF-50", price: 19.5, compareAt: 23, inventory: 150 }],
    shipsTo: ["GB", "DE"], deliveryEstimate: "1–3 days in the UK", returnsPolicy: "Unopened items within 30 days.",
    taggedIn: ["lumen-morning-routine"],
  },
  {
    key: "kurta", business: "karachi-threads", title: "Handloom Khaddar Kurta", currency: "PKR", mark: "KH", colors: ["0xe9c46a", "0x264653"],
    description: "Hand-woven khaddar from Hala, Sindh, cut into a relaxed modern kurta. Each piece varies slightly — that's the loom.",
    variants: [
      { title: "Small", sku: "KT-KUR-S", price: 8500, inventory: 10, attributes: { Size: "S" } },
      { title: "Medium", sku: "KT-KUR-M", price: 8500, inventory: 14, attributes: { Size: "M" } },
      { title: "Large", sku: "KT-KUR-L", price: 8500, inventory: 9, attributes: { Size: "L" } },
    ],
    shipsTo: ["PK", "AE", "GB"], deliveryEstimate: "4–8 days", returnsPolicy: "Exchanges within 7 days.",
    taggedIn: ["karachi-handloom"],
  },
  {
    key: "ajrak", business: "karachi-threads", title: "Block-Printed Ajrak Shawl", currency: "PKR", mark: "AJ", colors: ["0x9d0208", "0x03045e"],
    description: "Traditional ajrak, block-printed with natural dyes.",
    variants: [{ title: "One size", sku: "KT-AJR-1", price: 6200, compareAt: 7500, inventory: 22 }],
    shipsTo: ["PK", "AE", "GB"], deliveryEstimate: "4–8 days", returnsPolicy: "Exchanges within 7 days.",
    taggedIn: ["karachi-handloom"],
  },
  {
    key: "harbour-game", business: "pixel-forge", title: "Harbour Village (PC & Mac)", currency: "EUR", mark: "HV", colors: ["0x4361ee", "0x10002b"],
    description: "Build a cosy harbour town, one cobblestone at a time. Digital download key.",
    variants: [{ title: "Digital key", sku: "PF-HV-KEY", price: 19.99, compareAt: 24.99, inventory: null }],
    shipsTo: null, deliveryEstimate: "Instant digital delivery", returnsPolicy: "Refunds within 14 days if played under 2 hours.",
    taggedIn: ["pixelforge-speedbuild", "pixelforge-devlog"],
  },
  {
    key: "artbook", business: "pixel-forge", title: "Harbour Village Artbook", currency: "EUR", mark: "AB", colors: ["0x7b2cbf", "0x240046"],
    description: "120 pages of concept art, sketches and notes from the team.",
    variants: [{ title: "Hardcover", sku: "PF-ART-HC", price: 29, inventory: 300 }],
    shipsTo: ["DE", "GB", "US"], deliveryEstimate: "5–10 days", returnsPolicy: "Returns within 14 days.",
    taggedIn: ["pixelforge-devlog"],
  },
];
