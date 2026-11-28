/** Demo clip definitions shared by the media generator and the seed. */
export interface SeedClip {
  file: string;
  /** Seed user key (see seed.ts) that publishes the video. */
  owner: string;
  /** Business slug, or null for a personal video. */
  business: string | null;
  eyebrow: string;
  title: string[];
  subtitle: string;
  caption: string;
  colors: [string, string, string];
  accent: string;
  style: "linear" | "radial" | "circular" | "spiral";
  seconds: number;
  /** Hours ago it was published. */
  ageHours: number;
  sponsored?: boolean;
}

export const SEED_CLIPS: SeedClip[] = [
  {
    file: "saffron-flatbread", owner: "omar", business: "saffron-and-salt", eyebrow: "Saffron & Salt · Dubai",
    title: ["ZA'ATAR", "FLATBREAD"], subtitle: "Fresh from the wood oven, every morning",
    caption: "Our za'atar flatbread comes out of the wood oven at 7am sharp. Who's coming for breakfast? #dubaifood #flatbread #breakfast",
    colors: ["0xff9a3c", "0xc2381b", "0x3a0f1f"], accent: "0xffd166", style: "radial", seconds: 8, ageHours: 5,
  },
  {
    file: "saffron-spice-market", owner: "layla", business: "saffron-and-salt", eyebrow: "Saffron & Salt · Sourcing",
    title: ["SPICE MARKET", "HAUL"], subtitle: "Sumac, saffron and Aleppo pepper",
    caption: "Sunday sourcing at the spice souk. Everything in this basket ends up on next week's menu. #spices #dubaifood #behindthescenes",
    colors: ["0xf4a259", "0x8c2f39", "0x1b1023"], accent: "0xf7c548", style: "linear", seconds: 8, ageHours: 30,
  },
  {
    file: "saffron-behind-the-pass", owner: "omar", business: "saffron-and-salt", eyebrow: "Saffron & Salt · Kitchen",
    title: ["BEHIND", "THE PASS"], subtitle: "Friday dinner service in 8 seconds",
    caption: "Friday service, compressed. Thank you to everyone who booked a table this week! #behindthescenes #chefs #dubaifood",
    colors: ["0xe76f51", "0x6d2e46", "0x14101f"], accent: "0xc8ff3c", style: "circular", seconds: 8, ageHours: 76,
  },
  {
    file: "northwind-trail-shell", owner: "jake", business: "northwind-outdoor", eyebrow: "Northwind Outdoor · Gear",
    title: ["TRAIL SHELL", "3L"], subtitle: "Tested in Cascade rain, 40 days straight",
    caption: "We wore the new Trail Shell 3L through 40 days of Cascade rain before calling it done. Full test notes on our profile. #hiking #raingear #outdoors",
    colors: ["0x2a9d8f", "0x1d3557", "0x0b132b"], accent: "0xc8ff3c", style: "linear", seconds: 8, ageHours: 9,
  },
  {
    file: "northwind-camp-kit", owner: "jake", business: "northwind-outdoor", eyebrow: "Northwind Outdoor · How-to",
    title: ["CAMP KIT", "IN 60 SECONDS"], subtitle: "Everything you need for one night out",
    caption: "Packing list for a single night in the backcountry. Save this for your next trip. #camping #packinglist #outdoors",
    colors: ["0x52b788", "0x2d6a4f", "0x081c15"], accent: "0xffd166", style: "radial", seconds: 8, ageHours: 52, sponsored: true,
  },
  {
    file: "lumen-niacinamide", owner: "priya", business: "lumen-skin-lab", eyebrow: "Lumen Skin Lab · Ingredients",
    title: ["NIACINAMIDE", "10%"], subtitle: "What it does, and what it doesn't",
    caption: "Ingredient explainer: niacinamide 10%. Great for oil balance and redness, not a miracle. Patch test first. #skincare #ingredients #londonbeauty",
    colors: ["0xf8c8dc", "0xb5838d", "0x3d2645"], accent: "0xffffff", style: "circular", seconds: 8, ageHours: 14,
  },
  {
    file: "lumen-morning-routine", owner: "priya", business: "lumen-skin-lab", eyebrow: "Lumen Skin Lab · Routine",
    title: ["3-STEP", "MORNING ROUTINE"], subtitle: "Cleanse. Treat. Protect.",
    caption: "Keep mornings simple: cleanse, treat, SPF. That's it. #skincare #routine #spf",
    colors: ["0xffd6a5", "0xe5989b", "0x6d597a"], accent: "0xc8ff3c", style: "linear", seconds: 8, ageHours: 100,
  },
  {
    file: "karachi-handloom", owner: "hamza", business: "karachi-threads", eyebrow: "Karachi Threads · Craft",
    title: ["HANDLOOM", "KHADDAR"], subtitle: "Woven by artisans across Sindh",
    caption: "Every metre of this khaddar was woven on a handloom in Hala, Sindh. Meet the weavers in our next video. #handloom #pakistanifashion #slowfashion",
    colors: ["0xe9c46a", "0x264653", "0x0d1b2a"], accent: "0xf4a261", style: "spiral", seconds: 8, ageHours: 20,
  },
  {
    file: "pixelforge-speedbuild", owner: "lena", business: "pixel-forge", eyebrow: "Pixel Forge · Live",
    title: ["SPEED-BUILD", "FRIDAY"], subtitle: "Build a cosy village in 15 minutes",
    caption: "This week's speed-build: a cosy harbour village in 15 minutes. Live every Friday at 19:00 CET. #gamedev #indiegame #speedbuild",
    colors: ["0x7b2cbf", "0x3a0ca3", "0x10002b"], accent: "0x4cc9f0", style: "spiral", seconds: 8, ageHours: 3,
  },
  {
    file: "pixelforge-devlog", owner: "lena", business: "pixel-forge", eyebrow: "Pixel Forge · Devlog",
    title: ["DEVLOG", "#12"], subtitle: "New weather system and night markets",
    caption: "Devlog #12: dynamic weather and night markets are in. Tell us what to build next. #gamedev #devlog #indiegame",
    colors: ["0x4361ee", "0x3f37c9", "0x0b0930"], accent: "0xc8ff3c", style: "radial", seconds: 8, ageHours: 60,
  },
  {
    file: "sofia-street-food", owner: "sofia", business: null, eyebrow: "Sofia Eats · São Paulo",
    title: ["STREET FOOD", "SAO PAULO"], subtitle: "Five pastel stalls ranked",
    caption: "I tried five pastel stalls at the feira so you don't have to. Number one surprised me. #streetfood #saopaulo #foodreview",
    colors: ["0xffb703", "0xfb8500", "0x3d1d00"], accent: "0xc8ff3c", style: "linear", seconds: 8, ageHours: 12,
  },
  // ── Competition entries (consumer videos) ──
  {
    file: "entry-noor-spice", owner: "noor", business: null, eyebrow: "Noor Cooks · Dubai",
    title: ["MY ZA'ATAR", "FLATBREAD"], subtitle: "Spice Challenge entry, take 3",
    caption: "Third attempt at a wood-oven-style za'atar flatbread in a home oven. Crispy edges finally! #spicechallenge #homecooking",
    colors: ["0xe76f51", "0x9c3d2e", "0x2b0f12"], accent: "0xffd166", style: "radial", seconds: 8, ageHours: 70,
  },
  {
    file: "entry-ayesha-spice", owner: "ayesha", business: null, eyebrow: "Ayesha · Lahore",
    title: ["SUMAC", "CHAI TOAST"], subtitle: "A Lahori twist for the Spice Challenge",
    caption: "Sumac and za'atar on chai-buttered toast. Don't knock it till you try it. #spicechallenge #lahorefood",
    colors: ["0xd4a373", "0x7f4f24", "0x1f1307"], accent: "0xc8ff3c", style: "linear", seconds: 8, ageHours: 50,
  },
  {
    file: "entry-arjun-spice", owner: "arjun", business: null, eyebrow: "Arjun · Bengaluru",
    title: ["SPICE RUB", "SPEEDRUN"], subtitle: "Five spices, sixty seconds",
    caption: "Made a za'atar-inspired rub with what was in my kitchen. Timer was running! #spicechallenge",
    colors: ["0xf4a261", "0xbc4749", "0x1d0b0b"], accent: "0xffffff", style: "circular", seconds: 8, ageHours: 26,
  },
  {
    file: "entry-chloe-spice", owner: "chloe", business: null, eyebrow: "Chloé · London",
    title: ["LONDON", "FLATBREAD"], subtitle: "Spice Challenge from a tiny kitchen",
    caption: "Za'atar flatbread in a London flat with a very small oven. #spicechallenge #londonfood",
    colors: ["0xe9c46a", "0xe76f51", "0x26100c"], accent: "0xc8ff3c", style: "spiral", seconds: 8, ageHours: 6,
  },
  {
    file: "entry-ben-trail", owner: "ben", business: null, eyebrow: "Ben · Washington",
    title: ["RAINIER", "IN THE RAIN"], subtitle: "Trail Story: 14 miles, zero dry socks",
    caption: "My Trail Story: Rainier loop in a full day of rain. Shell held up, socks did not. #trailstory",
    colors: ["0x2a9d8f", "0x264653", "0x081214"], accent: "0xc8ff3c", style: "linear", seconds: 8, ageHours: 400,
  },
  {
    file: "entry-maya-trail", owner: "maya", business: null, eyebrow: "Maya · Oregon",
    title: ["FIRST SOLO", "OVERNIGHT"], subtitle: "Trail Story: I was terrified, then I wasn't",
    caption: "First solo overnight in the Cascades. Packed light, slept badly, would do it again. #trailstory",
    colors: ["0x52b788", "0x1b4332", "0x050f0a"], accent: "0xffd166", style: "radial", seconds: 8, ageHours: 380,
  },
  {
    file: "entry-chloe-trail", owner: "chloe", business: null, eyebrow: "Chloé · Lake District",
    title: ["SCAFELL", "SUNRISE"], subtitle: "Trail Story from the Lakes",
    caption: "Up at 4am for a Scafell Pike sunrise. Worth every step. #trailstory #lakedistrict",
    colors: ["0xf4a261", "0x6d597a", "0x14101f"], accent: "0xffffff", style: "linear", seconds: 8, ageHours: 360,
  },
  {
    file: "entry-felix-trail", owner: "felix", business: null, eyebrow: "Felix · Bavaria",
    title: ["ALPINE", "HUT TO HUT"], subtitle: "Trail Story: three huts, one blister",
    caption: "Three days hut to hut in the Bavarian Alps. #trailstory #wandern",
    colors: ["0x8ecae6", "0x219ebc", "0x023047"], accent: "0xffb703", style: "circular", seconds: 8, ageHours: 330,
  },
  {
    file: "maya-diy-shelf", owner: "maya", business: null, eyebrow: "Maya Makes · DIY",
    title: ["DIY SHELF", "IN ONE HOUR"], subtitle: "Oak offcuts, two brackets, zero stress",
    caption: "Floating shelf from oak offcuts in under an hour. Tools list in the comments. #diy #homedecor #woodworking",
    colors: ["0xddb892", "0x7f5539", "0x2b1d14"], accent: "0xffffff", style: "circular", seconds: 8, ageHours: 40,
  },
];
