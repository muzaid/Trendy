import type { VideoDto } from "./types";

export interface Person { handle: string | null; displayName: string; avatarUrl: string | null }

export interface ChainCard { id: string; title: string; description: string; responses: number; createdAt: string; creator: Person; root: VideoDto }
export interface ChainDetail {
  chain: {
    id: string; title: string; description: string; status: "active" | "closed"; createdAt: string; creator: Person | null;
    competition: { id: string; title: string; status: string } | null; prizeNote: string; participants: number; responses: number;
  };
  root: VideoDto;
  responses: { videoId: string; parentVideoId: string; depth: number; at: string; author: Person; video: VideoDto | null }[];
  viewer: null | { isCreator: boolean; myResponses: number; canRespond: boolean; invitation: { id: string; status: string } | null };
  limits: { invitesPerDay: number; maxDepth: number; responsesPerUserPerChain: number };
}
export interface ChainInvitation { id: string; at: string; chain: { id: string; title: string }; from: { handle: string; displayName: string } }

export interface AchievementDto { id: string; code: string; label: string; criterion: string; points: number; awardedAt: string; expiresAt: string | null; state: "active" | "expired" | "revoked"; revokeReason?: string | null; evidence?: Record<string, unknown> }
export interface Reputation { points: number; level: string; next: { label: string; at: number } | null }
export interface MyAchievements { reputation: Reputation; achievements: AchievementDto[]; available: { code: string; label: string; criterion: string; points: number }[]; note: string }

export interface ChampionsDto {
  champions: { displayName: string; handle: string | null; avatarUrl: string | null; country: string | null; wins: number; title: string; recent: { competition: { id: string; title: string }; business: { name: string; slug: string }; rank: number | null; at: string }[] }[];
  businesses: { name: string; slug: string; logoUrl: string | null; verified: boolean; prizesDelivered: number; since: string }[];
  rules: string;
}

export interface CommunityCard { id: string; slug: string; name: string; description: string; members: number; business: { name: string; slug: string; logoUrl: string | null; verified: boolean } }
export interface CommunityDetail {
  community: { id: string; slug: string; name: string; description: string; rules: string; status: string; members: number; createdAt: string };
  business: { id: string; name: string; slug: string; logoUrl: string | null; verified: boolean };
  viewer: null | { joined: boolean; banned: boolean; role: "team" | "moderator" | "member" | null; canModerate: boolean; canPostAsBusiness: boolean; mutedUntil: string | null };
  limits: { postsPer10Min: number; repliesPerHour: number; maxLinks: number; linkFreeHours: number; maxBody: number };
}
export interface CommunityPost {
  id: string; parentId: string | null; status: "visible" | "hidden" | "removed"; createdAt: string; asBusiness: boolean; body: string | null;
  moderationReason: string | null; author: Person | null; isMine: boolean; replies?: CommunityPost[];
}
