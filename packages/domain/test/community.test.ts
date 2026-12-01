import { describe, expect, it } from "vitest";
import {
  chainInviteCheck, competitionDraftSchema, countLinks, earnedAchievements, hybridScore, judgingConfigSchema, objectiveScore, postCheck, rankEntries,
  reputation, tieRuleText, voteIntegrity, voterCheck,
} from "../src";

const now = new Date("2026-12-01T12:00:00Z");
const days = (n: number) => new Date(now.getTime() - n * 86_400_000);

describe("X4 competition formats", () => {
  it("judging config fills defaults, so older competitions keep working", () => {
    expect(judgingConfigSchema.parse({})).toEqual({
      voting: { dailyCap: 5, minAccountAgeDays: 7 }, weights: { jury: 70, votes: 30 },
      objective: { metricLabel: "", unit: "", direction: "higher", evidenceHelp: "" }, panelOnly: false,
    });
    expect(competitionDraftSchema.shape.judgingConfig.parse(undefined).weights.jury).toBe(70);
  });

  it("hybrid score scales votes against the most-voted entry", () => {
    expect(hybridScore(90, 1, 3, { jury: 70, votes: 30 })).toBe(73);
    expect(hybridScore(70, 3, 3, { jury: 70, votes: 30 })).toBe(79);
    expect(hybridScore(80, 0, 0, { jury: 70, votes: 30 })).toBe(56);
  });

  it("ties follow the published rule: higher jury score, then earliest submission", () => {
    const t = new Date("2026-11-01T00:00:00Z");
    const ranked = rankEntries([
      { entryId: "a", userId: "u1", score: 70, tiebreak: 60, submittedAt: t },
      { entryId: "b", userId: "u2", score: 70, tiebreak: 80, submittedAt: new Date(t.getTime() + 1000) },
      { entryId: "c", userId: "u3", score: 70, tiebreak: 80, submittedAt: new Date(t.getTime() + 500) },
    ]);
    expect(ranked.map((r) => r.entryId)).toEqual(["c", "b", "a"]);
    expect(tieRuleText("hybrid")).toMatch(/higher jury score/);
    expect(tieRuleText("public_vote")).toMatch(/earliest submission/);
  });

  it("objective scores invert when lower is better", () => {
    expect(objectiveScore(20, "lower")).toBeGreaterThan(objectiveScore(31, "lower"));
    expect(objectiveScore(20, "higher")).toBe(20);
  });

  it("voter checks give a plain reason for each refusal", () => {
    const ok = { emailVerified: true, accountCreatedAt: days(30), isEntrant: false, isSponsorTeam: false, alreadyVoted: false, votesToday: 0, status: "active" };
    const cfg = { dailyCap: 2, minAccountAgeDays: 7 };
    expect(voterCheck(ok, cfg, now).ok).toBe(true);
    const code = (over: object) => { const r = voterCheck({ ...ok, ...over }, cfg, now); return r.ok ? "ok" : r.code; };
    expect(code({ isEntrant: true })).toBe("vote.own_entry");
    expect(code({ isSponsorTeam: true })).toBe("vote.sponsor");
    expect(code({ emailVerified: false })).toBe("vote.unverified");
    expect(code({ accountCreatedAt: days(2) })).toBe("vote.new_account");
    expect(code({ alreadyVoted: true })).toBe("vote.duplicate");
    expect(code({ votesToday: 2 })).toBe("vote.daily_cap");
    expect(code({ status: "suspended" })).toBe("vote.account");
  });

  it("vote integrity flags new-account bursts but not small or organic voting", () => {
    const organic = Array.from({ length: 12 }, (_, i) => ({ voterCreatedAt: days(200), at: new Date(now.getTime() - i * 5 * 3_600_000) }));
    expect(voteIntegrity(organic, now).flagged).toBe(false);
    const burst = Array.from({ length: 12 }, (_, i) => ({ voterCreatedAt: days(1), at: new Date(now.getTime() - i * 60_000) }));
    const r = voteIntegrity(burst, now);
    expect(r.flagged).toBe(true);
    expect(r.reasons).toHaveLength(2);
    expect(voteIntegrity(burst.slice(0, 9), now).flagged).toBe(false);
  });
});

describe("X4 community rules", () => {
  it("chain invitations respect the invitee's setting and the daily limit", () => {
    const base = { setting: "everyone" as const, senderIsFollowedBusinessTeam: false, sentToday: 0, alreadyInvited: false, isSelf: false, alreadyResponded: false };
    expect(chainInviteCheck(base).ok).toBe(true);
    expect(chainInviteCheck({ ...base, setting: "nobody" }).ok).toBe(false);
    expect(chainInviteCheck({ ...base, setting: "businesses_i_follow" }).ok).toBe(false);
    expect(chainInviteCheck({ ...base, setting: "businesses_i_follow", senderIsFollowedBusinessTeam: true }).ok).toBe(true);
    expect(chainInviteCheck({ ...base, sentToday: 5 }).ok).toBe(false);
    expect(chainInviteCheck({ ...base, isSelf: true }).ok).toBe(false);
  });

  it("achievements come only from recorded facts; reputation is the sum of active ones", () => {
    const facts = { acceptedEntries: 1, deliveredPrizes: 0, chainsWith3Responders: 0, publishedReviews: 3, completedCollaborations: 0, communityRepliesLastYear: 9 };
    expect(earnedAchievements("user", facts).map((a) => a.code)).toEqual(["first_entry", "trusted_reviewer"]);
    expect(earnedAchievements("business", { registrationVerified: true, deliveredPrizesLastYear: 5, overduePrizesLastYear: 1, largestCommunityMembers: 12 }).map((a) => a.code))
      .toEqual(["verified_business", "community_host"]);
    expect(reputation(["first_entry", "trusted_reviewer"])).toMatchObject({ points: 30, level: "Active", next: { label: "Established", at: 50 } });
    expect(reputation([]).level).toBe("New");
  });

  it("anti-spam: links and rate limits, with moderators exempt from rates", () => {
    expect(countLinks("see https://a.example and www.b.com and shop.store")).toBe(3);
    const base = { body: "Nice!", isReply: false, recentPosts10m: 0, recentReplies1h: 0, memberForHours: 100, isModerator: false, muted: false };
    expect(postCheck(base).ok).toBe(true);
    const code = (over: object) => { const r = postCheck({ ...base, ...over }); return r.ok ? "ok" : r.code; };
    expect(code({ body: "go to https://x.example", memberForHours: 2 })).toBe("community.new_links");
    expect(code({ body: "a.com b.com c.com" })).toBe("community.links");
    expect(code({ recentPosts10m: 3 })).toBe("community.rate");
    expect(code({ recentPosts10m: 3, isModerator: true })).toBe("ok");
    expect(code({ isReply: true, recentReplies1h: 20 })).toBe("community.rate");
    expect(code({ muted: true })).toBe("community.muted");
  });
});
