/**
 * Development seed data. Realistic but fictional people and businesses — no production personal data.
 * All demo accounts share DEMO_PASSWORD (local development only; never use in a deployed environment).
 */
import { COUNTRIES, CURRENCY_EXPONENT, extractHashtags } from "@vybe/domain";
import { eq } from "drizzle-orm";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "./client";
import { hashPassword } from "./password";
import {
  auditLogs, businessFollows, businesses, businessMembers, categories, comments, consents, countries, countryPolicies, mediaAssets, regions,
  userProfiles, users, videoLikes, videoMetricsDaily, videos, videoSaves, products, productVariants, productImages, videoProducts,
  productMetricsDaily, businessMetricsDaily,
} from "./schema";
import { SEED_CLIPS } from "./seed-clips";
import { SEED_PRODUCTS } from "./seed-products";
import { seedCompetitions } from "./seed-competitions";
import { seedFulfillment } from "./seed-fulfillment";
import { seedMessaging } from "./seed-messaging";
import { seedTrust } from "./seed-trust";
import { seedX1 } from "./seed-x1";
import { seedX2 } from "./seed-x2";
import { seedX3 } from "./seed-x3";
import { seedX4 } from "./seed-x4";
import { seedX5 } from "./seed-x5";

export const DEMO_PASSWORD = "VybeDemo2026!";

export const SEED_CATEGORIES = [
  { slug: "food-drink", name: "Food & Drink", icon: "utensils" },
  { slug: "fashion", name: "Fashion", icon: "shirt" },
  { slug: "beauty", name: "Beauty & Skincare", icon: "sparkles" },
  { slug: "tech", name: "Tech & Gadgets", icon: "cpu" },
  { slug: "fitness", name: "Fitness & Sport", icon: "dumbbell" },
  { slug: "home", name: "Home & Living", icon: "sofa" },
  { slug: "travel", name: "Travel & Hospitality", icon: "plane" },
  { slug: "automotive", name: "Automotive", icon: "car" },
  { slug: "gaming", name: "Gaming", icon: "gamepad-2" },
  { slug: "education", name: "Education", icon: "graduation-cap" },
  { slug: "health", name: "Health & Wellness", icon: "heart-pulse", restricted: true },
  { slug: "finance", name: "Financial Services", icon: "landmark", restricted: true },
] as const;

const SEED_REGIONS: Record<string, [string, string][]> = {
  US: [["CA", "California"], ["NY", "New York"], ["TX", "Texas"], ["WA", "Washington"]],
  GB: [["LND", "London"], ["SCT", "Scotland"], ["NW", "North West"]],
  DE: [["BE", "Berlin"], ["BY", "Bavaria"], ["HH", "Hamburg"]],
  AE: [["DU", "Dubai"], ["AZ", "Abu Dhabi"], ["SH", "Sharjah"]],
  PK: [["SD", "Sindh"], ["PB", "Punjab"], ["IS", "Islamabad Capital Territory"]],
  IN: [["MH", "Maharashtra"], ["KA", "Karnataka"], ["DL", "Delhi"]],
  BR: [["SP", "São Paulo"], ["RJ", "Rio de Janeiro"], ["MG", "Minas Gerais"]],
};

interface SeedUser {
  key: string;
  email: string;
  handle: string;
  displayName: string;
  birthDate: string;
  country: string;
  bio: string;
  interests: string[];
  platformRole?: "user" | "moderator" | "admin";
  accountType?: "personal" | "business";
}

const SEED_USERS: SeedUser[] = [
  { key: "layla", email: "layla@saffronandsalt.example", handle: "layla.haddad", displayName: "Layla Haddad", birthDate: "1988-03-14", country: "AE", bio: "Chef-owner at Saffron & Salt. Cooking the Levant, one short video at a time.", interests: ["food-drink", "travel"], accountType: "business" },
  { key: "omar", email: "omar@saffronandsalt.example", handle: "omar.creates", displayName: "Omar Siddiqui", birthDate: "1996-11-02", country: "AE", bio: "Content lead @ Saffron & Salt.", interests: ["food-drink"] },
  { key: "jake", email: "jake@northwindoutdoor.example", handle: "jake.northwind", displayName: "Jake Morales", birthDate: "1985-07-21", country: "US", bio: "Founder, Northwind Outdoor. Built for trails.", interests: ["fitness", "travel"], accountType: "business" },
  { key: "priya", email: "priya@lumenskin.example", handle: "priya.lumen", displayName: "Priya Raman", birthDate: "1991-01-09", country: "GB", bio: "Cosmetic chemist. Founder of Lumen Skin Lab.", interests: ["beauty", "health"], accountType: "business" },
  { key: "hamza", email: "hamza@karachithreads.example", handle: "hamza.threads", displayName: "Hamza Qureshi", birthDate: "1993-05-30", country: "PK", bio: "Handwoven, modern. Karachi Threads.", interests: ["fashion"], accountType: "business" },
  { key: "lena", email: "lena@pixelforge.example", handle: "lena.forge", displayName: "Lena Vogel", birthDate: "1990-09-12", country: "DE", bio: "Studio lead at Pixel Forge.", interests: ["gaming", "tech"], accountType: "business" },
  { key: "sofia", email: "sofia@example.com", handle: "sofia.eats", displayName: "Sofia Almeida", birthDate: "1999-02-18", country: "BR", bio: "Street food hunter. Competition regular.", interests: ["food-drink", "fashion", "travel"] },
  { key: "arjun", email: "arjun@example.com", handle: "arjun.moves", displayName: "Arjun Mehta", birthDate: "2001-08-05", country: "IN", bio: "Runner. Reviewer. Occasional winner.", interests: ["fitness", "tech"] },
  { key: "maya", email: "maya@example.com", handle: "maya.makes", displayName: "Maya Chen", birthDate: "1997-12-01", country: "US", bio: "DIY home projects and honest reviews.", interests: ["home", "beauty"] },
  { key: "noor", email: "noor@example.com", handle: "noor.cooks", displayName: "Noor Al-Amiri", birthDate: "1994-07-19", country: "AE", bio: "Home cook. Weekend market regular.", interests: ["food-drink", "home"] },
  { key: "ben", email: "ben@example.com", handle: "ben.outside", displayName: "Ben Carter", birthDate: "1989-03-03", country: "US", bio: "Weekend hiker, weekday spreadsheet person.", interests: ["fitness", "travel", "tech"] },
  { key: "chloe", email: "chloe@example.com", handle: "chloe.skin", displayName: "Chloé Martin", birthDate: "1998-10-27", country: "GB", bio: "Skincare nerd. Patch test everything.", interests: ["beauty", "fashion"] },
  { key: "ayesha", email: "ayesha@example.com", handle: "ayesha.styles", displayName: "Ayesha Khan", birthDate: "1996-02-14", country: "PK", bio: "Textiles, colour, and chai.", interests: ["fashion", "home"] },
  { key: "felix", email: "felix@example.com", handle: "felix.plays", displayName: "Felix Braun", birthDate: "2000-06-30", country: "DE", bio: "Cosy games only.", interests: ["gaming", "tech"] },
  { key: "tom", email: "tom@example.com", handle: "tom.teen", displayName: "Tom Becker", birthDate: "2011-04-10", country: "US", bio: "", interests: ["gaming"] },
  { key: "mod", email: "trust@vybe.example", handle: "vybe.trust", displayName: "VYBE Trust & Safety", birthDate: "1987-06-06", country: "GB", bio: "Platform moderation team.", interests: [], platformRole: "moderator" },
  { key: "admin", email: "ops@vybe.example", handle: "vybe.ops", displayName: "VYBE Operations", birthDate: "1984-10-10", country: "GB", bio: "Platform operations.", interests: [], platformRole: "admin" },
];

const SEED_BUSINESSES = [
  {
    owner: "layla", slug: "saffron-and-salt", name: "Saffron & Salt Kitchen", category: "food-drink", country: "AE",
    tagline: "Modern Levantine kitchen in the heart of Dubai",
    description: "Family recipes, wood-fired bread and a menu that changes with the season. Follow for behind-the-pass videos, weekly tasting competitions and early access to new dishes.",
    websiteUrl: "https://saffronandsalt.example", verification: "verified" as const,
    members: [{ user: "omar", role: "content_editor" as const }],
  },
  {
    owner: "jake", slug: "northwind-outdoor", name: "Northwind Outdoor", category: "fitness", country: "US",
    tagline: "Trail-tested gear for people who go further",
    description: "Packs, shells and camp kits designed in Seattle and tested on the Cascades. We run seasonal trail challenges with real gear prizes for every finisher.",
    websiteUrl: "https://northwindoutdoor.example", verification: "verified" as const, members: [],
  },
  {
    owner: "priya", slug: "lumen-skin-lab", name: "Lumen Skin Lab", category: "beauty", country: "GB",
    tagline: "Clinically minded skincare, made in London",
    description: "Small-batch serums formulated by cosmetic chemists. Ingredient-first education, honest routines, and community review challenges.",
    websiteUrl: "https://lumenskin.example", verification: "pending" as const, members: [],
  },
  {
    owner: "hamza", slug: "karachi-threads", name: "Karachi Threads", category: "fashion", country: "PK",
    tagline: "Handwoven textiles, modern silhouettes",
    description: "Working with artisan weavers across Sindh to bring handloom fabrics to everyday wardrobes.",
    websiteUrl: "https://karachithreads.example", verification: "unverified" as const, members: [],
  },
  {
    owner: "lena", slug: "pixel-forge", name: "Pixel Forge", category: "gaming", country: "DE",
    tagline: "Independent game studio from Berlin",
    description: "Cosy strategy games and live speed-build competitions every month.",
    websiteUrl: "https://pixelforge.example", verification: "verified" as const,
    members: [{ user: "arjun", role: "analyst" as const }],
  },
];

export interface SeedOptions {
  log?: (msg: string) => void;
  /** Where API media is stored (relative to rootDir). When omitted, videos are not seeded. */
  mediaDir?: string;
  rootDir?: string;
}

export async function seed(db: Db, opts: SeedOptions = {}): Promise<void> {
  const log = opts.log ?? (() => {});
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length > 0) {
    log("Database already contains data - skipping seed. Run `pnpm db:reset` to start over.");
    return;
  }

  await db.insert(countries).values(COUNTRIES.map((c) => ({ code: c.code, name: c.name, currency: c.currency, regionLabel: c.regionLabel })));
  await db.insert(regions).values(
    Object.entries(SEED_REGIONS).flatMap(([countryCode, list]) => list.map(([code, name]) => ({ countryCode, code, name }))),
  );
  await db.insert(countryPolicies).values(
    COUNTRIES.flatMap((c) => [
      { countryCode: c.code, featureKey: "accounts", enabled: true, ageRule: { min: c.minAccountAge }, notes: "Placeholder - confirm with legal review" },
      { countryCode: c.code, featureKey: "competitions", enabled: true, ageRule: { min: c.minCompetitionAge }, notes: "Placeholder - confirm with legal review" },
      { countryCode: c.code, featureKey: "competitions.random_draw", enabled: c.randomDrawAllowed, notes: "Disabled until legal review" },
      { countryCode: c.code, featureKey: "competitions.purchase_required", enabled: false, notes: "Purchase-linked entry disabled by default" },
      { countryCode: c.code, featureKey: "broadcasts", enabled: true, notes: "Requires marketing consent" },
      { countryCode: c.code, featureKey: "stories", enabled: true, notes: "Placeholder - confirm with legal review" },
      { countryCode: c.code, featureKey: "live", enabled: true, ageRule: { min: 13 }, notes: "Placeholder - 18+ events stay 18+" },
      { countryCode: c.code, featureKey: "ads", enabled: true, ageRule: { min: 18 }, notes: "Ads never shown to minors" },
    ]),
  );
  await db.insert(categories).values(SEED_CATEGORIES.map((c, i) => ({ ...c, sortOrder: i })));
  log(`Seeded ${COUNTRIES.length} countries, ${SEED_CATEGORIES.length} categories and policies.`);

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const userIds = new Map<string, string>();
  for (const u of SEED_USERS) {
    const [row] = await db
      .insert(users)
      .values({
        email: u.email, passwordHash, birthDate: u.birthDate, country: u.country,
        platformRole: u.platformRole ?? "user", accountType: u.accountType ?? "personal", emailVerifiedAt: new Date(),
      })
      .returning({ id: users.id });
    userIds.set(u.key, row!.id);
    await db.insert(userProfiles).values({ userId: row!.id, handle: u.handle, displayName: u.displayName, bio: u.bio || null, interests: u.interests });
    await db.insert(consents).values([
      { userId: row!.id, kind: "terms", granted: true, documentVersion: "2026-11" },
      { userId: row!.id, kind: "privacy", granted: true, documentVersion: "2026-11" },
    ]);
  }
  log(`Seeded ${SEED_USERS.length} users (password: ${DEMO_PASSWORD}).`);

  const cats = await db.select().from(categories);
  for (const b of SEED_BUSINESSES) {
    const ownerId = userIds.get(b.owner)!;
    const [biz] = await db
      .insert(businesses)
      .values({
        ownerUserId: ownerId, name: b.name, slug: b.slug, tagline: b.tagline, description: b.description,
        categoryId: cats.find((c) => c.slug === b.category)?.id, country: b.country, websiteUrl: b.websiteUrl,
        verificationStatus: b.verification,
        timeZone: ({ AE: "Asia/Dubai", US: "America/New_York", GB: "Europe/London", PK: "Asia/Karachi", DE: "Europe/Berlin", IN: "Asia/Kolkata", BR: "America/Sao_Paulo" } as Record<string, string>)[b.country] ?? "UTC",
      })
      .returning({ id: businesses.id });
    await db.insert(businessMembers).values({ businessId: biz!.id, userId: ownerId, role: "owner", acceptedAt: new Date() });
    for (const m of b.members) {
      await db.insert(businessMembers).values({
        businessId: biz!.id, userId: userIds.get(m.user)!, role: m.role, invitedBy: ownerId, acceptedAt: new Date(),
      });
    }
    await db.insert(auditLogs).values({ actorId: ownerId, businessId: biz!.id, action: "business.created", targetType: "business", targetId: biz!.id, metadata: { source: "seed" } });
  }
  log(`Seeded ${SEED_BUSINESSES.length} businesses with team members.`);

  if (opts.mediaDir && opts.rootDir) {
    const videoIds = await seedContent(db, userIds, resolve(opts.rootDir, opts.mediaDir), log);
    const productIdByKey = await seedCatalog(db, videoIds, resolve(opts.rootDir, opts.mediaDir), log);
    await seedCompetitions(db, { userIds, videoIdByClip: videoIds, productIdByKey }, log);
    await seedFulfillment(db, log);
    await seedMessaging(db, userIds, log);
    await seedTrust(db, userIds, log);
    await seedX1(db, userIds, log);
    await seedX2(db, userIds, log);
    await seedX3(db, userIds, log);
    await seedX4(db, userIds, log);
    await seedX5(db, userIds, log);
  }
  await ensureDemoCompetitor(db, log);
}

/**
 * A fresh demo account that can enter every demo competition: an adult in GB (allowed by all of them), a verified email,
 * an account older than any minimum account age, following every business, and no entries yet.
 */
export const DEMO_COMPETITOR = {
  email: "compete@example.com", handle: "sam.competes", displayName: "Sam Rivera", birthDate: "1995-04-22", country: "GB",
  bio: "Here to enter every challenge going.", interests: ["food-drink", "fitness", "beauty", "fashion", "gaming"],
};

/** Adds the demo competitor if it isn't there yet. Safe to run against a database that already has data. */
export async function ensureDemoCompetitor(db: Db, log: (msg: string) => void = () => {}): Promise<void> {
  const u = DEMO_COMPETITOR;
  const [found] = await db.select({ id: users.id }).from(users).where(eq(users.email, u.email)).limit(1);
  if (found) {
    log(`Demo competitor ${u.email} already exists.`);
    return;
  }
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [row] = await db
    .insert(users)
    .values({ email: u.email, passwordHash: await hashPassword(DEMO_PASSWORD), birthDate: u.birthDate, country: u.country, platformRole: "user", emailVerifiedAt: monthAgo, createdAt: monthAgo })
    .returning({ id: users.id });
  await db.insert(userProfiles).values({ userId: row!.id, handle: u.handle, displayName: u.displayName, bio: u.bio, interests: u.interests });
  await db.insert(consents).values([
    { userId: row!.id, kind: "terms", granted: true, documentVersion: "2026-11" },
    { userId: row!.id, kind: "privacy", granted: true, documentVersion: "2026-11" },
  ]);
  // Some competitions require following the business.
  const bizRows = await db.select({ id: businesses.id }).from(businesses);
  for (const b of bizRows) await db.insert(businessFollows).values({ userId: row!.id, businessId: b.id }).onConflictDoNothing();
  log(`Added demo competitor ${u.email} (password: ${DEMO_PASSWORD}).`);
}

/** Deterministic pseudo-random so seeds are reproducible. */
function rng(seedValue: number) {
  let s = seedValue >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const SEED_COMMENTS = [
  "This looks incredible, saving for the weekend!",
  "Where can I find this? Do you ship to my country?",
  "The colours in this one are so good.",
  "Tried it last week, can confirm it's worth it.",
  "More of these please!",
  "Honest review appreciated. Thank you!",
  "How long did this take you?",
  "Just followed. Can't wait for the next one.",
];

async function seedContent(db: Db, userIds: Map<string, string>, mediaRoot: string, log: (m: string) => void): Promise<Map<string, string>> {
  const videoIdByClip = new Map<string, string>();
  const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), "../seed-media");
  if (!existsSync(srcDir)) {
    log("No seed-media directory found - skipping videos.");
    return videoIdByClip;
  }
  const bizRows = await db.select().from(businesses);
  const bizBySlug = new Map(bizRows.map((b) => [b.slug, b]));
  const userRows = await db.select({ id: users.id, country: users.country }).from(users);
  const countryOf = new Map(userRows.map((u) => [u.id, u.country]));
  mkdirSync(join(mediaRoot, "seed"), { recursive: true });

  const rand = rng(20261128);
  const consumers = ["sofia", "arjun", "maya", "noor", "ben", "chloe", "ayesha", "felix", "omar", "priya", "jake", "lena", "hamza", "layla"]
    .map((k) => userIds.get(k)!)
    .filter(Boolean);

  // Follows: each consumer follows 2-4 businesses (always including a business in their interest area when possible).
  for (const uid of consumers) {
    const picks = bizRows.filter(() => rand() < 0.55);
    for (const b of picks) await db.insert(businessFollows).values({ userId: uid, businessId: b.id }).onConflictDoNothing();
  }

  const today = new Date();
  let videoCount = 0;
  for (const clip of SEED_CLIPS) {
    const ownerId = userIds.get(clip.owner);
    if (!ownerId) continue;
    const biz = clip.business ? bizBySlug.get(clip.business) : undefined;
    const videoFile = join(srcDir, `${clip.file}.mp4`);
    const posterFile = join(srcDir, `${clip.file}.jpg`);
    if (!existsSync(videoFile)) continue;

    copyFileSync(videoFile, join(mediaRoot, "seed", `${clip.file}.mp4`));
    let posterId: string | null = null;
    if (existsSync(posterFile)) {
      copyFileSync(posterFile, join(mediaRoot, "seed", `${clip.file}.jpg`));
      const [poster] = await db.insert(mediaAssets).values({
        ownerUserId: ownerId, businessId: biz?.id ?? null, kind: "image", status: "ready", mimeType: "image/jpeg",
        declaredBytes: statSync(posterFile).size, byteSize: statSync(posterFile).size, provider: "local-disk",
        storageKey: `seed/${clip.file}.jpg`, width: 540, height: 960,
      }).returning({ id: mediaAssets.id });
      posterId = poster!.id;
    }
    const size = statSync(videoFile).size;
    const [asset] = await db.insert(mediaAssets).values({
      ownerUserId: ownerId, businessId: biz?.id ?? null, kind: "video", status: "ready", mimeType: "video/mp4",
      declaredBytes: size, byteSize: size, provider: "local-disk", storageKey: `seed/${clip.file}.mp4`,
      width: 540, height: 960, durationMs: clip.seconds * 1000, posterAssetId: posterId,
    }).returning({ id: mediaAssets.id });

    const publishedAt = new Date(today.getTime() - clip.ageHours * 3_600_000);
    const [video] = await db.insert(videos).values({
      ownerUserId: ownerId, businessId: biz?.id ?? null, mediaAssetId: asset!.id, caption: clip.caption,
      hashtags: extractHashtags(clip.caption), visibility: "public", status: "published", moderationStatus: "approved",
      isSponsored: clip.sponsored ?? false, country: biz?.country ?? countryOf.get(ownerId) ?? "US", publishedAt, createdAt: publishedAt,
    }).returning({ id: videos.id });
    const vid = video!.id;
    videoIdByClip.set(clip.file, vid);
    videoCount++;

    // Engagement from real seed accounts (counts stay consistent with rows).
    let likes = 0, saves = 0, commentsN = 0;
    for (const uid of consumers) {
      if (uid === ownerId) continue;
      if (rand() < 0.6) { await db.insert(videoLikes).values({ userId: uid, videoId: vid, createdAt: publishedAt }); likes++; }
      if (rand() < 0.25) { await db.insert(videoSaves).values({ userId: uid, videoId: vid, createdAt: publishedAt }); saves++; }
      if (rand() < 0.22) {
        await db.insert(comments).values({ videoId: vid, userId: uid, body: SEED_COMMENTS[Math.floor(rand() * SEED_COMMENTS.length)]!, createdAt: new Date(publishedAt.getTime() + rand() * 3_600_000 * Math.max(1, clip.ageHours - 1)) });
        commentsN++;
      }
    }

    // Synthetic anonymous view metrics per day since publishing (labelled as seed data in docs).
    let views = 0;
    const days = Math.max(1, Math.ceil(clip.ageHours / 24));
    for (let d = 0; d < days; d++) {
      const dayViews = Math.round(40 + rand() * 260 * (1 / (d + 1)));
      views += dayViews;
      const day = new Date(today.getTime() - d * 86_400_000).toISOString().slice(0, 10);
      await db.insert(videoMetricsDaily).values({
        videoId: vid, day, views: dayViews, uniqueViewers: Math.round(dayViews * 0.82), watchMs: Math.round(dayViews * (4200 + rand() * 2500)),
        completions: Math.round(dayViews * (0.35 + rand() * 0.3)), likes: d === 0 ? likes : 0, saves: d === 0 ? saves : 0, comments: d === 0 ? commentsN : 0,
      });
    }
    await db.update(videos).set({ likeCount: likes, saveCount: saves, commentCount: commentsN, viewCount: views }).where(eq(videos.id, vid));
  }
  log(`Seeded ${videoCount} videos with follows, likes, saves, comments and view metrics.`);
  return videoIdByClip;
}

async function seedCatalog(db: Db, videoIdByClip: Map<string, string>, mediaRoot: string, log: (m: string) => void): Promise<Map<string, string>> {
  const productIdByKey = new Map<string, string>();
  const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), "../seed-media");
  const bizRows = await db.select().from(businesses);
  const rand = rng(424242);
  const today = Date.now();
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  let count = 0;

  for (const sp of SEED_PRODUCTS) {
    const biz = bizRows.find((b) => b.slug === sp.business);
    if (!biz) continue;
    const exp = CURRENCY_EXPONENT[sp.currency] ?? 2;
    const minor = (n: number) => Math.round(n * 10 ** exp);
    const prices = sp.variants.map((v) => minor(v.price));
    const onSale = sp.variants.some((v) => v.compareAt !== undefined && v.compareAt > v.price);
    const [product] = await db.insert(products).values({
      businessId: biz.id, title: sp.title, description: sp.description, categoryId: biz.categoryId, currency: sp.currency, status: "active",
      checkoutUrl: `https://${(biz.websiteUrl ?? "https://shop.example").replace(/^https?:\/\//, "").replace(/\/$/, "")}/shop/${sp.key}`,
      shipsTo: sp.shipsTo ?? null, deliveryEstimate: sp.deliveryEstimate, returnsPolicy: sp.returnsPolicy,
      minPriceMinor: Math.min(...prices), maxPriceMinor: Math.max(...prices), onSale,
      createdAt: new Date(today - (60 + rand() * 30) * 86_400_000),
    }).returning({ id: products.id });
    const pid = product!.id;
    productIdByKey.set(sp.key, pid);
    await db.insert(productVariants).values(sp.variants.map((v, position) => ({
      productId: pid, businessId: biz.id, title: v.title, sku: v.sku, priceMinor: minor(v.price),
      compareAtMinor: v.compareAt !== undefined ? minor(v.compareAt) : null, inventory: v.inventory === undefined ? null : v.inventory,
      attributes: v.attributes ?? {}, position,
    })));

    const img = join(srcDir, `product-${sp.key}.jpg`);
    if (existsSync(img)) {
      copyFileSync(img, join(mediaRoot, "seed", `product-${sp.key}.jpg`));
      const size = statSync(img).size;
      const [asset] = await db.insert(mediaAssets).values({
        ownerUserId: biz.ownerUserId, businessId: biz.id, kind: "image", status: "ready", mimeType: "image/jpeg",
        declaredBytes: size, byteSize: size, provider: "local-disk", storageKey: `seed/product-${sp.key}.jpg`, width: 800, height: 800,
      }).returning({ id: mediaAssets.id });
      await db.insert(productImages).values({ productId: pid, mediaAssetId: asset!.id, position: 0 });
    }

    for (const [i, clip] of sp.taggedIn.entries()) {
      const vid = videoIdByClip.get(clip);
      if (vid) await db.insert(videoProducts).values({ videoId: vid, productId: pid, position: i }).onConflictDoNothing();
    }

    // 90 days of synthetic product metrics (demo only).
    const base = 8 + rand() * 30;
    const rows = Array.from({ length: 90 }, (_, d) => {
      const trend = 1 + (90 - d) / 90; // gently rising
      const weekend = [0, 6].includes(new Date(today - d * 86_400_000).getUTCDay()) ? 1.3 : 1;
      const views = Math.round(base * trend * weekend * (0.6 + rand() * 0.8));
      return { productId: pid, day: iso(today - d * 86_400_000), views, uniqueViewers: Math.round(views * 0.8), outboundClicks: Math.round(views * (0.04 + rand() * 0.08)), videoTaps: Math.round(views * (0.2 + rand() * 0.3)) };
    });
    await db.insert(productMetricsDaily).values(rows);
    count++;
  }

  // 90 days of synthetic profile views per business (demo only). Follow counts are real: all seed follows happened "today".
  const followRows = await db.select({ businessId: businessFollows.businessId }).from(businessFollows);
  const followerCounts = new Map<string, number>();
  for (const f of followRows) followerCounts.set(f.businessId, (followerCounts.get(f.businessId) ?? 0) + 1);
  for (const b of bizRows) {
    const base = 30 + rand() * 90;
    const rows = Array.from({ length: 90 }, (_, d) => {
      const trend = 1 + (90 - d) / 120;
      const weekend = [0, 6].includes(new Date(today - d * 86_400_000).getUTCDay()) ? 1.25 : 1;
      const views = Math.round(base * trend * weekend * (0.7 + rand() * 0.6));
      return { businessId: b.id, day: iso(today - d * 86_400_000), profileViews: views, uniqueProfileViewers: Math.round(views * 0.78), follows: d === 0 ? (followerCounts.get(b.id) ?? 0) : 0, unfollows: 0 };
    });
    await db.insert(businessMetricsDaily).values(rows);
  }
  log(`Seeded ${count} products with variants, images, video tags and 90 days of synthetic metrics.`);
  return productIdByKey;
}
