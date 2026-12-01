import type { PublicPrize, PublicReward } from "./competition-types";
import type { VideoDto } from "./types";

export interface PublicEntry {
  entry: { id: string };
  video: VideoDto;
  competition: {
    id: string; title: string; tagline: string | null; status: string; endAt: string | null; currency: string; coverUrl: string | null;
    judgingMethod: string; votingOpen: boolean; business: { name: string; slug: string; logoUrl: string | null };
    prizes: PublicPrize[]; reward: PublicReward | null;
  };
}
