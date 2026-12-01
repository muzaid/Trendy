/**
 * Expansion X4 — Challenge Chains and Business Communities.
 * Chains: a video plus the response videos linked to it (lineage), with opt-in invitations and daily limits.
 * Communities: business-run spaces with published rules, moderators, anti-spam limits and reporting.
 */
import {
  businessFollows, businessMembers, businesses, chainInvitations, chainLinks, challengeChains, communities, communityMembers, communityPosts,
  competitions, userProfiles, videos,
} from "@vybe/db";
import {
  chainInviteCheck, chainInviteSchema, chainPrizeNote, chainSettingsSchema, CHAIN_LIMITS, communityPatchSchema, communityPostSchema, communitySchema,
  createChainSchema, joinCommunitySchema, memberActionSchema, moderatePostSchema, postCheck, respondChainSchema, slugify, COMMUNITY_LIMITS,
  type ChainInviteSetting,
} from "@vybe/domain";
import { and, asc, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../lib/audit";
import { conflict, forbidden, invalid, notFound } from "../lib/errors";
import { requireFlag } from "../lib/flags";
import { notify } from "../lib/notify";
import { requireBusinessAccess, requireUser, type SessionUser } from "../lib/session";
import type { ModulePlugin } from "./types";
import { hydrate, publicEligibility, videoSelect } from "./videos/query";

const idParam = z.object({ id: z.string().uuid() });
const DAY = 86_400_000;
const HOUR = 3_600_000;

export const communityRoutes: ModulePlugin = async (app, { db }) => {
  // ═════════════ Challenge Chains ═════════════

  /** A video the viewer owns and that's live and public — the only kind that can start or join a chain. */
  async function ownLiveVideo(user: SessionUser, videoId: string) {
    const [v] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!v || v.ownerUserId !== user.id) throw notFound("Video");
    if (v.status !== "published" || v.visibility !== "public" || v.moderationStatus !== "approved") throw conflict("Only your published, public videos can be part of a chain.");
    return v;
  }
  async function chainOf(id: string) {
    const [c] = await db.select().from(challengeChains).where(eq(challengeChains.id, id)).limit(1);
    if (!c) throw notFound("Chain");
    return c;
  }
  async function linkedCompetition(competitionId: string | null) {
    if (!competitionId) return null;
    const [c] = await db.select({ id: competitions.id, title: competitions.title, status: competitions.status }).from(competitions).where(eq(competitions.id, competitionId));
    return c ?? null;
  }

  // A switched-off feature behaves as if it doesn't exist, reads included (kill switch).
  app.addHook("preHandler", async (req) => {
    const url = req.routeOptions.url ?? "";
    if (/\/(chains|chain-invitations|me\/chain-settings)|\/videos\/:id\/chain$/.test(url)) await requireFlag(db, "challenge_chains", req.user ?? null);
    else if (/\/(communities|community-posts)/.test(url)) await requireFlag(db, "communities", req.user ?? null);
  });

  app.post("/chains", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["chains"], body: createChainSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "challenge_chains", req.user);
    const v = await ownLiveVideo(user, req.body.videoId);
    const [asLink] = await db.select({ id: chainLinks.videoId }).from(chainLinks).where(eq(chainLinks.videoId, v.id));
    if (asLink) throw conflict("This video is already a response in another chain.");
    if (req.body.competitionId) {
      const comp = await linkedCompetition(req.body.competitionId);
      if (!comp || !["scheduled", "active"].includes(comp.status)) throw invalid("Link a competition that's open or about to open.", [{ path: "competitionId", message: "Not open" }]);
    }
    const [c] = await db.insert(challengeChains).values({ rootVideoId: v.id, creatorUserId: user.id, title: req.body.title, description: req.body.description, competitionId: req.body.competitionId })
      .onConflictDoNothing().returning();
    if (!c) throw conflict("This video already started a chain.");
    return reply.status(201).send({ id: c.id });
  });

  app.get("/chains", { schema: { tags: ["chains"], querystring: z.object({ sort: z.enum(["new", "popular"]).default("popular") }) } }, async (req) => {
    const responses = sql<number>`(select count(*)::int from chain_links cl where cl.chain_id = "challenge_chains"."id")`;
    const rows = await db.select({ c: challengeChains, p: userProfiles, responses }).from(challengeChains)
      .innerJoin(userProfiles, eq(userProfiles.userId, challengeChains.creatorUserId))
      .innerJoin(videos, eq(videos.id, challengeChains.rootVideoId))
      .where(and(eq(challengeChains.status, "active"), eq(videos.status, "published"), eq(videos.visibility, "public"), eq(videos.moderationStatus, "approved")))
      .orderBy(req.query.sort === "new" ? desc(challengeChains.createdAt) : desc(responses), desc(challengeChains.createdAt)).limit(40);
    const roots = rows.length ? await hydrate(db, req.user, await videoSelect(db).where(and(inArray(videos.id, rows.map((r) => r.c.rootVideoId)), publicEligibility(req.user, req.user?.country ?? null)))) : [];
    return {
      data: rows.filter((r) => roots.some((v) => v.id === r.c.rootVideoId)).map(({ c, p, responses: n }) => ({
        id: c.id, title: c.title, description: c.description, responses: n, createdAt: c.createdAt,
        creator: { handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl }, root: roots.find((v) => v.id === c.rootVideoId)!,
      })),
    };
  });

  app.get("/chains/:id", { schema: { tags: ["chains"], params: idParam } }, async (req) => {
    const c = await chainOf(req.params.id);
    const links = await db.select({ l: chainLinks, p: userProfiles }).from(chainLinks).innerJoin(userProfiles, eq(userProfiles.userId, chainLinks.userId))
      .where(eq(chainLinks.chainId, c.id)).orderBy(asc(chainLinks.createdAt)).limit(300);
    const ids = [c.rootVideoId, ...links.map((l) => l.l.videoId)];
    // Only videos the viewer may see; hidden ones keep their place in the lineage as "unavailable".
    const vids = await hydrate(db, req.user, await videoSelect(db).where(and(inArray(videos.id, ids), publicEligibility(req.user, req.user?.country ?? null))));
    const root = vids.find((v) => v.id === c.rootVideoId);
    if (!root) throw notFound("Chain");
    const [creator] = await db.select().from(userProfiles).where(eq(userProfiles.userId, c.creatorUserId));
    const comp = await linkedCompetition(c.competitionId);
    let viewer: Record<string, unknown> | null = null;
    if (req.user) {
      const mine = links.filter((l) => l.l.userId === req.user!.id).length;
      const [inv] = await db.select().from(chainInvitations).where(and(eq(chainInvitations.chainId, c.id), eq(chainInvitations.toUserId, req.user.id)));
      viewer = { isCreator: c.creatorUserId === req.user.id, myResponses: mine, canRespond: c.status === "active" && mine < CHAIN_LIMITS.responsesPerUserPerChain, invitation: inv ? { id: inv.id, status: inv.status } : null };
    }
    return {
      chain: {
        id: c.id, title: c.title, description: c.description, status: c.status, createdAt: c.createdAt,
        creator: creator ? { handle: creator.handle, displayName: creator.displayName, avatarUrl: creator.avatarUrl } : null,
        competition: comp, prizeNote: chainPrizeNote(comp), participants: new Set(links.map((l) => l.l.userId)).size, responses: links.length,
      },
      root,
      responses: links.map(({ l, p }) => ({
        videoId: l.videoId, parentVideoId: l.parentVideoId, depth: l.depth, at: l.createdAt,
        author: { handle: p.handle, displayName: p.displayName, avatarUrl: p.avatarUrl }, video: vids.find((v) => v.id === l.videoId) ?? null,
      })),
      viewer, limits: CHAIN_LIMITS,
    };
  });

  /** Which chain (if any) a video belongs to — shown on the video page. */
  app.get("/videos/:id/chain", { schema: { tags: ["chains"], params: idParam } }, async (req) => {
    const [asRoot] = await db.select().from(challengeChains).where(eq(challengeChains.rootVideoId, req.params.id));
    if (asRoot) return { chain: { id: asRoot.id, title: asRoot.title, role: "start" } };
    const [asLink] = await db.select({ l: chainLinks, c: challengeChains }).from(chainLinks).innerJoin(challengeChains, eq(challengeChains.id, chainLinks.chainId)).where(eq(chainLinks.videoId, req.params.id));
    return { chain: asLink ? { id: asLink.c.id, title: asLink.c.title, role: "response", depth: asLink.l.depth } : null };
  });

  app.post("/chains/:id/respond", { config: { rateLimit: { max: 10, timeWindow: "1 hour" } }, schema: { tags: ["chains"], params: idParam, body: respondChainSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "challenge_chains", req.user);
    const c = await chainOf(req.params.id);
    if (c.status !== "active") throw conflict("This chain is closed.");
    const v = await ownLiveVideo(user, req.body.videoId);
    if (v.id === c.rootVideoId) throw conflict("That's the chain's first video.");
    const parentId = req.body.parentVideoId ?? c.rootVideoId;
    const out = await db.transaction(async (tx) => {
      await tx.execute(sql`select id from ${challengeChains} where id = ${c.id} for update`);
      let depth = 1;
      if (parentId !== c.rootVideoId) {
        const [parent] = await tx.select().from(chainLinks).where(and(eq(chainLinks.videoId, parentId), eq(chainLinks.chainId, c.id)));
        if (!parent) throw invalid("Respond to a video in this chain.", [{ path: "parentVideoId", message: "Not in this chain" }]);
        depth = parent.depth + 1;
      }
      if (depth > CHAIN_LIMITS.maxDepth) throw conflict(`Chains go ${CHAIN_LIMITS.maxDepth} responses deep at most. Respond to an earlier video.`);
      const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(chainLinks).where(and(eq(chainLinks.chainId, c.id), eq(chainLinks.userId, user.id)));
      if (n >= CHAIN_LIMITS.responsesPerUserPerChain) throw conflict(`You can add up to ${CHAIN_LIMITS.responsesPerUserPerChain} responses to a chain.`);
      const [asRoot] = await tx.select({ id: challengeChains.id }).from(challengeChains).where(eq(challengeChains.rootVideoId, v.id));
      if (asRoot) throw conflict("This video started its own chain.");
      const [row] = await tx.insert(chainLinks).values({ videoId: v.id, chainId: c.id, parentVideoId: parentId, userId: user.id, depth }).onConflictDoNothing().returning();
      if (!row) throw conflict("This video is already in a chain.");
      await tx.update(chainInvitations).set({ status: "accepted", respondedAt: new Date() }).where(and(eq(chainInvitations.chainId, c.id), eq(chainInvitations.toUserId, user.id), eq(chainInvitations.status, "pending")));
      return row;
    });
    const [parentVideo] = await db.select({ owner: videos.ownerUserId }).from(videos).where(eq(videos.id, parentId));
    const tellIds = [...new Set([c.creatorUserId, parentVideo?.owner].filter((x): x is string => !!x && x !== user.id))];
    await notify(db, tellIds, { type: "social.chain_response", title: `New response in “${c.title}”`, link: `/chains/${c.id}`, dedupeKey: `chain:${c.id}:${out.videoId}` });
    return reply.status(201).send({ depth: out.depth });
  });

  app.post("/chains/:id/close", { schema: { tags: ["chains"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const c = await chainOf(req.params.id);
    if (c.creatorUserId !== user.id) throw notFound("Chain");
    await db.update(challengeChains).set({ status: "closed" }).where(eq(challengeChains.id, c.id));
    return { status: "closed" };
  });

  app.post("/chains/:id/invite", { config: { rateLimit: { max: 20, timeWindow: "1 hour" } }, schema: { tags: ["chains"], params: idParam, body: chainInviteSchema } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "challenge_chains", req.user);
    const c = await chainOf(req.params.id);
    if (c.status !== "active") throw conflict("This chain is closed.");
    const [p] = await db.select().from(userProfiles).where(sql`lower(${userProfiles.handle}) = ${req.body.handle.replace(/^@/, "").toLowerCase()}`);
    if (!p) throw notFound("Person");
    const since = new Date(Date.now() - DAY);
    const [[{ n: sentToday } = { n: 0 }], [existing], [responded], follows] = await Promise.all([
      db.select({ n: sql<number>`count(*)::int` }).from(chainInvitations).where(and(eq(chainInvitations.fromUserId, user.id), gte(chainInvitations.createdAt, since))),
      db.select({ id: chainInvitations.id }).from(chainInvitations).where(and(eq(chainInvitations.chainId, c.id), eq(chainInvitations.toUserId, p.userId))),
      db.select({ id: chainLinks.videoId }).from(chainLinks).where(and(eq(chainLinks.chainId, c.id), eq(chainLinks.userId, p.userId))).limit(1),
      db.select({ id: businessFollows.businessId }).from(businessFollows).innerJoin(businessMembers, eq(businessMembers.businessId, businessFollows.businessId))
        .where(and(eq(businessFollows.userId, p.userId), eq(businessMembers.userId, user.id), eq(businessMembers.status, "active"))).limit(1),
    ]);
    const check = chainInviteCheck({
      setting: p.chainInvites as ChainInviteSetting, senderIsFollowedBusinessTeam: follows.length > 0, sentToday, alreadyInvited: !!existing,
      isSelf: p.userId === user.id, alreadyResponded: !!responded || p.userId === c.creatorUserId,
    });
    if (!check.ok) throw conflict(check.message);
    const [inv] = await db.insert(chainInvitations).values({ chainId: c.id, fromUserId: user.id, toUserId: p.userId }).onConflictDoNothing().returning();
    if (!inv) throw conflict("You've already invited this person to this chain.");
    const [me] = await db.select().from(userProfiles).where(eq(userProfiles.userId, user.id));
    await notify(db, [p.userId], { type: "social.chain_invite", title: `${me?.displayName ?? "Someone"} invited you to a challenge`, body: c.title, link: `/chains/${c.id}`, dedupeKey: `chain-invite:${inv.id}` });
    return reply.status(201).send({ id: inv.id, invitesLeftToday: CHAIN_LIMITS.invitesPerDay - sentToday - 1 });
  });

  app.get("/me/chain-invitations", { schema: { tags: ["chains"] } }, async (req) => {
    const user = requireUser(req);
    const rows = await db.select({ i: chainInvitations, c: challengeChains, p: userProfiles }).from(chainInvitations)
      .innerJoin(challengeChains, eq(challengeChains.id, chainInvitations.chainId)).innerJoin(userProfiles, eq(userProfiles.userId, chainInvitations.fromUserId))
      .where(and(eq(chainInvitations.toUserId, user.id), eq(chainInvitations.status, "pending"), eq(challengeChains.status, "active"))).orderBy(desc(chainInvitations.createdAt)).limit(50);
    const [profile] = await db.select({ chainInvites: userProfiles.chainInvites }).from(userProfiles).where(eq(userProfiles.userId, user.id));
    return { data: rows.map(({ i, c, p }) => ({ id: i.id, at: i.createdAt, chain: { id: c.id, title: c.title }, from: { handle: p.handle, displayName: p.displayName } })), setting: profile?.chainInvites ?? "everyone" };
  });

  app.post("/chain-invitations/:id/decline", { schema: { tags: ["chains"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [i] = await db.update(chainInvitations).set({ status: "declined", respondedAt: new Date() })
      .where(and(eq(chainInvitations.id, req.params.id), eq(chainInvitations.toUserId, user.id), eq(chainInvitations.status, "pending"))).returning();
    if (!i) throw notFound("Invitation");
    return { status: "declined" };
  });

  app.put("/me/chain-settings", { schema: { tags: ["chains"], body: chainSettingsSchema } }, async (req) => {
    const user = requireUser(req);
    await db.update(userProfiles).set({ chainInvites: req.body.invites }).where(eq(userProfiles.userId, user.id));
    return { invites: req.body.invites };
  });

  // ═════════════ Business Communities ═════════════

  async function communityBy(idOrSlug: string) {
    const isId = /^[0-9a-f-]{36}$/.test(idOrSlug);
    const [row] = await db.select({ c: communities, b: businesses }).from(communities).innerJoin(businesses, eq(businesses.id, communities.businessId))
      .where(isId ? eq(communities.id, idOrSlug) : eq(communities.slug, idOrSlug)).limit(1);
    if (!row || row.b.status !== "active") throw notFound("Community");
    return row;
  }
  /** The viewer's standing in a community: team members of the business always moderate. */
  async function standing(communityId: string, businessId: string, userId: string | undefined) {
    if (!userId) return { member: null, team: false, moderator: false };
    const [[member], [team]] = await Promise.all([
      db.select().from(communityMembers).where(and(eq(communityMembers.communityId, communityId), eq(communityMembers.userId, userId))),
      db.select({ id: businessMembers.id }).from(businessMembers).where(and(eq(businessMembers.businessId, businessId), eq(businessMembers.userId, userId), eq(businessMembers.status, "active"))),
    ]);
    const banned = !!member?.bannedAt;
    return { member: member && !banned ? member : null, banned, team: !!team, moderator: !!team || (member?.role === "moderator" && !banned) };
  }
  const memberCount = sql<number>`(select count(*)::int from community_members m where m.community_id = "communities"."id" and m.banned_at is null)`;

  app.post("/businesses/:id/communities", { schema: { tags: ["communities"], params: idParam, body: communitySchema } }, async (req, reply) => {
    await requireFlag(db, "communities", req.user);
    const access = await requireBusinessAccess(db, req, req.params.id, "business.profile.edit");
    if (access.business.status !== "active") throw forbidden("Your business must be active to host a community.");
    const base = slugify(req.body.name) || "community";
    let created;
    for (let i = 0; i < 5 && !created; i++) {
      const slug = i === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
      [created] = await db.insert(communities).values({ businessId: access.businessId, slug, name: req.body.name, description: req.body.description, rules: req.body.rules, createdBy: req.user!.id }).onConflictDoNothing().returning();
    }
    if (!created) throw conflict("Couldn't create the community. Try another name.");
    await audit(db, req, { action: "community.created", targetType: "community", targetId: created.id, businessId: access.businessId });
    return reply.status(201).send({ id: created.id, slug: created.slug });
  });

  app.patch("/communities/:id", { schema: { tags: ["communities"], params: idParam, body: communityPatchSchema } }, async (req) => {
    const { c } = await communityBy(req.params.id);
    await requireBusinessAccess(db, req, c.businessId, "business.profile.edit");
    const [u] = await db.update(communities).set(req.body).where(eq(communities.id, c.id)).returning();
    await audit(db, req, { action: "community.updated", targetType: "community", targetId: c.id, businessId: c.businessId, metadata: { fields: Object.keys(req.body) } });
    return { id: u!.id, slug: u!.slug, status: u!.status };
  });

  app.get("/businesses/:id/communities", { schema: { tags: ["communities"], params: idParam } }, async (req) => {
    const rows = await db.select({ c: communities, members: memberCount }).from(communities).where(eq(communities.businessId, req.params.id)).orderBy(asc(communities.createdAt));
    const team = req.user ? await requireBusinessAccess(db, req, req.params.id).then(() => true).catch(() => false) : false;
    return { data: rows.filter((r) => team || r.c.status === "active").map(({ c, members }) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, status: c.status, members })) };
  });

  app.get("/communities", { schema: { tags: ["communities"], querystring: z.object({ q: z.string().trim().max(60).optional(), mine: z.coerce.boolean().optional() }) } }, async (req) => {
    const like = req.query.q ? `%${req.query.q.replace(/[%_\\]/g, (m) => `\\${m}`)}%` : null;
    const mineIds = req.query.mine && req.user ? (await db.select({ id: communityMembers.communityId }).from(communityMembers).where(and(eq(communityMembers.userId, req.user.id), isNull(communityMembers.bannedAt)))).map((r) => r.id) : null;
    if (mineIds && !mineIds.length) return { data: [] };
    const rows = await db.select({ c: communities, b: businesses, members: memberCount }).from(communities).innerJoin(businesses, eq(businesses.id, communities.businessId))
      .where(and(eq(communities.status, "active"), eq(businesses.status, "active"), like ? sql`(${communities.name} ilike ${like} or ${businesses.name} ilike ${like})` : undefined, mineIds ? inArray(communities.id, mineIds) : undefined))
      .orderBy(desc(memberCount), asc(communities.name)).limit(60);
    return { data: rows.map(({ c, b, members }) => ({ id: c.id, slug: c.slug, name: c.name, description: c.description, members, business: { name: b.name, slug: b.slug, logoUrl: b.logoUrl, verified: b.verificationStatus === "verified" } })) };
  });

  app.get("/communities/:slug", { schema: { tags: ["communities"], params: z.object({ slug: z.string().min(1).max(80) }) } }, async (req) => {
    const { c, b } = await communityBy(req.params.slug);
    const st = await standing(c.id, c.businessId, req.user?.id);
    if (c.status !== "active" && !st.team) throw notFound("Community");
    const [{ n: members } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(communityMembers).where(and(eq(communityMembers.communityId, c.id), isNull(communityMembers.bannedAt)));
    return {
      community: { id: c.id, slug: c.slug, name: c.name, description: c.description, rules: c.rules, status: c.status, members, createdAt: c.createdAt },
      business: { id: b.id, name: b.name, slug: b.slug, logoUrl: b.logoUrl, verified: b.verificationStatus === "verified" },
      viewer: req.user ? {
        joined: !!st.member, banned: !!st.banned, role: st.team ? "team" : st.member?.role ?? null, canModerate: st.moderator, canPostAsBusiness: st.team,
        mutedUntil: st.member?.mutedUntil && st.member.mutedUntil > new Date() ? st.member.mutedUntil : null,
      } : null,
      limits: COMMUNITY_LIMITS,
    };
  });

  app.post("/communities/:id/join", { schema: { tags: ["communities"], params: idParam, body: joinCommunitySchema } }, async (req) => {
    const user = requireUser(req);
    await requireFlag(db, "communities", req.user);
    const { c } = await communityBy(req.params.id);
    if (c.status !== "active") throw conflict("This community is archived.");
    const [existing] = await db.select().from(communityMembers).where(and(eq(communityMembers.communityId, c.id), eq(communityMembers.userId, user.id)));
    if (existing?.bannedAt) throw forbidden("You've been removed from this community.");
    if (existing) return { joined: true };
    await db.insert(communityMembers).values({ communityId: c.id, userId: user.id, rulesAcceptedAt: new Date() }).onConflictDoNothing();
    return { joined: true };
  });

  app.post("/communities/:id/leave", { schema: { tags: ["communities"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const { c } = await communityBy(req.params.id);
    // Banned members stay recorded so they can't rejoin.
    await db.delete(communityMembers).where(and(eq(communityMembers.communityId, c.id), eq(communityMembers.userId, user.id), isNull(communityMembers.bannedAt)));
    return { joined: false };
  });

  function postDto(p: typeof communityPosts.$inferSelect, author: { handle: string; displayName: string; avatarUrl: string | null } | undefined, business: { name: string; logoUrl: string | null }, viewerId: string | undefined, canModerate: boolean) {
    const visible = p.status === "visible";
    return {
      id: p.id, parentId: p.parentId, status: p.status, createdAt: p.createdAt, asBusiness: p.asBusiness,
      body: visible || canModerate ? p.body : null,
      moderationReason: !visible && (canModerate || p.authorUserId === viewerId) ? p.moderationReason : null,
      author: p.asBusiness ? { handle: null, displayName: business.name, avatarUrl: business.logoUrl } : author ?? null,
      isMine: p.authorUserId === viewerId,
    };
  }

  app.get("/communities/:id/posts", { schema: { tags: ["communities"], params: idParam, querystring: z.object({ before: z.string().datetime({ offset: true }).optional(), postId: z.string().uuid().optional() }) } }, async (req) => {
    const { c, b } = await communityBy(req.params.id);
    const st = await standing(c.id, c.businessId, req.user?.id);
    if (c.status !== "active" && !st.team) throw notFound("Community");
    // Moderators also see hidden posts (marked); everyone else sees only visible ones (and their own hidden posts).
    const vis = st.moderator ? undefined : or(eq(communityPosts.status, "visible"), req.user ? eq(communityPosts.authorUserId, req.user.id) : sql`false`);
    const tops = await db.select().from(communityPosts)
      .where(and(eq(communityPosts.communityId, c.id), isNull(communityPosts.parentId), vis, req.query.postId ? eq(communityPosts.id, req.query.postId) : undefined, req.query.before ? lt(communityPosts.createdAt, new Date(req.query.before)) : undefined))
      .orderBy(desc(communityPosts.createdAt)).limit(20);
    const replies = tops.length ? await db.select().from(communityPosts).where(and(inArray(communityPosts.parentId, tops.map((t) => t.id)), vis)).orderBy(asc(communityPosts.createdAt)).limit(500) : [];
    const authorIds = [...new Set([...tops, ...replies].map((p) => p.authorUserId))];
    const profiles = authorIds.length ? await db.select({ id: userProfiles.userId, handle: userProfiles.handle, displayName: userProfiles.displayName, avatarUrl: userProfiles.avatarUrl }).from(userProfiles).where(inArray(userProfiles.userId, authorIds)) : [];
    const biz = { name: b.name, logoUrl: b.logoUrl };
    return {
      data: tops.map((t) => ({
        ...postDto(t, profiles.find((p) => p.id === t.authorUserId), biz, req.user?.id, st.moderator),
        replies: replies.filter((r) => r.parentId === t.id).map((r) => postDto(r, profiles.find((p) => p.id === r.authorUserId), biz, req.user?.id, st.moderator)),
      })),
      nextBefore: tops.length === 20 ? tops[19]!.createdAt.toISOString() : null,
    };
  });

  app.post("/communities/:id/posts", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } }, schema: { tags: ["communities"], params: idParam, body: communityPostSchema.extend({ asBusiness: z.boolean().default(false) }) } }, async (req, reply) => {
    const user = requireUser(req);
    await requireFlag(db, "communities", req.user);
    const { c } = await communityBy(req.params.id);
    if (c.status !== "active") throw conflict("This community is archived.");
    const st = await standing(c.id, c.businessId, user.id);
    if (st.banned) throw forbidden("You've been removed from this community.");
    if (!st.member && !st.team) throw forbidden("Join the community (and accept its rules) to post.");
    if (req.body.asBusiness && !st.team) throw forbidden("Only the business's team can post as the business.");
    if (req.body.parentId) {
      const [parent] = await db.select().from(communityPosts).where(and(eq(communityPosts.id, req.body.parentId), eq(communityPosts.communityId, c.id)));
      if (!parent || parent.parentId || parent.status !== "visible") throw invalid("Reply to a visible post in this community.", [{ path: "parentId", message: "Not found" }]);
    }
    const now = Date.now();
    const [[{ n: posts10 } = { n: 0 }], [{ n: replies1h } = { n: 0 }]] = await Promise.all([
      db.select({ n: sql<number>`count(*)::int` }).from(communityPosts).where(and(eq(communityPosts.communityId, c.id), eq(communityPosts.authorUserId, user.id), isNull(communityPosts.parentId), gte(communityPosts.createdAt, new Date(now - 10 * 60_000)))),
      db.select({ n: sql<number>`count(*)::int` }).from(communityPosts).where(and(eq(communityPosts.communityId, c.id), eq(communityPosts.authorUserId, user.id), sql`${communityPosts.parentId} is not null`, gte(communityPosts.createdAt, new Date(now - HOUR)))),
    ]);
    const check = postCheck({
      body: req.body.body, isReply: !!req.body.parentId, recentPosts10m: posts10, recentReplies1h: replies1h,
      memberForHours: st.member ? (now - st.member.joinedAt.getTime()) / HOUR : Infinity, isModerator: st.moderator,
      muted: !!(st.member?.mutedUntil && st.member.mutedUntil.getTime() > now),
    });
    if (!check.ok) throw check.code === "community.rate" ? conflict(check.message) : invalid(check.message, [{ path: "body", message: check.message }]);
    const [p] = await db.insert(communityPosts).values({ communityId: c.id, authorUserId: user.id, parentId: req.body.parentId ?? null, body: req.body.body, asBusiness: req.body.asBusiness }).returning();
    if (req.body.parentId) {
      const [parent] = await db.select({ author: communityPosts.authorUserId }).from(communityPosts).where(eq(communityPosts.id, req.body.parentId));
      if (parent && parent.author !== user.id) await notify(db, [parent.author], { type: "social.community_reply", title: `New reply in ${c.name}`, body: req.body.body.slice(0, 120), link: `/communities/${c.slug}?post=${req.body.parentId}`, dedupeKey: `community-reply:${p!.id}` });
    }
    return reply.status(201).send({ id: p!.id });
  });

  app.post("/community-posts/:id/delete", { schema: { tags: ["communities"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const [p] = await db.update(communityPosts).set({ status: "removed", moderationReason: "Deleted by the author" })
      .where(and(eq(communityPosts.id, req.params.id), eq(communityPosts.authorUserId, user.id), eq(communityPosts.status, "visible"))).returning();
    if (!p) throw notFound("Post");
    return { status: "removed" };
  });

  app.post("/community-posts/:id/moderate", { schema: { tags: ["communities"], params: idParam, body: moderatePostSchema } }, async (req) => {
    const user = requireUser(req);
    const [p] = await db.select({ p: communityPosts, c: communities }).from(communityPosts).innerJoin(communities, eq(communities.id, communityPosts.communityId)).where(eq(communityPosts.id, req.params.id));
    if (!p) throw notFound("Post");
    const st = await standing(p.c.id, p.c.businessId, user.id);
    if (!st.moderator) throw forbidden("Only this community's moderators can do that.");
    if (p.p.moderationReason === "Removed by VYBE Trust & Safety" && req.body.action === "restore") throw forbidden("VYBE removed this post. The author can appeal to VYBE.");
    const to = req.body.action === "restore" ? "visible" : req.body.action === "hide" ? "hidden" : "removed";
    await db.update(communityPosts).set({ status: to, moderationReason: to === "visible" ? null : req.body.reason, moderatedBy: user.id }).where(eq(communityPosts.id, p.p.id));
    await audit(db, req, { action: `community.post_${req.body.action}`, targetType: "community_post", targetId: p.p.id, businessId: p.c.businessId, metadata: { reason: req.body.reason } });
    if (p.p.authorUserId !== user.id && to !== "visible") await notify(db, [p.p.authorUserId], { type: "social.community_moderation", title: `A moderator ${to === "hidden" ? "hid" : "removed"} your post in ${p.c.name}`, body: `Reason: ${req.body.reason}`, link: `/communities/${p.c.slug}`, dedupeKey: `community-mod:${p.p.id}:${to}` });
    return { status: to };
  });

  app.get("/communities/:id/members", { schema: { tags: ["communities"], params: idParam } }, async (req) => {
    const user = requireUser(req);
    const { c } = await communityBy(req.params.id);
    const st = await standing(c.id, c.businessId, user.id);
    if (!st.moderator) throw forbidden("Only moderators can see the member list.");
    const rows = await db.select({ m: communityMembers, p: userProfiles }).from(communityMembers).innerJoin(userProfiles, eq(userProfiles.userId, communityMembers.userId))
      .where(eq(communityMembers.communityId, c.id)).orderBy(desc(communityMembers.joinedAt)).limit(500);
    return { data: rows.map(({ m, p }) => ({ userId: m.userId, handle: p.handle, displayName: p.displayName, role: m.role, joinedAt: m.joinedAt, mutedUntil: m.mutedUntil, banned: !!m.bannedAt })), canManageRoles: st.team };
  });

  app.post("/communities/:id/members/:userId", { schema: { tags: ["communities"], params: z.object({ id: z.string().uuid(), userId: z.string().uuid() }), body: memberActionSchema } }, async (req) => {
    const user = requireUser(req);
    const { c } = await communityBy(req.params.id);
    const st = await standing(c.id, c.businessId, user.id);
    if (!st.moderator) throw forbidden("Only moderators can do that.");
    const a = req.body.action;
    if ((a === "make_moderator" || a === "make_member" || a === "ban") && !st.team) throw forbidden("Only the business's team can change roles or ban members.");
    const [target] = await db.select().from(communityMembers).where(and(eq(communityMembers.communityId, c.id), eq(communityMembers.userId, req.params.userId)));
    if (!target) throw notFound("Member");
    if (target.role === "moderator" && !st.team) throw forbidden("Moderators can't mute other moderators.");
    const patch: Partial<typeof communityMembers.$inferInsert> =
      a === "make_moderator" ? { role: "moderator" } : a === "make_member" ? { role: "member" } : a === "mute" ? { mutedUntil: new Date(Date.now() + (req.body.hours ?? 24) * HOUR) }
      : a === "unmute" ? { mutedUntil: null } : { bannedAt: new Date(), role: "member" };
    await db.update(communityMembers).set(patch).where(and(eq(communityMembers.communityId, c.id), eq(communityMembers.userId, req.params.userId)));
    await audit(db, req, { action: `community.member_${a}`, targetType: "user", targetId: req.params.userId, businessId: c.businessId, metadata: { communityId: c.id, hours: req.body.hours ?? null, reason: req.body.reason } });
    return { ok: true };
  });

};
