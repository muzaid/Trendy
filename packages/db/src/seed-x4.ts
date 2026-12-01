/**
 * Expansion X4 demo data: a business community with posts and a reply, and a challenge chain with one answer.
 * Achievements are computed from activity when viewed, so none are seeded. All fictional.
 */
import { and, eq } from "drizzle-orm";
import type { Db } from "./client";
import { businesses, chainLinks, challengeChains, communities, communityMembers, communityPosts, videos } from "./schema";

const H = 3_600_000;

export async function seedX4(db: Db, userIds: Map<string, string>, log: (m: string) => void) {
  const uid = (k: string) => userIds.get(k)!;
  const [saffron] = await db.select().from(businesses).where(eq(businesses.slug, "saffron-and-salt"));
  const [northwind] = await db.select().from(businesses).where(eq(businesses.slug, "northwind-outdoor"));
  const ago = (h: number) => new Date(Date.now() - h * H);

  const [cooks] = await db.insert(communities).values({
    businessId: saffron!.id, slug: "saffron-home-cooks", name: "Saffron Home Cooks", createdBy: uid("layla"),
    description: "Cook our recipes at home, share how it went, and swap tips with other Levantine food lovers.",
    rules: "1. Be kind and respectful.\n2. Stay on topic: cooking, recipes and our kitchen.\n3. No selling, spam or affiliate links.\n4. Don't share other people's personal information.",
  }).returning();
  await db.insert(communityMembers).values([
    { communityId: cooks!.id, userId: uid("noor"), role: "moderator", rulesAcceptedAt: ago(200), joinedAt: ago(200) },
    { communityId: cooks!.id, userId: uid("ben"), rulesAcceptedAt: ago(90), joinedAt: ago(90) },
    { communityId: cooks!.id, userId: uid("sofia"), rulesAcceptedAt: ago(30), joinedAt: ago(30) },
  ]);
  const [welcome] = await db.insert(communityPosts).values({ communityId: cooks!.id, authorUserId: uid("layla"), asBusiness: true, body: "Welcome! Our winter mezze recipes go up every Friday. Tell us what you cooked this week.", createdAt: ago(48) }).returning();
  const [q] = await db.insert(communityPosts).values({ communityId: cooks!.id, authorUserId: uid("ben"), body: "First try at the za'atar flatbread — dough was too sticky. More flour, or less water?", createdAt: ago(20) }).returning();
  await db.insert(communityPosts).values([
    { communityId: cooks!.id, authorUserId: uid("noor"), parentId: q!.id, body: "Less water, and oil your hands instead of adding flour. It firms up after a 10-minute rest.", createdAt: ago(18) },
    { communityId: cooks!.id, authorUserId: uid("sofia"), parentId: welcome!.id, body: "Made the muhammara last night. Extra pomegranate molasses was the move.", createdAt: ago(10) },
  ]);
  await db.insert(communities).values({
    businessId: northwind!.id, slug: "northwind-trail-crew", name: "Northwind Trail Crew", createdBy: uid("jake"),
    description: "Trip reports, gear questions and route ideas from people who hike in Northwind gear.",
    rules: "1. Be respectful.\n2. Leave no trace — no posts encouraging off-trail damage.\n3. No selling or spam links.",
  });

  const vid = async (k: string) => (await db.select({ id: videos.id }).from(videos).where(and(eq(videos.ownerUserId, uid(k)), eq(videos.status, "published"), eq(videos.visibility, "public"), eq(videos.moderationStatus, "approved"))).limit(1))[0]?.id;
  const root = await vid("noor");
  const answer = await vid("sofia");
  if (root && answer) {
    const [chain] = await db.insert(challengeChains).values({ rootVideoId: root, creatorUserId: uid("noor"), title: "Show us your weeknight mezze", description: "Film a mezze you can make in under 20 minutes, then pass the challenge on.", createdAt: ago(72) }).returning();
    await db.insert(chainLinks).values({ videoId: answer, chainId: chain!.id, parentVideoId: root, userId: uid("sofia"), depth: 1, createdAt: ago(40) });
  }
  log("X4: 2 communities (posts and replies), 1 challenge chain");
}
