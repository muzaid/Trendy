/**
 * Second demo batch: more people, four more businesses, 35 more clips and five more competitions (public vote, jury,
 * hybrid, engagement by views, and a finalized one). Fictional people and businesses, placeholder motion-graphic clips.
 *
 * Runs at the end of a fresh seed, and can be added to an existing development database (`pnpm db:demo-more`).
 * It is skipped when the batch is already there.
 */
import { eq, inArray } from "drizzle-orm";
import { resolve } from "node:path";
import type { Db } from "./client";
import { hashPassword } from "./password";
import { businessFollows, businesses, userProfiles, users } from "./schema";
import { type SeedComp, seedCompetitionList } from "./seed-competitions";
import { DEMO_PASSWORD, insertClipVideo, insertSeedBusinesses, insertSeedUsers, rng, type SeedBusiness, type SeedUser } from "./seed-lib";
import { MORE_CLIPS } from "./seed-more-clips";

/** The first batch's accounts, found by handle. */
const BASE_HANDLES: Record<string, string> = {
  layla: "layla.haddad", omar: "omar.creates", jake: "jake.northwind", priya: "priya.lumen", hamza: "hamza.threads", lena: "lena.forge",
  sofia: "sofia.eats", arjun: "arjun.moves", maya: "maya.makes", noor: "noor.cooks", ben: "ben.outside", chloe: "chloe.skin",
  ayesha: "ayesha.styles", felix: "felix.plays", sam: "sam.competes",
};

export const MORE_USERS: SeedUser[] = [
  // Business accounts (each runs one business below).
  { key: "marco", email: "marco@brewlab.example", handle: "marco.brewlab", displayName: "Marco Rossi", birthDate: "1987-08-19", country: "GB", bio: "Head roaster at Brew Lab Coffee. Filter is a personality.", interests: ["food-drink"], accountType: "business" },
  { key: "aisha", email: "aisha@fitpulse.example", handle: "aisha.fitpulse", displayName: "Aisha Rahman", birthDate: "1992-02-03", country: "AE", bio: "Coach and founder, FitPulse Studio.", interests: ["fitness", "health"], accountType: "business" },
  { key: "daniel", email: "daniel@voltgadgets.example", handle: "daniel.volt", displayName: "Daniel Park", birthDate: "1986-12-11", country: "US", bio: "Founder of Volt Gadgets. I test everything twice.", interests: ["tech", "gaming"], accountType: "business" },
  { key: "ananya", email: "ananya@bloomhome.example", handle: "ananya.bloom", displayName: "Ananya Iyer", birthDate: "1990-06-25", country: "IN", bio: "Small spaces, big plants. Bloom Home.", interests: ["home"], accountType: "business" },
  // Personal accounts.
  { key: "zara", email: "zara@example.com", handle: "zara.lifts", displayName: "Zara Ahmed", birthDate: "1998-09-14", country: "GB", bio: "Strength training, coffee, repeat.", interests: ["fitness", "food-drink"] },
  { key: "diego", email: "diego@example.com", handle: "diego.grills", displayName: "Diego Santos", birthDate: "1993-01-28", country: "BR", bio: "Churrasco evangelist.", interests: ["food-drink", "travel"] },
  { key: "liam", email: "liam@example.com", handle: "liam.builds", displayName: "Liam O'Connor", birthDate: "1995-05-07", country: "US", bio: "Fixing old tech so it doesn't end up in a landfill.", interests: ["tech", "gaming"] },
  { key: "fatima", email: "fatima@example.com", handle: "fatima.glow", displayName: "Fatima Al-Zahra", birthDate: "1997-03-22", country: "AE", bio: "Skincare that survives a UAE summer.", interests: ["beauty", "fashion", "fitness"] },
  { key: "ravi", email: "ravi@example.com", handle: "ravi.kitchen", displayName: "Ravi Kumar", birthDate: "1994-10-16", country: "IN", bio: "South Indian home cooking, small-flat edition.", interests: ["food-drink", "home"] },
  { key: "emma", email: "emma@example.com", handle: "emma.style", displayName: "Emma Schulz", birthDate: "1999-07-01", country: "DE", bio: "Secondhand first. Hamburg.", interests: ["fashion", "home"] },
  { key: "kofi", email: "kofi@example.com", handle: "kofi.runs", displayName: "Kofi Mensah", birthDate: "1991-11-30", country: "GB", bio: "Runner, hiker, early riser.", interests: ["fitness", "travel"] },
  { key: "isabela", email: "isabela@example.com", handle: "isa.moves", displayName: "Isabela Costa", birthDate: "2000-04-12", country: "BR", bio: "Beach workouts and sunrise hikes.", interests: ["fitness", "beauty", "travel"] },
];

export const MORE_BUSINESSES: SeedBusiness[] = [
  {
    owner: "marco", slug: "brew-lab-coffee", name: "Brew Lab Coffee", category: "food-drink", country: "GB",
    tagline: "Small-batch roastery and coffee bar in East London",
    description: "We roast twice a week and pour every cup like it's going on camera. Follow for brew guides, new origins and our community latte art showdowns.",
    websiteUrl: "https://brewlab.example", verification: "verified", members: [],
  },
  {
    owner: "aisha", slug: "fitpulse-studio", name: "FitPulse Studio", category: "fitness", country: "AE",
    tagline: "Boutique HIIT and mobility studio in Dubai Marina",
    description: "Short, hard classes and the recovery to match. Free workouts every week, plus community challenges with real class passes to win.",
    websiteUrl: "https://fitpulse.example", verification: "verified", members: [{ user: "fatima", role: "content_editor" }],
  },
  {
    owner: "daniel", slug: "volt-gadgets", name: "Volt Gadgets", category: "tech", country: "US",
    tagline: "Desk and audio gear, tested until it breaks",
    description: "Docks, lights and earbuds we'd use ourselves. Every product is torture-tested on camera before it goes in the shop.",
    websiteUrl: "https://voltgadgets.example", verification: "verified", members: [],
  },
  {
    owner: "ananya", slug: "bloom-home", name: "Bloom Home", category: "home", country: "IN",
    tagline: "Planters and storage for small homes",
    description: "Designed in Bengaluru for rented flats and tiny balconies. Ideas, plant care and makeover challenges from people with very little space.",
    websiteUrl: "https://bloomhome.example", verification: "verified", members: [],
  },
];

const ALL_COUNTRIES = ["US", "GB", "DE", "AE", "PK", "IN", "BR"];

const MORE_COMPS: SeedComp[] = [
  {
    business: "brew-lab-coffee", status: "active", startOffsetH: -96, durationH: 168, assurance: "verified",
    draft: {
      title: "Latte Art Showdown", tagline: "Pour your best latte art. The community picks the winner.",
      description: "Film yourself pouring latte art (any milk, any machine, any skill level) and post it with #latteartshowdown. Everyone can vote for their favourites, up to five votes a day. The three entries with the most votes when voting closes win.",
      format: "video_challenge", currency: "GBP", judgingMethod: "public_vote", rubric: [],
      judgingConfig: { voting: { dailyCap: 5, minAccountAgeDays: 7 } },
      eligibility: { minAge: 18, maxAge: null, countries: ALL_COUNTRIES, minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, maxParticipants: 8, requiredHashtag: "latteartshowdown", requireProductTag: false, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 60, instructions: "Film the pour from above so we can see the pattern form. Post it with #latteartshowdown.", autoAccept: true },
      prizes: [
        { kind: "rank", rank: 1, title: "Home espresso setup", description: "Dual-boiler espresso machine and grinder, set up by our team over a video call.", prizeType: "physical", value: "650.00", fulfillmentMethod: "shipping", deliveryDays: 14, claimWindowDays: 14, shipsTo: ALL_COUNTRIES, taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "Barista masterclass for two", description: "A three-hour class at the Brew Lab bar, or online if you're not in London.", prizeType: "experience", value: "120.00", fulfillmentMethod: "in_person", deliveryDays: 60, claimWindowDays: 14, taxResponsibility: "business" },
        { kind: "rank", rank: 3, title: "Three bags of single origin", description: "Three 250 g bags from this month's roasts.", prizeType: "physical", value: "45.00", fulfillmentMethod: "shipping", deliveryDays: 7, claimWindowDays: 14, shipsTo: ALL_COUNTRIES, taxResponsibility: "business" },
      ],
      participantReward: { title: "A free flat white", description: "On us, next time you're at the bar.", rewardType: "voucher", completionCriteria: "Your entry is accepted (it shows latte art and uses #latteartshowdown).", unitValue: "3.80", cap: 300, inventoryCommitted: 300, fulfillmentMethod: "email_voucher", deliveryDays: 3, redeemWithinDays: 90, terms: "Redeemable at Brew Lab Coffee, Shoreditch." },
      linkedProductIds: [],
    },
    entries: [
      { clip: "entry-zara-latte", user: "zara", status: "accepted", consent: true, votes: ["ben", "kofi", "noor", "sofia", "chloe", "felix", "isabela"] },
      { clip: "entry-diego-latte", user: "diego", status: "accepted", consent: true, votes: ["sofia", "isabela", "ravi", "maya", "ayesha", "arjun", "liam", "emma", "kofi"] },
      { clip: "entry-emma-latte", user: "emma", status: "accepted", consent: true, votes: ["felix", "chloe", "maya", "zara", "fatima"] },
      { clip: "entry-fatima-latte", user: "fatima", status: "accepted", consent: true, votes: ["diego", "noor", "ben", "liam"] },
      { clip: "entry-ravi-latte", user: "ravi", status: "accepted", consent: false, votes: ["arjun", "ayesha"] },
    ],
  },
  {
    business: "fitpulse-studio", status: "active", startOffsetH: -48, durationH: 240, assurance: "verified",
    draft: {
      title: "60-Second Plank Challenge", tagline: "Hold a plank for a minute, somewhere unexpected",
      description: "Hold a plank for 60 seconds anywhere you like (the more unexpected, the better) and post it with #plankchallenge. Coach Aisha and the FitPulse team score every accepted entry on form, creativity and energy.",
      format: "skill_contest", currency: "AED", judgingMethod: "jury_rubric",
      rubric: [{ key: "form", label: "Form", weight: 50 }, { key: "creativity", label: "Creativity of location", weight: 30 }, { key: "energy", label: "Energy", weight: 20 }],
      eligibility: { minAge: 18, maxAge: null, countries: ALL_COUNTRIES, minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 2, requiredHashtag: "plankchallenge", requireProductTag: false, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 90, instructions: "Film a full 60-second plank in one take, side-on so we can see your form. Post it with #plankchallenge.", autoAccept: false },
      prizes: [
        { kind: "rank", rank: 1, title: "Three months of unlimited classes", description: "Unlimited HIIT and mobility classes at FitPulse Dubai Marina, or our live online classes.", prizeType: "experience", value: "2400.00", fulfillmentMethod: "in_person", deliveryDays: 30, claimWindowDays: 14, taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "One month of unlimited classes", description: "In the studio or online.", prizeType: "experience", value: "800.00", fulfillmentMethod: "in_person", deliveryDays: 30, claimWindowDays: 14, taxResponsibility: "business" },
        { kind: "rank", rank: 3, title: "FitPulse training kit", description: "Mat, resistance bands and a skipping rope.", prizeType: "physical", value: "250.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ALL_COUNTRIES, taxResponsibility: "business" },
      ],
      participantReward: { title: "A free drop-in class", description: "One class of your choice, in the studio or online.", rewardType: "voucher", completionCriteria: "Your entry is accepted (a full 60-second plank with #plankchallenge).", unitValue: "60.00", cap: 300, inventoryCommitted: 300, fulfillmentMethod: "email_voucher", deliveryDays: 3, redeemWithinDays: 60, terms: "Online classes count." },
      linkedProductIds: [],
    },
    entries: [
      { clip: "entry-kofi-plank", user: "kofi", status: "accepted", consent: true },
      { clip: "entry-isabela-plank", user: "isabela", status: "accepted", consent: true },
      { clip: "entry-arjun-plank", user: "arjun", status: "accepted", consent: true },
      { clip: "entry-zara-plank", user: "zara", status: "submitted", consent: true },
      { clip: "entry-ben-plank", user: "ben", status: "submitted", consent: false },
    ],
  },
  {
    business: "volt-gadgets", status: "finalized", startOffsetH: -400, durationH: 240, assurance: "verified",
    draft: {
      title: "Desk Setup Tour", tagline: "Give us the tour of the desk you work, play or study at",
      description: "Show us your desk in under a minute and tell us the one thing that makes it work, with #desksetuptour. The three most-liked accepted entries when entries close win Volt gear.",
      format: "video_challenge", currency: "USD", judgingMethod: "engagement", engagementMetric: "likes", rubric: [],
      eligibility: { minAge: 18, maxAge: null, countries: ["US", "GB", "DE", "IN", "BR"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "desksetuptour", requireProductTag: false, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 60, instructions: "Give a quick tour of your desk and post it with #desksetuptour.", autoAccept: false },
      prizes: [
        { kind: "rank", rank: 1, title: "Volt desk bundle", description: "Monitor light bar, 12-in-1 dock and a wireless charging pad.", prizeType: "physical", value: "399.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE", "IN", "BR"], taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "Volt noise-cancelling earbuds", description: "The ones that survived the torture test.", prizeType: "physical", value: "149.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE", "IN", "BR"], taxResponsibility: "business" },
        { kind: "rank", rank: 3, title: "Volt 100W travel dock", description: "Four ports, one cable.", prizeType: "physical", value: "89.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE", "IN", "BR"], taxResponsibility: "business" },
      ],
      participantReward: { title: "10% off at Volt", description: "Single-use code for voltgadgets.example.", rewardType: "voucher", completionCriteria: "Your entry is accepted.", unitValue: "5.00", cap: 400, inventoryCommitted: 400, fulfillmentMethod: "digital_code", deliveryDays: 2, redeemWithinDays: 60, terms: "Excludes gift cards." },
      linkedProductIds: [],
    },
    entries: [
      { clip: "entry-liam-desk", user: "liam", status: "accepted", consent: true },
      { clip: "entry-felix-desk", user: "felix", status: "accepted", consent: true },
      { clip: "entry-maya-desk", user: "maya", status: "accepted", consent: true },
      { clip: "entry-arjun-desk", user: "arjun", status: "accepted", consent: false },
    ],
  },
  {
    business: "bloom-home", status: "active", startOffsetH: -150, durationH: 170, assurance: "verified",
    draft: {
      title: "Small Space Makeover", tagline: "Before and after: show us what you did with very little room",
      description: "Transform a small space (a corner, a balcony, a studio flat) and post the before and after with #smallspacemakeover. The Bloom design team scores every accepted entry, and community votes count for 40% of the final score.",
      format: "video_challenge", currency: "INR", judgingMethod: "hybrid",
      rubric: [{ key: "transformation", label: "Transformation", weight: 50 }, { key: "practical", label: "Practicality", weight: 30 }, { key: "style", label: "Style", weight: 20 }],
      judgingConfig: { voting: { dailyCap: 5, minAccountAgeDays: 7 }, weights: { jury: 60, votes: 40 } },
      eligibility: { minAge: 18, maxAge: null, countries: ALL_COUNTRIES, minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, maxParticipants: 6, requiredHashtag: "smallspacemakeover", requireProductTag: false, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 120, instructions: "Show the space before and after in one video, and tell us the trick that made it work. Use #smallspacemakeover.", autoAccept: false },
      prizes: [
        { kind: "rank", rank: 1, title: "₹50,000 Bloom makeover voucher", description: "Spend it on anything in the Bloom shop, with a free video call with our designers.", prizeType: "voucher", value: "50000.00", fulfillmentMethod: "email_voucher", deliveryDays: 7, claimWindowDays: 14, taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "Hanging planter set", description: "Six ceramic hanging planters with brass hooks.", prizeType: "physical", value: "8000.00", fulfillmentMethod: "shipping", deliveryDays: 14, claimWindowDays: 14, shipsTo: ALL_COUNTRIES, taxResponsibility: "business" },
        { kind: "rank", rank: 3, title: "Bloom store credit", description: "₹3,000 to spend in the shop.", prizeType: "store_credit", value: "3000.00", fulfillmentMethod: "digital_code", deliveryDays: 3, claimWindowDays: 14, taxResponsibility: "not_applicable" },
      ],
      participantReward: null,
      linkedProductIds: [],
    },
    entries: [
      { clip: "entry-liam-space", user: "liam", status: "accepted", consent: true, votes: ["ben", "sofia", "chloe", "noor", "emma"] },
      { clip: "entry-ayesha-space", user: "ayesha", status: "accepted", consent: true, votes: ["noor", "fatima", "sofia", "ravi", "diego", "zara"] },
      { clip: "entry-ravi-space", user: "ravi", status: "accepted", consent: true, votes: ["arjun", "ayesha", "kofi"] },
      { clip: "entry-emma-space", user: "emma", status: "accepted", consent: true, votes: ["felix", "maya", "isabela", "zara"] },
    ],
  },
  {
    business: "northwind-outdoor", status: "active", startOffsetH: -24, durationH: 336, assurance: "verified",
    draft: {
      title: "Summit Sunrise Challenge", tagline: "Catch a sunrise from somewhere high",
      description: "Get up early, get somewhere high, and film the sunrise with #summitsunrise. The three accepted entries with the most views when entries close win Northwind gear.",
      format: "video_challenge", currency: "USD", judgingMethod: "engagement", engagementMetric: "views", rubric: [],
      eligibility: { minAge: 18, maxAge: null, countries: ["US", "GB", "DE", "BR", "IN"], minAccountAgeDays: 0, mustFollowBusiness: false, requiresPurchase: false },
      entryRules: { maxEntriesPerPerson: 1, requiredHashtag: "summitsunrise", requireProductTag: false, newVideosOnly: true, minDurationSec: 5, maxDurationSec: 90, instructions: "Film the sunrise from a summit, hill or rooftop and post it with #summitsunrise. Stay safe: only go where you'd go anyway.", autoAccept: true },
      prizes: [
        { kind: "rank", rank: 1, title: "Summit Pack 40L", description: "Our lightest overnight pack.", prizeType: "physical", value: "229.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE", "BR", "IN"], taxResponsibility: "business" },
        { kind: "rank", rank: 2, title: "Trail Shell 3L Jacket", description: "Waterproof shell in your size.", prizeType: "physical", value: "249.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE", "BR", "IN"], taxResponsibility: "business" },
        { kind: "rank", rank: 3, title: "Rechargeable headlamp", description: "400 lumens, for the walk up in the dark.", prizeType: "physical", value: "59.00", fulfillmentMethod: "shipping", deliveryDays: 10, claimWindowDays: 14, shipsTo: ["US", "GB", "DE", "BR", "IN"], taxResponsibility: "business" },
      ],
      participantReward: null,
      linkedProductIds: [],
    },
    entries: [
      { clip: "entry-kofi-summit", user: "kofi", status: "accepted", consent: true },
      { clip: "entry-isabela-summit", user: "isabela", status: "accepted", consent: true },
      { clip: "entry-ben-summit", user: "ben", status: "accepted", consent: true },
    ],
  },
];

/** Accounts that like, save and comment: adult personal accounts from both batches. */
const ENGAGERS = ["sofia", "arjun", "maya", "noor", "ben", "chloe", "ayesha", "felix", "omar", "zara", "diego", "liam", "fatima", "ravi", "emma", "kofi", "isabela"];

export async function seedMoreDemo(db: Db, opts: { mediaDir: string; rootDir: string; log?: (m: string) => void }): Promise<void> {
  const log = opts.log ?? (() => {});
  const [already] = await db.select({ id: businesses.id }).from(businesses).where(eq(businesses.slug, MORE_BUSINESSES[0]!.slug));
  if (already) {
    log("Second demo batch is already there.");
    return;
  }
  const rand = rng(20261202);

  // Existing accounts by handle, then the new accounts (created 90 days ago so they can vote and enter anywhere).
  const base = await db.select({ id: userProfiles.userId, handle: userProfiles.handle }).from(userProfiles).where(inArray(userProfiles.handle, Object.values(BASE_HANDLES)));
  const userIds = new Map<string, string>();
  for (const [key, handle] of Object.entries(BASE_HANDLES)) {
    const row = base.find((b) => b.handle === handle);
    if (row) userIds.set(key, row.id);
  }
  const taken = await db.select({ email: users.email }).from(users).where(inArray(users.email, MORE_USERS.map((u) => u.email)));
  if (taken.length) throw new Error(`These demo emails are already registered: ${taken.map((t) => t.email).join(", ")}`);
  const created = await insertSeedUsers(db, MORE_USERS, await hashPassword(DEMO_PASSWORD), new Date(Date.now() - 90 * 86_400_000));
  for (const [k, v] of created) userIds.set(k, v);
  await insertSeedBusinesses(db, MORE_BUSINESSES, userIds);
  log(`Added ${MORE_USERS.length} accounts and ${MORE_BUSINESSES.length} businesses.`);

  // Follows: new people follow about half of all businesses; earlier people follow about half of the new ones;
  // the demo competitor follows every business, as before.
  const allBiz = await db.select({ id: businesses.id, slug: businesses.slug }).from(businesses);
  const newBiz = allBiz.filter((b) => MORE_BUSINESSES.some((m) => m.slug === b.slug));
  const follow = (userId: string, businessId: string) => db.insert(businessFollows).values({ userId, businessId }).onConflictDoNothing();
  for (const u of MORE_USERS.filter((x) => x.accountType !== "business")) for (const b of allBiz) if (rand() < 0.5) await follow(created.get(u.key)!, b.id);
  for (const k of ENGAGERS.filter((x) => !created.has(x))) for (const b of newBiz) if (userIds.has(k) && rand() < 0.5) await follow(userIds.get(k)!, b.id);
  if (userIds.has("sam")) for (const b of newBiz) await follow(userIds.get("sam")!, b.id);

  const ctx = { userIds, engagers: ENGAGERS.map((k) => userIds.get(k)).filter((x): x is string => !!x), mediaRoot: resolve(opts.rootDir, opts.mediaDir), rand, now: new Date() };
  const videoIdByClip = new Map<string, string>();
  for (const clip of MORE_CLIPS) {
    const vid = await insertClipVideo(db, clip, ctx);
    if (vid) videoIdByClip.set(clip.file, vid);
  }
  log(`Added ${videoIdByClip.size} videos with likes, saves, comments and view metrics.`);

  const comps = await seedCompetitionList(db, MORE_COMPS, { userIds, videoIdByClip, productIdByKey: new Map() });
  log(`Added ${comps} competitions (public vote, jury, finalized, hybrid, engagement by views) with entries and votes.`);
}
