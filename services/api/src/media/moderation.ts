/**
 * Content moderation adapter.
 *
 * ⚠️ MOCK: `KeywordModeration` is a development stand-in. It only checks caption text against a small
 * blocklist and never inspects video frames or audio. Production must use a real provider
 * (image/video/audio/text classification) plus human review — see docs/integrations.md.
 */
export interface ModerationVerdict {
  status: "approved" | "flagged" | "rejected";
  reason?: string;
  provider: string;
}

export interface ModerationProvider {
  readonly name: string;
  reviewVideo(input: { caption: string; hashtags: string[] }): Promise<ModerationVerdict>;
  reviewText(text: string): Promise<ModerationVerdict>;
}

const REJECT = [/\bbuy followers\b/i, /\bguaranteed (profit|returns)\b/i, /\bcrypto giveaway\b/i];
const FLAG = [/\bfree money\b/i, /\bmiracle cure\b/i, /\bclick (the )?link in bio to win\b/i, /\bcounterfeit\b/i, /\breplica\b/i];

export class KeywordModeration implements ModerationProvider {
  readonly name = "mock-keyword";

  private check(text: string): ModerationVerdict {
    for (const r of REJECT) if (r.test(text)) return { status: "rejected", reason: "Prohibited scam pattern in caption", provider: this.name };
    for (const r of FLAG) if (r.test(text)) return { status: "flagged", reason: "Caption needs human review", provider: this.name };
    return { status: "approved", provider: this.name };
  }

  async reviewVideo({ caption, hashtags }: { caption: string; hashtags: string[] }) {
    return this.check(`${caption} ${hashtags.map((h) => `#${h}`).join(" ")}`);
  }

  async reviewText(text: string) {
    return this.check(text);
  }
}
